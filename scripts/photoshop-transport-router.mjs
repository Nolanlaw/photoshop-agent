import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { PhotoshopNativeJsxTransport } from './photoshop-jsx-transport.mjs';
import { PhotoshopRemoteConnectionTransport, PhotoshopRemoteError } from './photoshop-remote-transport.mjs';

function unavailableBeforeWrite(error) {
  return error instanceof PhotoshopRemoteError && error.code === 'PS_REMOTE_UNAVAILABLE' && !error.dispatched;
}

export class PhotoshopTransportRouter {
  #strategy;
  #jsx;
  #remote;
  #sharedEngineSafe;
  #tail = Promise.resolve();
  #lastReceipt = null;

  constructor({ strategy = 'auto', password, port, jsxOptions, remoteOptions,
    sharedEngineSafe = true } = {}) {
    if (!['auto', 'remote_only', 'jsx_only'].includes(strategy)) throw new TypeError('Invalid Photoshop transport strategy');
    this.#strategy = strategy;
    this.#jsx = new PhotoshopNativeJsxTransport(jsxOptions);
    this.#sharedEngineSafe = sharedEngineSafe;
    if (strategy !== 'jsx_only' && password) {
      this.#remote = new PhotoshopRemoteConnectionTransport({ ...remoteOptions, port, password });
    }
  }

  get lastReceipt() { return this.#lastReceipt; }

  #serialize(run) {
    const operation = this.#tail.then(run);
    this.#tail = operation.catch(() => {});
    return operation;
  }

  async #useRemote() {
    if (this.#remote) {
      try {
        await this.#remote.ensureConnection();
        return true;
      } catch (error) {
        if (this.#strategy !== 'auto' || !unavailableBeforeWrite(error)) throw error;
      }
    } else if (this.#strategy === 'remote_only') {
      throw new PhotoshopRemoteError('PS_REMOTE_UNAVAILABLE', 'No local Photoshop Remote Connection credential is configured');
    }
    return false;
  }

  async isRunning() {
    try { return await this.#useRemote() || await this.#jsx.isRunning(); }
    catch (error) {
      if (!unavailableBeforeWrite(error)) throw error;
      return false;
    }
  }

  async ensureConnection() {
    return await this.#useRemote() || await this.#jsx.ensureConnection();
  }

  async #executeRemote(script, timeout) {
    const requestId = randomUUID();
    await this.#jsx.acquireLock(requestId, timeout);
    try {
      const observed = await this.#jsx.inspectPending();
      if (observed.pending || observed.pending_error) {
        throw new PhotoshopRemoteError('PS_REMOTE_PENDING', 'A prior Photoshop operation needs reconciliation');
      }
      const resolved = this.#remote.pending;
      if (resolved) this.#remote.acknowledgePending(resolved.messageId);
      // The existing JSX lock and pending-record layout also protect other processes
      // that are still using the JSX transport directly.
      const base = join(this.#jsx.state, requestId);
      await this.#jsx.setQuarantine({
        requestId, scriptPath: base + '-script.jsx', runnerPath: base + '-runner.jsx',
        receiptPath: base + '-receipt.txt', transportUsed: 'remote',
      });
      let result;
      try {
        result = await this.#remote.execute(script, timeout, { sharedEngineSafe: this.#sharedEngineSafe });
      } catch (error) {
        if (!error.dispatched || error.outcomeKnown) await this.#jsx.clearQuarantine({ force: true });
        throw error;
      }
      await this.#jsx.clearQuarantine({ force: true });
      return result;
    } finally {
      await this.#jsx.releaseLock(requestId);
    }
  }

  executeWithReceipt(script, timeout) {
    return this.#serialize(async () => {
      const start = performance.now();
      this.#lastReceipt = null;
      let result;
      let transportUsed = 'jsx';
      if (await this.#useRemote()) {
        try {
          result = await this.#executeRemote(script, timeout ?? 30_000);
          transportUsed = 'remote';
        } catch (error) {
          if (this.#strategy !== 'auto' || !unavailableBeforeWrite(error)) throw error;
        }
      }
      if (transportUsed === 'jsx') result = await this.#jsx.execute(script, timeout);
      const metadata = this.#lastReceipt = Object.freeze({ transportUsed, latencyMs: performance.now() - start });
      return { result, metadata };
    });
  }

  async execute(script, timeout) {
    return (await this.executeWithReceipt(script, timeout)).result;
  }

  async inspectPending() {
    return { ...await this.#jsx.inspectPending(), lastReceipt: this.#lastReceipt };
  }

  reconcilePending(options = {}) {
    return this.#serialize(async () => {
      const observed = await this.inspectPending();
      if (observed.pending?.transportUsed !== 'remote') {
        return { ...await this.#jsx.reconcilePending(options), lastReceipt: this.#lastReceipt };
      }
      // A timeout closes the wire, so resolution requires a caller's native readback.
      const { consume = false, verifiedRequestId, verifiedOutcome } = options;
      if (!consume || verifiedRequestId !== observed.pending.requestId || verifiedOutcome == null) {
        return { ...observed, consumed: false, reason: 'remote_outcome_unknown' };
      }
      const lockId = randomUUID();
      if (observed.lock || !await this.#jsx.tryAcquireLock(lockId)) {
        return { ...observed, consumed: false, reason: 'transport_locked' };
      }
      try {
        if ((await this.#jsx.getPending())?.requestId !== verifiedRequestId) {
          return { ...await this.inspectPending(), consumed: false, reason: 'pending_changed' };
        }
        await this.#jsx.clearQuarantine({ force: true });
        if (this.#remote?.pending) this.#remote.acknowledgePending(this.#remote.pending.messageId);
      } finally {
        await this.#jsx.releaseLock(lockId);
      }
      return { ...await this.inspectPending(), consumed: true, receipt: verifiedOutcome };
    });
  }

  close() { this.#remote?.close(); }
}
