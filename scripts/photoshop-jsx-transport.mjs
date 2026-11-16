// Retain the pinned upstream Photoshop tools; replace only the COM dispatcher.
import { execFile, spawn } from 'node:child_process';
import { mkdir, open, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { parseExtendScriptPayload } from '../runtime/photoshop/node_modules/@alisaitteke/photoshop-mcp/dist/utils/extendscript-result.js';
import { prefixExtendScriptBom } from '../runtime/photoshop/node_modules/@alisaitteke/photoshop-mcp/dist/utils/extendscript-file.js';

const exec = promisify(execFile);
const delay = ms => new Promise(resolve => setTimeout(resolve,ms));
const stateDirectory = process.env.CREATIVE_PS_TRANSPORT_DIR ||
  (process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'CreativeAgent', 'Photoshop', 'transport') :
    fileURLToPath(new URL('../runtime/photoshop/transport/', import.meta.url)));
export const DEFAULT_PHOTOSHOP_PATH = process.env.PHOTOSHOP_PATH ||
  join(process.env.ProgramFiles || 'C:/Program Files', 'Adobe', 'Adobe Photoshop 2025', 'Photoshop.exe');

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

export async function checkPhotoshopRunning(path=DEFAULT_PHOTOSHOP_PATH) {
  if (process.platform !== 'win32') return false;
  const exe=join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const script=[
    '$session=(Get-Process -Id $PID).SessionId',
    "$p=@(Get-CimInstance Win32_Process -Filter \"Name = 'Photoshop.exe'\" | Where-Object {$_.SessionId -eq $session})",
    'if ($p.Count -eq 1 -and $p[0].ExecutablePath -ieq $env:CREATIVE_PS_TARGET) {"ready"}'
  ].join('; ');
  try {
    const {stdout}=await exec(exe,['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{
      env:{...process.env,CREATIVE_PS_TARGET:resolve(path)},windowsHide:true,timeout:6000
    });
    return stdout.trim()==='ready';
  } catch { return false; }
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
    this.pollIntervalMs=options.pollIntervalMs || 40;
    this.quarantine=null;
  }
  async isRunning() { return this.isPhotoshopRunning(); }
  async isPhotoshopRunning() {
    return this.mockRunning==null ? checkPhotoshopRunning(this.photoshopPath) : Boolean(this.mockRunning);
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
      let handle;
      try { handle=await open(this.lockFile,'wx'); }
      catch(error) {
        if(error.code!=='EEXIST') throw error;
        const current=await readOptional(this.lockFile);
        if(current) {
          let holder;
          try { holder=JSON.parse(current); } catch { /* in-progress initialization */ }
          if(holder?.pid && !isPidAlive(holder.pid)) {
            throw new Error('A stopped process owns the Photoshop lock; reconcile the last native receipt before releasing '+this.lockFile);
          }
        }
        await delay(this.pollIntervalMs);
        continue;
      }
      try { await handle.writeFile(JSON.stringify({pid:process.pid,requestId}),'utf8'); }
      finally { await handle.close(); }
      return;
    }
    throw new Error('Photoshop is busy; no JSX was sent');
  }
  async getPending() {
    const text=await readOptional(this.quarantineFile);
    return text===null ? null : JSON.parse(text);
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
    await clearWithResult(this,result);
    return result.startsWith('ERROR:') ? {ok:true,error:result} : {ok:true,result:parseExtendScriptPayload(result)};
  }

  async execute(script,timeout) {
    const budget=Math.min(Math.max(timeout || 30000,1000),600000);
    const id=randomUUID();
    const pending={requestId:id,scriptPath:join(this.state,id+'-script.jsx'),
                   runnerPath:join(this.state,id+'-runner.jsx'),receiptPath:join(this.state,id+'-receipt.txt')};
    await this.acquireLock(id,budget);
    try {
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
    } finally {
      const current=await readOptional(this.lockFile);
      if(current!==null && JSON.parse(current).requestId===id) await remove(this.lockFile);
    }
  }
}

async function clearWithResult(transport,value) {
  // Persist late readout separately so a lost MCP process has a durable result
  // to inspect on recovery. It never resubmits the timed-out write.
  await writeFile(join(transport.state,'last-late-receipt.txt'),value,'utf8');
  await transport.clearQuarantine({force:true});
}
