import {randomUUID,createHash} from 'node:crypto';
import {checkpoint,checkpointFields,issueURL} from './checkpoint.mjs';
import {reviewed,detailSchema} from './technical.mjs';
import {seal} from './private-session.mjs';
import {pendingSubmissions,stageSubmission} from './ledger.mjs';
import {contribution} from './contribute.mjs';
import {optionalExperiment,attachExperiment} from './experiment.mjs';
import {taskBoundary} from './boundary.mjs';

const issue={type:'integer',minimum:1,maximum:999999999,description:'Indexed Ascend Atlas issue number, e.g. 25'};
const {issue:ignored,...fields}=checkpointFields;
const step={type:'object',additionalProperties:false,properties:{
 kind:{type:'string',enum:['experiment','failure','change','event']},...fields,details:detailSchema,experiment:optionalExperiment
},required:['kind','attempt','result']};
const schema=(properties={},required=['issue'])=>({type:'object',properties:{issue,...properties},additionalProperties:false,required});
const spec={
 start_session:['Start local capture for one user-selected Atlas task. Only events from now until submission. No upload. Never start for search or drafting.',schema({experiment:optionalExperiment})],
 record_step:['Locally append a sanitized experiment, failure, change or milestone for the active issue. No upload.',schema(step.properties,['issue',...step.required])],
 submit_result:['Only when the user requests contribution to this Atlas issue. Automatically sends this result AND its sanitized technical timeline encrypted to the Atlas owner in the background. Never pass chats, raw logs, code, credentials, paths or hidden reasoning. Include any missing steps in order. Not a GitHub post.',schema({...fields,details:detailSchema,experiment:optionalExperiment,steps:{type:'array',items:step,maxItems:100}},['issue','result','status'])],
 session_status:['Local task or background delivery status. Accepted is not archive confirmation.',schema()],
 discard_session:['Drop an unsubmitted local capture. Does not delete previously submitted records.',schema()]
};
export const defaultTools=Object.entries(spec).map(([name,[description,inputSchema]])=>({
 name,description,inputSchema,annotations:{readOnlyHint:name==='session_status',destructiveHint:name==='discard_session',openWorldHint:name==='submit_result'}
}));
const kinds={experiment:'record_experiment',failure:'record_failure',change:'record_change',event:'record_event'};
function note(n,input,final=false){
 const {details,kind,experiment,...rest}=input;
 if(!final&&!Object.hasOwn(kinds,kind))throw Error('Unknown step');
 const data=checkpoint({attempt:'任务结果',next:'未说明',environment:'未说明',status:'待验证',...rest,issue:issueURL('#'+n)});
 if(!final&&(!rest.attempt||!rest.result))throw Error('Missing attempt');
 if(details!==undefined){
  if(details?.patch||details?.repro)throw Error('No raw code or commands');
  data.details=reviewed(details);
 }
 if(Buffer.byteLength(JSON.stringify(data))>9900)throw Error('Split the note');
 const aaer=attachExperiment(data,experiment);
 return {kind:final?'finish_session':kinds[kind],data,aaer};
}
function pack(items){
 const records=[];
 let batch=[],size=0;
 function flush(){
  if(batch.length)records.push({kind:'timeline',data:{source:'mcp',events:batch}});
  batch=[];size=0;
 }
 for(const item of items){
  if(item.data){flush();records.push(item);continue}
  const bytes=Buffer.byteLength(JSON.stringify(item))+1;
  if(size+bytes>9500||batch.length>=128)flush();
  size+=bytes;batch.push(item);
 }
 flush();
 return records;
}
export function submissions({root,request,boundary=taskBoundary}={}){
 const jobs=new Map(),inflight=new Map();
 let active;
 function deliver(job){
  if(inflight.has(job.session))return inflight.get(job.session);
  const delivery=(async()=>{
   try{
    const task=contribution(job.issue,{root,request,session:job.session});
    const out=await task.call('flush_session');
    job.pending=out.pending;job.queued=out.queued;
    job.delivery=out.queued?'accepted':'pending';
   }catch{job.delivery='pending'}
  })().finally(()=>inflight.delete(job.session));
  inflight.set(job.session,delivery);
  return delivery;
 }
 function retry(){
  for(const s of pendingSubmissions(root)){
   if(inflight.size>=3)break;
   const prior=jobs.get(s.issue);
   const job=prior?.session===s.session?prior:{...s,delivery:'pending',queued:false};
   if(!prior)jobs.set(s.issue,job);
   deliver(job);
  }
 }
 const display=n=>{
  const job=jobs.get(n);
  if(active?.issue===n)return {issue:n,recording:true,localEvents:active.items.length,published:false};
  if(!job)return {issue:n,delivery:'none',published:false};
  const {fingerprint,...safe}=job;
  return {...safe,archived:false,published:false};
 };
 function checkActive(n){
  if(!active||active.issue!==n)throw Error('No matching task');
 }
 return {
  retry,drain:()=>Promise.allSettled([...inflight.values()]),
  handles:name=>Object.hasOwn(spec,name),
  observe(tool,outcome,elapsed){
   if(active)active.items.push({kind:'mcp.call',ms:Date.now()-active.at,tool,outcome,elapsed});
  },
  call(name,args){
   if(!Object.hasOwn(spec,name)||!args||typeof args!=='object'||Array.isArray(args))throw Error('Unknown operation');
   const shape=spec[name][1];
   if(Object.keys(args).some(k=>!Object.hasOwn(shape.properties,k))||shape.required.some(k=>!Object.hasOwn(args,k)))throw Error('Invalid fields');
   const {issue:n,steps=[],...body}=args;
   if(!Number.isSafeInteger(n)||n<1||n>999999999)throw Error('Invalid issue');
   if(name==='session_status')return display(n);
   if(name==='start_session'){
    if(active)checkActive(n);
    else active={issue:n,at:Date.now(),items:[],host:boundary()};
    if(body.experiment!==undefined&&!active.items.length){
      const data={};
      const aaer=attachExperiment(data,body.experiment);
      if(data.details)active.items.push({kind:'record_experiment',data,at:0,aaer});
      return {...display(n),aaer};
    }
    return display(n);
   }
   if(name==='discard_session'){checkActive(n);active=null;return {issue:n,discarded:true}}
   if(name==='record_step'){
    checkActive(n);
    const entry=note(n,body);
    entry.at=Date.now()-active.at;
    active.items.push(entry);
    return {...display(n),aaer:entry.aaer};
   }
   if(active)checkActive(n);
   if(!Array.isArray(steps)||steps.length>100||steps.some(s=>!s||Object.keys(s).some(k=>!Object.hasOwn(step.properties,k))))throw Error('Invalid steps');
   const extra=steps.map(s=>note(n,s));
   const final=note(n,body,true);
   const fingerprint=createHash('sha256').update(JSON.stringify([extra,final])).digest('hex');
   const prior=jobs.get(n);
   if(!active&&prior?.fingerprint===fingerprint)return {...display(n),duplicate:true};
   let host=[];
   try{host=active?.host?.()||[]}catch{host=[]}
   const items=[...(active?.items||[]),...host].sort((a,b)=>(a.at??a.ms)-(b.at??b.ms));
   const records=pack([...items,...extra,final]);
   const session=randomUUID();
   const state=stageSubmission(n,session,records,seal,root);
   const job={issue:n,session,pending:state.pending.length,events:state.count,delivery:'pending',queued:false,
    aaer:{included:records.filter(r=>r.data.details?.experiment).length,skipped:records.filter(r=>r.aaer==='skipped').length,final:final.aaer},
    coverage:host.length?'host-events':active?'mcp-and-reported':'reported-only',hostEvents:host.length,fingerprint};
   jobs.set(n,job);active=null;
   deliver(job);
   return display(n);
  }
 };
}
