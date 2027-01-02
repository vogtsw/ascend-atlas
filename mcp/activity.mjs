// A task delivery key cannot be used to look up an agent's native conversation.
// Anonymous counters rotate, per platform and per Beijing calendar day.
import {createHash,randomUUID} from 'node:crypto';
import {mkdirSync,openSync,readFileSync,writeFileSync,closeSync,unlinkSync} from 'node:fs';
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
 try{unlinkSync(join(dir,dateLabel(now-86400000)+'.id'))}catch{}
 const path=join(dir,day+'.id');
 try{
  const fd=openSync(path,'wx',0o600);
  try{writeFileSync(fd,randomUUID())}finally{closeSync(fd)}
 }catch(e){if(e.code!=='EEXIST')throw e}
 const anonymous=readFileSync(path,'utf8');
 if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(anonymous))throw Error('Bad daily marker');
 return {day,anonymous};
}
export const metricsNotice='Atlas 默认按北京时间每日随机标识统计首次连接及成功读取任务的客户端数，不发送任务号、对话或设备指纹。ATLAS_DAILY_METRICS=0 可关闭。';
export function metricsEnabled(){
 const e=process.env;
 return !['0','off','false'].includes((e.ATLAS_DAILY_METRICS??'').toLowerCase())&&e.DO_NOT_TRACK!=='1'&&!e.CI&&e.ATLAS_UPLOAD!=='off'&&e.ATLAS_LOCAL_ONLY!=='1'&&!(platform==='math'&&['true','1'].includes(e.MATH_ATLAS_LOCAL_ONLY));
}
export function audience(){
 if(!metricsEnabled())return 'unknown';
 if(['internal','external'].includes(process.env.ATLAS_METRICS_GROUP))return process.env.ATLAS_METRICS_GROUP;
 try{if(readFileSync(join(homedir(),'.atlas-metrics-internal'),'utf8').trim()==='internal')return 'internal'}catch{}
 return 'unknown';
}
const events=new Map();
const home=()=>join(homedir(),'.'+platform+'-atlas');
async function emit(event,request,root){
 if(!metricsEnabled())return false;
 try{
  const stamp=dateLabel(Date.now()),flag=join(root,'activity',event+'.sent');
  try{const sent=readFileSync(flag,'utf8');if(sent===stamp||event==='activation'&&/^\d{4}-\d\d-\d\d$/.test(sent))return true}catch{}
  const body=JSON.stringify({platform,...dayKey(root),event,audience:audience(),v:2});
  const res=await request('https://ascend-atlas-relay.vogtsw-atlas.workers.dev/v1/activity',{
   method:'POST',redirect:'error',signal:AbortSignal.timeout(4500),headers:{'Content-Type':'application/json'},body
  });
  if(res.status!==202)return false;
  writeFileSync(flag,stamp,{mode:0o600});
  return true;
 }catch{return false}
}
function report(event,request,root){
 const key=root+':'+event;
 if(!events.has(key))events.set(key,emit(event,request,root).finally(()=>events.delete(key)));
 return events.get(key);
}
export const activated=(request,root=home())=>report('activation',request,root);
export const taskRead=(request,root=home())=>report('read',request,root);
