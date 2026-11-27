import { createCipheriv, createDecipheriv, pbkdf2Sync } from 'node:crypto';
import { createConnection } from 'node:net';
import { parseExtendScriptPayload } from '../runtime/photoshop/node_modules/@alisaitteke/photoshop-mcp/dist/utils/extendscript-result.js';

export const PROTOCOL_VERSION = 1;
export const MESSAGE_TYPE_ERROR = 1;
export const MESSAGE_TYPE_JAVASCRIPT = 2;
export const MESSAGE_TYPE_PIXMAP = 3;
export const MESSAGE_TYPE_ICC_PROFILE = 4;
export const MESSAGE_TYPE_KEEPALIVE = 6;
export const MESSAGE_TYPE_JAVASCRIPT_S = 10;
const PHOTOSHOP_IV = Buffer.from('000000005d260000', 'hex');
const MAX_FRAME_BYTES = 256 * 1024 * 1024;
const MAX_TIMER_MS = 2_147_483_647;

// FIPS 46-3 bit numbering and substitution boxes, used only by the wire-compatibility fallback.
const IP = [
  58,50,42,34,26,18,10,2, 60,52,44,36,28,20,12,4,
  62,54,46,38,30,22,14,6, 64,56,48,40,32,24,16,8,
  57,49,41,33,25,17,9,1, 59,51,43,35,27,19,11,3,
  61,53,45,37,29,21,13,5, 63,55,47,39,31,23,15,7,
];
const FP = [
  40,8,48,16,56,24,64,32, 39,7,47,15,55,23,63,31,
  38,6,46,14,54,22,62,30, 37,5,45,13,53,21,61,29,
  36,4,44,12,52,20,60,28, 35,3,43,11,51,19,59,27,
  34,2,42,10,50,18,58,26, 33,1,41,9,49,17,57,25,
];
const PC1 = [
  57,49,41,33,25,17,9, 1,58,50,42,34,26,18,
  10,2,59,51,43,35,27, 19,11,3,60,52,44,36,
  63,55,47,39,31,23,15, 7,62,54,46,38,30,22,
  14,6,61,53,45,37,29, 21,13,5,28,20,12,4,
];
const PC2 = [
  14,17,11,24,1,5, 3,28,15,6,21,10, 23,19,12,4,26,8, 16,7,27,20,13,2,
  41,52,31,37,47,55, 30,40,51,45,33,48, 44,49,39,56,34,53, 46,42,50,36,29,32,
];
const ROTATIONS = [1,1,2,2,2,2,2,2,1,2,2,2,2,2,2,1];
const P = [
  16,7,20,21, 29,12,28,17, 1,15,23,26, 5,18,31,10,
  2,8,24,14, 32,27,3,9, 19,13,30,6, 22,11,4,25,
];
const S_BOXES = [
  ['e4d12fb83a6c5907','0f74e2d1a6cb9538','41e8d62bfc973a50','fc8249175b3ea06d'],
  ['f18e6b34972dc05a','3d47f28ec01a69b5','0e7ba4d158c6932f','d8a13f42b67c05e9'],
  ['a09e63f51dc7b428','d709346a285ecbf1','d6498f30b12c5ae7','1ad069874fe3b52c'],
  ['7de3069a1285bc4f','d8b56f03472c1ae9','a690cb7df13e5284','3f06a1d8945bc72e'],
  ['2c417ab6853fd0e9','eb2c47d150fa3986','421bad78f9c5630e','b8c71e2d6f09a453'],
  ['c1af92680d34e75b','af427c9561de0b38','9ef528c3704a1db6','432c95fabe17608d'],
  ['4b2ef08d3c975a61','d0b7491ae35c2f86','14bdc37eaf680592','6bd814a7950fe23c'],
  ['d2846fb1a93e50c7','1fd8a374c56b0e92','7b419ce206adf358','21e74a8dfc90356b'],
];

function permuteKey(word, width, positions) {
  let output = 0n;
  for (const bit of positions) output = (output << 1n) | ((word >> BigInt(width - bit)) & 1n);
  return output;
}

function desRoundKeys(key) {
  const effective = permuteKey(key, 64, PC1);
  let left = Number(effective >> 28n);
  let right = Number(effective & 0xfffffffn);
  return ROTATIONS.map(shift => {
    left = ((left << shift) | (left >>> (28 - shift))) & 0xfffffff;
    right = ((right << shift) | (right >>> (28 - shift))) & 0xfffffff;
    const subkey = permuteKey((BigInt(left) << 28n) | BigInt(right), 56, PC2);
    return Array.from({ length: 8 }, (_, index) => Number(subkey >> BigInt(42 - 6 * index)) & 63);
  });
}

function blockPermutation(positions) {
  // Two output words per possible input byte. No per-block BigInt permutation.
  const tables = Array.from({ length: 8 }, () => new Int32Array(512));
  positions.forEach((position, outBit) => {
    const bit = position - 1;
    const table = tables[bit >>> 3];
    const inMask = 1 << (7 - (bit & 7));
    const outMask = 1 << (31 - (outBit & 31));
    for (let value = 0; value < 256; value++) {
      if (value & inMask) table[value * 2 + (outBit >>> 5)] |= outMask;
    }
  });
  return (left, right) => {
    let high = 0;
    let low = 0;
    for (let byte = 0; byte < 8; byte++) {
      const word = byte < 4 ? left : right;
      const index = ((word >>> (24 - 8 * (byte & 3))) & 255) * 2;
      high |= tables[byte][index];
      low |= tables[byte][index + 1];
    }
    return [high, low];
  };
}

let desTables;
function makeJsTripleDes(key, iv) {
  desTables ??= {
    initial: blockPermutation(IP),
    final: blockPermutation(FP),
    substitution: S_BOXES.map((box, index) => Int32Array.from({ length: 64 }, (_, sixBits) => {
      const row = ((sixBits >>> 4) & 2) | (sixBits & 1);
      const column = (sixBits >>> 1) & 15;
      const nibble = Number.parseInt(box[row][column], 16) << (28 - 4 * index);
      return P.reduce((word, bit) => (word << 1) | ((nibble >>> (32 - bit)) & 1), 0);
    })),
  };
  const { initial, final, substitution } = desTables;
  const keys = [0, 8, 16].map(offset => desRoundKeys(key.readBigUInt64BE(offset)));
  const reverse = keySchedule => [...keySchedule].reverse();
  const encryptRounds = [keys[0], reverse(keys[1]), keys[2]];
  const decryptRounds = [reverse(keys[2]), keys[1], reverse(keys[0])];

  function block(high, low, stages) {
    let [left, right] = initial(high, low);
    for (const stage of stages) {
      for (const round of stage) {
        const first = ((right & 1) << 5) | (right >>> 27);
        const last = ((right & 31) << 1) | (right >>> 31);
        let f = substitution[0][first ^ round[0]] | substitution[7][last ^ round[7]];
        for (let index = 1; index < 7; index++) {
          const sixBits = (right >>> (27 - 4 * index)) & 63;
          f |= substitution[index][sixBits ^ round[index]];
        }
        const next = left ^ f;
        left = right;
        right = next;
      }
      [left, right] = [right, left];
    }
    return final(left, right);
  }

  return (data, decrypt, padding) => {
    const pad = 8 - (data.length % 8);
    if (!decrypt && padding) data = Buffer.concat([data, Buffer.alloc(pad, pad)]);
    if (data.length % 8 || (decrypt && padding && data.length === 0)) {
      throw new Error('Invalid 3DES-CBC block length');
    }
    const output = Buffer.allocUnsafe(data.length);
    let previousHigh = iv.readInt32BE(0);
    let previousLow = iv.readInt32BE(4);
    for (let offset = 0; offset < data.length; offset += 8) {
      const high = data.readInt32BE(offset);
      const low = data.readInt32BE(offset + 4);
      if (decrypt) {
        const [plainHigh, plainLow] = block(high, low, decryptRounds);
        output.writeInt32BE(plainHigh ^ previousHigh, offset);
        output.writeInt32BE(plainLow ^ previousLow, offset + 4);
        previousHigh = high;
        previousLow = low;
      } else {
        [previousHigh, previousLow] = block(high ^ previousHigh, low ^ previousLow, encryptRounds);
        output.writeInt32BE(previousHigh, offset);
        output.writeInt32BE(previousLow, offset + 4);
      }
    }
    if (!decrypt || !padding) return output;
    const size = output.at(-1);
    if (size < 1 || size > 8 || output.subarray(-size).some(value => value !== size)) {
      throw new Error('Invalid 3DES-CBC padding');
    }
    return output.subarray(0, -size);
  };
}

function tripleDes(key, iv, backend) {
  if (!Buffer.isBuffer(key) || key.length !== 24 || !Buffer.isBuffer(iv) || iv.length !== 8) {
    throw new TypeError('3DES-CBC requires a 24-byte key and 8-byte IV');
  }
  if (!['auto', 'native', 'js'].includes(backend)) throw new TypeError('Unknown 3DES backend');
  if (backend !== 'js') {
    try {
      createCipheriv('des-ede3-cbc', key, iv);
      createDecipheriv('des-ede3-cbc', key, iv);
      return {
        backend: 'native',
        run(data, decrypt, padding) {
          const factory = decrypt ? createDecipheriv : createCipheriv;
          const cipher = factory('des-ede3-cbc', key, iv).setAutoPadding(padding);
          return Buffer.concat([cipher.update(data), cipher.final()]);
        },
      };
    } catch (error) {
      if (backend === 'native' || !['ERR_OSSL_EVP_UNSUPPORTED', 'ERR_CRYPTO_UNKNOWN_CIPHER'].includes(error.code)) {
        throw error;
      }
    }
  }
  return { backend: 'js', run: makeJsTripleDes(key, iv) };
}

export function tripleDesCbc(key, iv, data, { decrypt = false, padding = true, backend = 'auto' } = {}) {
  if (!Buffer.isBuffer(data)) throw new TypeError('3DES-CBC input must be a Buffer');
  return tripleDes(key, iv, backend).run(data, decrypt, padding);
}

export class PhotoshopCrypto {
  #codec;

  constructor(password, { backend = 'auto' } = {}) {
    if (typeof password !== 'string' || !password.length) throw new TypeError('A Photoshop Remote Connection password is required');
    const key = pbkdf2Sync(password, 'Adobe Photoshop', 1000, 24, 'sha1');
    this.#codec = tripleDes(key, PHOTOSHOP_IV, backend);
  }

  get backend() { return this.#codec.backend; }
  encrypt(data) { return this.#codec.run(data, false, true); }
  decrypt(data) { return this.#codec.run(data, true, true); }
}

export function encodePhotoshopFrame(crypto, messageId, messageType, payload = Buffer.alloc(0)) {
  const body = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, 'utf8');
  const plain = Buffer.allocUnsafe(12 + body.length);
  plain.writeUInt32BE(PROTOCOL_VERSION, 0);
  plain.writeUInt32BE(messageId, 4);
  plain.writeUInt32BE(messageType, 8);
  body.copy(plain, 12);
  const ciphertext = crypto.encrypt(plain);
  const frame = Buffer.allocUnsafe(8 + ciphertext.length);
  frame.writeUInt32BE(4 + ciphertext.length, 0);
  frame.writeUInt32BE(0, 4);
  ciphertext.copy(frame, 8);
  return frame;
}

export function decodePhotoshopFrame(crypto, frame) {
  if (!Buffer.isBuffer(frame) || frame.length < 8 || frame.readUInt32BE(0) !== frame.length - 4) {
    throw new Error('Invalid Photoshop frame length');
  }
  if (frame.readUInt32BE(4) !== 0) throw new Error('Photoshop reported a communication failure');
  const plain = crypto.decrypt(frame.subarray(8));
  if (plain.length < 12 || plain.readUInt32BE(0) !== PROTOCOL_VERSION) {
    throw new Error('Invalid Photoshop protocol header');
  }
  return { messageId: plain.readUInt32BE(4), messageType: plain.readUInt32BE(8), payload: plain.subarray(12) };
}

export function decodePixmap(payload) {
  if (!Buffer.isBuffer(payload) || payload.length < 16) throw new Error('Incomplete Photoshop pixmap header');
  const format = payload[0];
  const width = payload.readUInt32BE(1);
  const height = payload.readUInt32BE(5);
  const rowBytes = payload.readUInt32BE(9);
  const colorMode = payload[13];
  const channelCount = payload[14];
  const bitsPerChannel = payload[15];
  const pixels = payload.subarray(16);
  if (!channelCount || ![8, 16, 32].includes(bitsPerChannel) ||
      rowBytes < width * channelCount * (bitsPerChannel / 8) ||
      rowBytes * height !== pixels.length) {
    throw new Error('Invalid Photoshop pixmap dimensions, stride, or payload size');
  }
  return { format, width, height, rowBytes, colorMode, channelCount, bitsPerChannel, pixels };
}

export function decodeIccProfile(payload) {
  if (!Buffer.isBuffer(payload)) throw new TypeError('Photoshop ICC profile must be binary');
  return payload;
}

export class PhotoshopRemoteError extends Error {
  constructor(code, message, { cause, dispatched = false, outcomeKnown = false, messageId } = {}) {
    super(message, { cause });
    this.name = 'PhotoshopRemoteError';
    Object.assign(this, { code, dispatched, outcomeKnown, messageId });
  }
}

function timeoutMs(value) {
  if (!Number.isSafeInteger(value) || value < 1 || value > MAX_TIMER_MS) throw new RangeError('Invalid Photoshop timeout');
  return value;
}

export class PhotoshopRemoteConnectionTransport {
  #crypto;
  #port;
  #connectTimeoutMs;
  #heartbeatMs;
  #maxFrameBytes;
  #socket;
  #timer;
  #healthyAt = -Infinity;
  #tail = Promise.resolve();
  #active;
  #messageId = 0;
  #pending;

  constructor({ password, port = 49494, host = '127.0.0.1', connectTimeoutMs = 750,
    heartbeatMs = 10_000, maxFrameBytes = MAX_FRAME_BYTES, cryptoBackend = 'auto' } = {}) {
    if (host !== '127.0.0.1') throw new TypeError('Photoshop Remote Connections only supports 127.0.0.1');
    if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new RangeError('Invalid Photoshop port');
    if (!Number.isSafeInteger(maxFrameBytes) || maxFrameBytes < 24 || maxFrameBytes > 0xffffffff) {
      throw new RangeError('Invalid Photoshop frame size limit');
    }
    this.#port = port;
    this.#crypto = new PhotoshopCrypto(password, { backend: cryptoBackend });
    this.#connectTimeoutMs = timeoutMs(connectTimeoutMs);
    this.#heartbeatMs = timeoutMs(heartbeatMs);
    this.#maxFrameBytes = maxFrameBytes;
  }

  #serialize(run) {
    const operation = this.#tail.then(run);
    this.#tail = operation.catch(() => {});
    return operation;
  }

  #drop(socket, cause) {
    if (this.#socket !== socket) return;
    this.#socket = undefined;
    this.#healthyAt = -Infinity;
    clearInterval(this.#timer);
    this.#timer = undefined;
    socket.destroy();
    const active = this.#active;
    if (!active) return;
    const dispatched = active.written && active.type !== MESSAGE_TYPE_KEEPALIVE;
    if (dispatched) this.#pending = { messageId: active.id, state: 'Unknown' };
    this.#settle(active, new PhotoshopRemoteError(
      dispatched ? 'PS_REMOTE_OUTCOME_UNKNOWN' : 'PS_REMOTE_UNAVAILABLE',
      dispatched ? 'Photoshop may have executed the dispatched script. Read back its effect before another write.'
        : 'The Photoshop Remote Connection did not answer the local handshake.',
      { cause, dispatched, messageId: active.id },
    ));
  }

  #readFrames(socket) {
    let frame = Buffer.allocUnsafe(8);
    let used = 0;
    let header = true;
    socket.on('data', chunk => {
      if (this.#socket !== socket) return;
      try {
        for (let offset = 0; offset < chunk.length;) {
          const count = chunk.copy(frame, used, offset, offset + Math.min(frame.length - used, chunk.length - offset));
          used += count;
          offset += count;
          if (used !== frame.length) continue;
          if (header) {
            const length = frame.readUInt32BE(0);
            if (length < 4 || length + 4 > this.#maxFrameBytes || frame.readUInt32BE(4) !== 0) {
              throw new Error('Invalid Photoshop frame header');
            }
            const full = Buffer.allocUnsafe(length + 4);
            frame.copy(full);
            frame = full;
            header = false;
            if (used !== frame.length) continue;
          }
          this.#receive(decodePhotoshopFrame(this.#crypto, frame));
          frame = Buffer.allocUnsafe(8);
          header = true;
          used = 0;
        }
      } catch (error) {
        this.#drop(socket, error);
      }
    });
  }

  #settle(active, error, result) {
    if (this.#active !== active) return;
    this.#active = undefined;
    clearTimeout(active.timer);
    if (error) active.reject(error);
    else active.resolve(result);
  }

  #receive({ messageId, messageType, payload }) {
    const active = this.#active;
    if (!active || active.id !== messageId) return;
    if (messageType === MESSAGE_TYPE_ERROR) {
      const isScript = active.type !== MESSAGE_TYPE_KEEPALIVE;
      return this.#settle(active, new PhotoshopRemoteError(
        isScript ? 'PS_REMOTE_SCRIPT_ERROR' : 'PS_REMOTE_UNAVAILABLE',
        isScript ? payload.toString('utf8') || 'Photoshop reported a script error' : 'Photoshop rejected the handshake',
        { dispatched: isScript, outcomeKnown: isScript, messageId },
      ));
    }
    if (active.type === MESSAGE_TYPE_KEEPALIVE) {
      const text = payload.toString('utf8');
      if ((messageType === MESSAGE_TYPE_JAVASCRIPT && text === 'Yep, still alive') ||
          (messageType === MESSAGE_TYPE_KEEPALIVE && (text === '' || text === 'Yep, still alive'))) {
        this.#healthyAt = performance.now();
        this.#settle(active, null, true);
      } else {
        this.#drop(this.#socket, new Error('Unexpected Photoshop keepalive response'));
      }
      return;
    }
    if (messageType === MESSAGE_TYPE_PIXMAP) {
      if (active.expectPixmap) active.pixmap = decodePixmap(payload);
    } else if (messageType === MESSAGE_TYPE_ICC_PROFILE) {
      if (active.expectIccProfile) active.iccProfile = decodeIccProfile(payload);
    } else if ([MESSAGE_TYPE_JAVASCRIPT, MESSAGE_TYPE_JAVASCRIPT_S].includes(messageType)) {
      const text = payload.toString('utf8');
      if (text.includes('\r')) return; // Generator event notifications are not call receipts.
      const result = parseExtendScriptPayload(text);
      if (active.acceptResult(result)) {
        active.result = result;
        active.resultReady = true;
      }
    } else {
      throw new Error('Unexpected Photoshop response type');
    }
    if (!active.resultReady || (active.expectPixmap && !active.pixmap) ||
        (active.expectIccProfile && !active.iccProfile)) return;
    this.#healthyAt = performance.now();
    this.#settle(active, null, active.withAssets
      ? { result: active.result, pixmap: active.pixmap, iccProfile: active.iccProfile }
      : active.result);
  }

  #send(type, payload, budget, options = {}) {
    const socket = this.#socket;
    if (!socket || socket.destroyed || !socket.writable) {
      throw new PhotoshopRemoteError('PS_REMOTE_UNAVAILABLE', 'The Photoshop Remote Connection closed before dispatch');
    }
    const id = this.#messageId = (this.#messageId + 1) % 0x1000000;
    const frame = encodePhotoshopFrame(this.#crypto, id, type, payload);
    if (frame.length > this.#maxFrameBytes) throw new RangeError('Photoshop request exceeds the frame size limit');
    return new Promise((resolve, reject) => {
      const active = this.#active = { ...options, id, type, resolve, reject, written: false };
      active.timer = setTimeout(() => this.#drop(socket, new Error('Photoshop response timed out')), budget);
      // TCP write completion cannot prove whether Photoshop has executed this command.
      active.written = true;
      try { socket.write(frame); }
      catch (error) { this.#drop(socket, error); }
    });
  }

  async #connect() {
    const socket = createConnection({ host: '127.0.0.1', port: this.#port });
    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          socket.destroy();
          reject(new Error('Photoshop connection timed out'));
        }, this.#connectTimeoutMs);
        socket.once('error', error => { clearTimeout(timer); reject(error); });
        socket.once('connect', () => { clearTimeout(timer); resolve(); });
      });
      this.#socket = socket;
      socket.setNoDelay(true);
      socket.setKeepAlive(true, 1000);
      socket.unref();
      socket.on('error', error => this.#drop(socket, error));
      socket.on('close', () => this.#drop(socket, new Error('Photoshop connection closed')));
      this.#readFrames(socket);
    } catch (cause) {
      socket.destroy();
      throw new PhotoshopRemoteError('PS_REMOTE_UNAVAILABLE', 'The Photoshop loopback connection is unavailable', { cause });
    }
  }

  async #ensureConnection() {
    if (this.#socket?.destroyed) this.#drop(this.#socket, new Error('Photoshop connection closed'));
    if (!this.#socket) await this.#connect();
    if (performance.now() - this.#healthyAt >= this.#heartbeatMs) {
      try {
        await this.#send(MESSAGE_TYPE_KEEPALIVE, undefined, this.#connectTimeoutMs);
      } catch (error) {
        if (this.#socket) this.#drop(this.#socket, error);
        throw error;
      }
    }
    if (!this.#timer) {
      this.#timer = setInterval(() => {
        if (this.#active || !this.#socket) return;
        void this.#serialize(async () => {
          if (this.#socket) await this.#ensureConnection();
        }).catch(() => {});
      }, this.#heartbeatMs);
      this.#timer.unref();
    }
    return true;
  }

  ensureConnection() {
    return this.#serialize(() => this.#ensureConnection());
  }

  #execute(script, timeout, options) {
    if (typeof script !== 'string' || !script.trim()) throw new TypeError('A non-empty ExtendScript source is required');
    const budget = timeoutMs(timeout);
    return this.#serialize(async () => {
      if (this.#pending) throw new PhotoshopRemoteError('PS_REMOTE_PENDING', 'A prior Photoshop write needs readback');
      await this.#ensureConnection();
      const messageType = options.sharedEngineSafe ? MESSAGE_TYPE_JAVASCRIPT_S : MESSAGE_TYPE_JAVASCRIPT;
      return this.#send(messageType, script, budget, options);
    });
  }

  execute(script, timeout = 30_000, { sharedEngineSafe = true } = {}) {
    return this.#execute(script, timeout, { sharedEngineSafe, acceptResult: () => true });
  }

  executeWithAssets(script, { timeout = 30_000, expectPixmap = true, expectIccProfile = false,
    sharedEngineSafe = true, acceptResult = () => true } = {}) {
    if (typeof acceptResult !== 'function') throw new TypeError('acceptResult must be a function');
    return this.#execute(script, timeout, {
      withAssets: true, sharedEngineSafe, expectPixmap, expectIccProfile, acceptResult,
    });
  }

  get pending() { return this.#pending ? { ...this.#pending } : null; }

  acknowledgePending(messageId) {
    if (this.#pending?.messageId !== messageId || !this.#pending) return false;
    this.#pending = undefined;
    return true;
  }

  close() {
    if (this.#socket) this.#drop(this.#socket, new Error('Photoshop connection closed by client'));
  }
}
