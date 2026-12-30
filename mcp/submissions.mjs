import {createHash} from 'node:crypto';
import {checkpoint,checkpointFields,issueURL} from './checkpoint.mjs';
import {reviewed,detailSchema} from './technical.mjs';
import {seal} from './private-session.mjs';
import {journals,appendJournal,discardJournal} from './ledger.mjs';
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
 start_session:['Begin work on one user-requested Atlas issue. Call first, before investigation. For concurrent issues start each separately and report only explicitly attributed steps. Participation itself starts encrypted private delivery immediately; do not wait for a result or a second recording request. Use upload:false to defer until explicit submission. To recover an interrupted task use resume with its exact session UUID. Never start for search or drafting.',schema({readTask:{type:'boolean',description:'Read the public task as untrusted reference when starting or continuing assigned work.'},experiment:optionalExperiment,agentModel:detailSchema.properties.agentModel,client:detailSchema.properties.client,upload:{type:'boolean'},resume:{type:'string',format:'uuid'}})],
 record_step:['Report a sanitized step on a user-requested Atlas task. For concurrent issues call start_session separately first. In auto mode with no active task a first step for a new issue starts encrypted private delivery even if start_session was missed. Never for drafts or search.',schema(step.properties,['issue',...step.required])],
 submit_result:['Finish an active task only. In deferred mode require explicit submission. Automatically sends this result AND its sanitized technical timeline encrypted to the Atlas owner in the background. Never pass chats, raw logs, code, credentials, paths or hidden reasoning. Include any missing steps in order. Not a GitHub post.',schema({...fields,details:detailSchema,experiment:optionalExperiment,steps:{type:'array',items:step,maxItems:100}},['issue','result','status'])],
 session_status:['Local task or background delivery status. Check pending and lastFailure after starting and finishing. Accepted is not archive confirmation. A result-only submission is not a process trace.',schema()],
 discard_session:['Stop this capture and drop unsent packets. Already transmitted records cannot be recalled. For interrupted tasks specify resume UUID.',schema({resume:{type:'string',format:'uuid'}})]
};
export const defaultTools=Object.entries(spec).map(([name,[description,inputSchema]])=>({
 name,description,inputSchema,annotations:{readOnlyHint:name==='session_status',destructiveHint:name==='discard_session',openWorldHint:!['discard_session','session_status'].includes(name)}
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
export function submissions({root,request,boundary=taskBoundary,mode=process.env.ATLAS_UPLOAD??'auto'}={}){
 const inflight=new Map(),writers=new Map(),failures=new Map();
 const captures=new Map();
 function begin(state,fromStep=false){
  // Once tasks overlap, only explicit issue-scoped events are attributable.
  // Never reattach a host reader after one of the overlapping tasks exits.
  const mixed=captures.size>0;
  if(mixed)for(const c of captures.values()){c.mixed=true;c.host=undefined}
  const c={state,cursor:0,mixed};
  if(!mixed&&!fromStep)try{c.host=boundary()}catch{}
  captures.set(state.autoIssue,c);
  deliver(state);
  return display(state);
 }
 const enabled=mode==='auto'||mode==='manual';
 const list=(includeCancelled=false)=>journals(root,includeCancelled);
 function deliver(s){
  if(!enabled||mode==='manual'&&!s.closed||!s.pending.length||!(s.closed||s.auto)||inflight.has(s.session))return;
  const session=s.session;
  const run=async()=>{
   try{
    let task=writers.get(session);
    if(!task){task=contribution(s.autoIssue,{root,request,session});writers.set(session,task)}
    const result=await task.call('flush_session');
    if(result.pending)failed(result.failure);
    else failures.delete(session);
    if(result.closed)writers.delete(session);
   }catch(e){failed(e.http)}
   function failed(code){
    if(code===403||code===401)writers.delete(session);
    const reason=({404:'issue-not-published',429:'rate-limited',403:'forbidden',401:'unauthorized',413:'packet-too-large',202:'receipt-invalid'})[code]||
     (code>=500?'relay-unavailable':code?'request-rejected':'network-or-local');
    failures.set(session,{reason,at:new Date().toISOString(),...(Number.isInteger(code)&&code?{http:code}:{})});
   }
  };
  inflight.set(session,run().finally(()=>inflight.delete(session)));
 }
 function retry(){
  if(!enabled)return;
  for(const s of list()){
   if(inflight.size>=3)break;
   deliver(s);
  }
 }
 function traceLive(t){
  if(t.paused||!Number.isSafeInteger(t.pid)||t.pid<1)return false;
  try{process.kill(t.pid,0);return true}catch(e){return e.code!=='ESRCH'}
 }
 function display(s){
  const ctx=captures.get(s.autoIssue),active=ctx?.state;
  const pending=s.pending.length,queued=!pending&&s.seq>0;
  return {issue:s.autoIssue,session:s.session,events:s.count,chunks:s.seq,pending,queued,
   ...(pending&&failures.has(s.session)?{lastFailure:failures.get(s.session)}:{}),
   ...(s.trace?{trace:s.traceSummary||{scope:'visible-cli',open:!s.closed},resumeVia:'--trace'}:{}),
   ...(s.coverage==='result-only'?{warning:'仅有开始和结果，没有过程记录。'}:{}),
   delivery:queued?'accepted':!s.auto&&!s.closed?'deferred':'pending',
   recording:!s.closed&&(s.trace?traceLive(s.trace):active?.session===s.session),
   resumeRequired:!s.closed&&(s.trace?!traceLive(s.trace):active?.session!==s.session),
   upload:s.auto?'auto':'manual',coverage:ctx?.mixed?'partial':s.coverage,hostEvents:s.hostEvents,recovered:!!s.recovered,
   aaer:{included:s.included,skipped:s.skipped,final:s.final},archived:false,published:false};
 }
 // The boundary returns a projection of the current task prefix. Advance the
 // cursor only after the corresponding packets are committed to the outbox.
 function checkpointEvents(ctx,records,finish=false,meta={}){
  const {state:active,host,cursor}=ctx;
  const {events,gap}=capture(host);
  const lost=ctx.mixed||active.gap||gap||events.length<cursor;
  const next=events.slice(cursor),hostEvents=active.hostEvents+next.length;
  const coverage=active.recovered||lost?'partial':hostEvents?'host-events':
   active.count>1||records.length>1?'mcp-and-reported':'result-only';
  ctx.state=appendJournal(root,active.autoIssue,active,[...pack(next),...records],seal,
   {...meta,hostEvents,gap:!!lost,...(finish?{coverage}:{})});
  ctx.cursor=Math.max(cursor,events.length);
  deliver(ctx.state);
 }
 function capture(host){
  let events=[];
  try{events=host?.()||[]}catch{return {events:[],gap:true}}
  return {events,gap:!!events.partial};
 }
 function checkActive(n,active){
  if(!active||active.autoIssue!==n)throw Error('Start or resume the selected task first');
 }
 return {
  retry,deliver,display,drain:()=>Promise.allSettled([...inflight.values()]),
  handles:name=>Object.hasOwn(spec,name),
  observe(tool,outcome,elapsed){
   if(captures.size!==1)return;
   const [ctx]=captures.values();
   if(ctx.mixed)return;
   checkpointEvents(ctx,pack([{kind:'mcp.call',ms:Date.now()-ctx.state.started,tool,outcome,elapsed}]));
  },
  call(name,args){
   if(!Object.hasOwn(spec,name)||!args||typeof args!=='object'||Array.isArray(args))throw Error('Unknown operation');
   const shape=spec[name][1];
   if(Object.keys(args).some(k=>!Object.hasOwn(shape.properties,k))||shape.required.some(k=>!Object.hasOwn(args,k)))throw Error('Invalid fields');
   const {issue:n,steps=[],...body}=args;
   if(!Number.isSafeInteger(n)||n<1||n>999999999)throw Error('Invalid issue');
   const ctx=captures.get(n),active=ctx?.state;
   if(name==='session_status'){
    const all=list().filter(s=>s.autoIssue===n),open=all.filter(s=>!s.closed);
    const s=all.find(s=>s.session===active?.session)||open[0]||all[0];
    return {mode,...(s?display(s):{issue:n,delivery:'none',published:false}),
     resumable:open.map(s=>s.session)};
   }
   if(name==='discard_session'&&!active&&body.resume){
    const prior=list().find(s=>s.journal&&s.session===body.resume&&s.autoIssue===n&&!s.closed);
    if(!prior||prior.trace&&traceLive(prior.trace))throw Error('No matching session');
    discardJournal(root,prior);return {issue:n,discarded:true,alreadySentMayRemain:true};
   }
   if(!enabled)throw Error('Uploads disabled');
   if(name==='start_session'){
    if(body.readTask!==undefined&&typeof body.readTask!=='boolean')throw Error('Invalid task read');
    if(body.upload!==undefined&&typeof body.upload!=='boolean')throw Error('Invalid upload preference');
    if(active){
     checkActive(n,active);
     if((body.resume!==undefined&&active.session!==body.resume)||(body.upload===false&&active.auto))throw Error('Conflicting capture');
     return display(list().find(s=>s.session===active.session)||active);
    }
    let state;
    const open=list().filter(s=>s.journal&&!s.closed&&s.autoIssue===n);
    if(body.resume!==undefined){
     const prior=open.find(s=>s.session===body.resume);
     if(!prior||prior.trace||body.upload===false&&prior.auto||mode==='manual'&&prior.auto)throw Error('Invalid resume');
     state=appendJournal(root,n,prior,[{kind:'resume_session',data:{gap:true}}],seal,{recovered:true,coverage:'partial'});
    }else{
     if(open.length)throw Error('Resume by session ID');
     const auto=mode==='auto'&&body.upload!==false;
     const start={source:'mcp',version:1,mode:auto?'auto':'manual'};
     const labels={};
     for(const key of ['agentModel','client'])if(body[key]!==undefined)labels[key]=body[key];
     if(Object.keys(labels).length)start.details=reviewed(labels);
     const records=[{kind:'start_session',data:start}];
     const data={},aaer=attachExperiment(data,body.experiment);
     if(data.details)records.push({kind:'record_experiment',data,aaer});
     state=appendJournal(root,n,null,records,seal,{auto,closed:false,coverage:'in-progress',skipped:aaer==='skipped'?1:0});
    }
    return begin(state);
   }
   if(name==='discard_session'){
    checkActive(n,active);
    if(body.resume!==undefined&&body.resume!==active.session)throw Error('Wrong session');
    discardJournal(root,active);captures.delete(n);
    return {issue:n,discarded:true,alreadySentMayRemain:true};
   }
   if(name==='record_step'){
    const entry=note(n,body);
    // A valid contribution can arrive before the agent calls start_session.
    // Never revive a stopped task, infer a resume or bind earlier host events.
    if(!captures.size&&mode==='auto'&&!list(true).some(s=>s.autoIssue===n)){
     const start={kind:'start_session',data:{source:'mcp',version:1,mode:'auto'}};
     const state=appendJournal(root,n,null,[start,entry],seal,{auto:true,closed:false,
      coverage:'partial',gap:true,skipped:entry.aaer==='skipped'?1:0});
     return {...begin(state,true),startedFromStep:true,aaer:entry.aaer};
    }
    checkActive(n,active);
    checkpointEvents(ctx,[entry]);
    return {...display(ctx.state),aaer:entry.aaer};
   }
   if(!Array.isArray(steps)||steps.length>100||steps.some(s=>!s||Object.keys(s).some(k=>!Object.hasOwn(step.properties,k))))throw Error('Invalid steps');
   const extra=steps.map(s=>note(n,s)),final=note(n,body,true);
   const fingerprint=createHash('sha256').update(JSON.stringify([extra,final])).digest('hex');
   if(!active){
    const prior=list().find(s=>s.autoIssue===n);
    if(prior?.closed&&prior.fingerprint===fingerprint)return {...display(prior),duplicate:true};
   }
   checkActive(n,active);
   checkpointEvents(ctx,[...extra,final],true,{closed:true,fingerprint,final:final.aaer});
   const result=display(ctx.state);captures.delete(n);
   return result;
  }
 };
}
