// Retain the pinned upstream Photoshop tools; replace only the COM dispatcher.
import { execFile, spawn } from 'node:child_process';
import { mkdir, open, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { parseExtendScriptPayload } from '../runtime/photoshop/node_modules/@alisaitteke/photoshop-mcp/dist/utils/extendscript-result.js';
import { prefixExtendScriptBom } from '../runtime/photoshop/node_modules/@alisaitteke/photoshop-mcp/dist/utils/extendscript-file.js';

const exec = promisify(execFile);
const delay = ms => new Promise(resolve => setTimeout(resolve,ms));
const stateDirectory = fileURLToPath(new URL('../runtime/photoshop/transport/',import.meta.url));
export const DEFAULT_PHOTOSHOP_PATH = 'C:/Program Files/Adobe/Adobe Photoshop 2025/Photoshop.exe';

async function readOptional(path) {
  try { return await readFile(path,'utf8'); } catch(e) {
    if(e.code !== 'ENOENT') throw e;
    return null;
  }
}
async function remove(path) {
  await unlink(path).catch(error => { if(error.code!=='ENOENT') throw error; });
}
export function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid < 1) return false;
  try { process.kill(pid,0); return true; } catch(error) { return error.code !== 'ESRCH'; }
}

export async function probePhotoshopIdentity(path=DEFAULT_PHOTOSHOP_PATH) {
  if (process.platform !== 'win32') return null;
  const exe=join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const script=[
    "$ErrorActionPreference='Stop'",
    '$session=(Get-Process -Id $PID).SessionId',
    "$p=@(Get-CimInstance Win32_Process -Filter \"Name = 'Photoshop.exe'\" | Where-Object {$_.SessionId -eq $session})",
    'if ($p.Count -eq 1 -and $p[0].ExecutablePath -and [IO.Path]::GetFullPath($p[0].ExecutablePath) -ieq $env:CREATIVE_PS_TARGET) {',
    '  @{pid=[int]$p[0].ProcessId; creationDate=$p[0].CreationDate.ToUniversalTime().ToString("o")} | ConvertTo-Json -Compress',
    '}'
  ].join('\n');
  try {
    const {stdout}=await exec(exe,['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{
      env:{...process.env,CREATIVE_PS_TARGET:resolve(path)},windowsHide:true,timeout:6000
    });
    return stdout.trim() ? JSON.parse(stdout) : null;
  } catch { return null; }
}

export async function checkPhotoshopRunning(path=DEFAULT_PHOTOSHOP_PATH) {
  return Boolean(await probePhotoshopIdentity(path));
}

export function buildRunnerJsx(scriptPath, receiptPath) {
  const quote=p=>JSON.stringify(p.split('\\').join('/'));
  return [
    '#target photoshop',
    '(function () {',
    '  var target=new File('+quote(receiptPath)+');',
    '  var partial=new File(target.fsName+".partial");',
    '  var source=new File('+quote(scriptPath)+');',
    '  var value;',
    '  try {',
    '    if (!/^26[.]8(?:[.]|$)/.test(String(app.version))) throw new Error("Wrong Photoshop version "+app.version);',
    '    if (!source.exists) throw new Error("Missing JSX");',
    '    value=$.evalFile(source);',
    '    if (value===null || typeof value==="undefined") value="";',
    '    else if (typeof value!=="string") value=value.toSource ? value.toSource() : String(value);',
    '  } catch(err) { value="ERROR: "+String(err); }',
    '  partial.encoding="UTF-8";',
    '  if (!partial.open("w")) throw new Error("Could not stage a local receipt");',
    '  partial.write(value); partial.close();',
    '  if (!partial.rename(target.name)) throw new Error("Could not publish a complete local receipt");',
    '})();','',
  ].join('\n');
}

export class PhotoshopNativeJsxTransport {
  constructor(options={}) {
    this.photoshopPath=options.photoshopPath || DEFAULT_PHOTOSHOP_PATH;
    this.state=options.state || stateDirectory;
    this.lockFile=options.lockFile || join(this.state,'transport.lock');
    this.quarantineFile=options.quarantineFile || join(this.state,'pending.json');
    this.mockRunner=options.mockRunner;
    this.mockRunning=options.mockRunning;
    this.probeIdentity=options.probeIdentity ?? probePhotoshopIdentity;
    this.pidAlive=options.isPidAlive ?? isPidAlive;
    this.probeCacheTtlMs=options.probeCacheTtlMs ?? 3000;
    if (!Number.isSafeInteger(this.probeCacheTtlMs) || this.probeCacheTtlMs<0) {
      throw new RangeError('probeCacheTtlMs must be a non-negative integer');
    }
    this.hostIdentity=null;
    this.lastLateReceiptFile=join(this.state,'last-late-receipt.txt');
    this.pollIntervalMs=options.pollIntervalMs || 40;
    this.quarantine=null;
  }
  async isRunning() { return this.isPhotoshopRunning(); }
  async isPhotoshopRunning() {
    if (this.mockRunning!=null) return Boolean(this.mockRunning);
    const target=resolve(this.photoshopPath);
    const cached=this.hostIdentity;
    if (cached?.target===target && cached.expiresAt>performance.now() && this.pidAlive(cached.pid)) return true;
    this.hostIdentity=null;
    const identity=await this.probeIdentity(target);
    if (!Number.isSafeInteger(identity?.pid) || identity.pid<1 || !identity.creationDate) return false;
    if (this.probeCacheTtlMs>0) {
      this.hostIdentity={...identity,target,expiresAt:performance.now()+this.probeCacheTtlMs};
    }
    return true;
  }
  async ensureConnection() {
    if (!await this.isPhotoshopRunning()) throw new Error('Photoshop is not running as the single ready 2025 instance in this desktop session');
    return true;
  }
  async launchPhotoshop() { throw new Error('Photoshop is not running; automatic launch is disabled'); }

  async acquireLock(requestId, timeout) {
    await mkdir(dirname(this.lockFile),{recursive:true});
    const deadline=Date.now()+timeout+15000;
    while(Date.now()<deadline) {
      if(await this.tryAcquireLock(requestId)) return;
      const holder=await this.inspectLock();
      if(holder?.state==='stopped') {
        throw new Error('A stopped process owns the Photoshop lock; reconcile the last native receipt before releasing '+this.lockFile);
      }
      await delay(this.pollIntervalMs);
    }
    throw new Error('Photoshop is busy; no JSX was sent');
  }

  async tryAcquireLock(requestId) {
    let handle;
    try { handle=await open(this.lockFile,'wx'); }
    catch(error) {
      if(error.code==='EEXIST') return false;
      throw error;
    }
    try { await handle.writeFile(JSON.stringify({pid:process.pid,requestId}),'utf8'); }
    finally { await handle.close(); }
    return true;
  }

  async inspectLock() {
    const text=await readOptional(this.lockFile);
    if (text===null) return null;
    try {
      const {pid, requestId}=JSON.parse(text);
      if (Number.isSafeInteger(pid) && pid>0 && typeof requestId==='string') {
        return {pid, requestId, state:isPidAlive(pid) ? 'active' : 'stopped'};
      }
    } catch (error) {
      if (!(error instanceof SyntaxError || error instanceof TypeError)) throw error;
    }
    return {state:'unreadable'};
  }

  async releaseLock(requestId) {
    const holder=await this.inspectLock();
    if (holder?.requestId===requestId) await remove(this.lockFile);
  }

  async getPending() {
    const text=await readOptional(this.quarantineFile);
    if (text===null) return null;
    const info=JSON.parse(text);
    const id=info?.requestId;
    const paths={scriptPath:'-script.jsx',runnerPath:'-runner.jsx',receiptPath:'-receipt.txt'};
    if (typeof id!=='string' || !/^[a-f0-9-]{36}$/i.test(id) ||
        Object.entries(paths).some(([key,suffix])=>typeof info[key]!=='string' ||
          resolve(info[key])!==resolve(this.state,id+suffix))) {
      throw new SyntaxError('Invalid Photoshop pending record');
    }
    return info;
  }
  isQuarantined() { return this.quarantine!==null; }
  async setQuarantine(info) {
    this.quarantine=info;
    await mkdir(dirname(this.quarantineFile),{recursive:true});
    await writeFile(this.quarantineFile,JSON.stringify(info,null,2),{encoding:'utf8',flag:'wx'});
  }
  async clearQuarantine({force=false}={}) {
    const pending=this.quarantine || await this.getPending();
    if(pending && !force && await readOptional(pending.receiptPath)===null) {
      throw new Error('The previous operation lacks an atomic receipt');
    }
    await remove(this.quarantineFile);
    this.quarantine=null;
    if(pending) {
      for(const p of ['scriptPath','runnerPath','receiptPath']) if(pending[p]) await remove(pending[p]);
    }
  }
  async checkQuarantineReceipt() {
    this.quarantine=await this.getPending();
    if(!this.quarantine) return {ok:true};
    const raw=await readOptional(this.quarantine.receiptPath);
    if(raw===null) return {ok:false};
    const result=raw.trim();
    await this.persistLateReceipt(result);
    return result.startsWith('ERROR:') ? {ok:true,error:result} : {ok:true,result:parseExtendScriptPayload(result)};
  }

  async inspectPending() {
    const lock=await this.inspectLock();
    let pending=null;
    let pending_error=null;
    try { pending=await this.getPending(); }
    catch(error) {
      if (!(error instanceof SyntaxError)) throw error;
      pending_error=error.message;
    }
    return {
      pending, lock, pending_error,
      receipt_ready:pending!==null && await readOptional(pending.receiptPath)!==null,
      last_late_receipt:await readOptional(this.lastLateReceiptFile),
    };
  }

  async reconcilePending({consume=false}={}) {
    const observed=await this.inspectPending();
    if (!consume || !observed.receipt_ready) return {...observed,consumed:false};
    // The same lock protects dispatch and receipt consumption.
    const id=randomUUID();
    if (observed.lock || !await this.tryAcquireLock(id)) {
      return {...observed,consumed:false,reason:'transport_locked'};
    }
    let consumed=false;
    let receipt=null;
    try {
      this.quarantine=await this.getPending();
      if (this.quarantine?.requestId===observed.pending.requestId) {
        const raw=await readOptional(this.quarantine.receiptPath);
        if (raw!==null) {
          receipt=raw.trim();
          await this.persistLateReceipt(receipt);
          consumed=true;
        }
      }
    } finally {
      await this.releaseLock(id);
    }
    return {...await this.inspectPending(),consumed,receipt};
  }

  async persistLateReceipt(value) {
    const staged=this.lastLateReceiptFile+'.'+randomUUID()+'.partial';
    try {
      await writeFile(staged,value,{encoding:'utf8',flag:'wx'});
      await rename(staged,this.lastLateReceiptFile);
    } finally {
      await remove(staged);
    }
    await this.clearQuarantine({force:true});
  }

  async execute(script,timeout) {
    const budget=Math.min(Math.max(timeout || 30000,1000),600000);
    const id=randomUUID();
    const pending={requestId:id,scriptPath:join(this.state,id+'-script.jsx'),
                   runnerPath:join(this.state,id+'-runner.jsx'),receiptPath:join(this.state,id+'-receipt.txt')};
    let locked=false;
    try {
      await this.acquireLock(id,budget);
      locked=true;
      this.quarantine=await this.getPending();
      if(this.quarantine) {
        const previous=this.quarantine;
        const state=await this.checkQuarantineReceipt();
        if(state.ok) throw new Error('The previous Photoshop call returned a late receipt; this call was not sent. Read back the intended document before sending another edit.');
        throw new Error('Operation blocked; prior execution is unknown: '+previous.receiptPath);
      }
      await this.ensureConnection();
      await mkdir(this.state,{recursive:true});
      await writeFile(pending.scriptPath,prefixExtendScriptBom(script),'utf8');
      await writeFile(pending.runnerPath,prefixExtendScriptBom(buildRunnerJsx(pending.scriptPath,pending.receiptPath)),'utf8');
      // A killed client after this point leaves a pending record. A second
      // process reads it while holding the same lock, before dispatching.
      await this.setQuarantine(pending);
      if(this.mockRunner) {
        await this.mockRunner({...pending,timeoutMs:budget});
      } else {
        const child=spawn(this.photoshopPath,[pending.runnerPath],{stdio:'ignore',windowsHide:true,detached:true});
        try { await new Promise((yes,no)=>{child.once('spawn',yes);child.once('error',no);}); }
        catch(error) {
          await this.clearQuarantine({force:true});
          throw new Error('The native dispatcher failed to start; no JSX was sent',{cause:error});
        }
        child.unref();
      }
      const end=Date.now()+budget;
      while(Date.now()<end) {
        const raw=await readOptional(pending.receiptPath);
        if(raw!==null) {
          const value=raw.trim();
          await this.clearQuarantine({force:true});
          if(value.startsWith('ERROR:')) throw new Error(value.slice(6).trim());
          return parseExtendScriptPayload(value);
        }
        await delay(this.pollIntervalMs);
      }
      throw new Error('Script execution timeout: the Photoshop edit may already have run. Reconcile '+pending.receiptPath+'; no automatic retry.');
    } catch(error) {
      this.hostIdentity=null;
      throw error;
    } finally {
      if (locked) await this.releaseLock(id);
    }
  }
}

