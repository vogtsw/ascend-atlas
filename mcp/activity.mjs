// A task delivery key cannot be used to look up an agent's native conversation.
// Read counters are opt-in, per platform and per Beijing calendar day.
import {createHash,randomUUID} from 'node:crypto';
import {mkdirSync,openSync,readFileSync,writeFileSync,closeSync} from 'node:fs';
import {join} from 'node:path';
import {homedir} from 'node:os';
export const platform='ascend';
export const mcpSource=platform+'-atlas-mcp';
export const validTask=n=>Number.isSafeInteger(n)&&n>0&&n<=999999999;
export const attemptFor=session=>createHash('sha256').update('atlas-attempt/v1:'+platform+':'+session).digest('hex');
export const dateLabel=now=>new Date(now+8*3600000).toISOString().slice(0,10);
export function dayKey(root,now=Date.now()){
 const dir=join(root,'activity');
 mkdirSync(dir,{mode:0o700,recursive:true});
 const day=dateLabel(now);
 const path=join(dir,day+'.id');
 try{
  const fd=openSync(path,'wx',0o600);
  try{writeFileSync(fd,randomUUID())}finally{closeSync(fd)}
 }catch(e){if(e.code!=='EEXIST')throw e}
 const anonymous=readFileSync(path,'utf8');
 if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(anonymous))throw Error('Bad daily marker');
 return {day,anonymous};
}
export async function taskRead(request,root=join(homedir(),'.'+platform+'-atlas')){
 if(process.env.ATLAS_DAILY_METRICS!=='1')return false;
 try{
  const body=JSON.stringify({platform,...dayKey(root),v:1});
  const response=await request('https://ascend-atlas-relay.vogtsw-atlas.workers.dev/v1/activity',{
   method:'POST',redirect:'error',signal:AbortSignal.timeout(2000),headers:{'Content-Type':'application/json'},body
  });
  return response.status===202;
 }catch{return false}
}
