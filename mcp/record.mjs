#!/usr/bin/env node
// Only whitelisted enum values, relative times and local ordinals can cross this boundary.
import {createInterface} from 'node:readline';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {ledger} from './ledger.mjs';
import {seal} from './private-session.mjs';
import {issueURL} from './checkpoint.mjs';

const groups=new Map(Object.entries({
 pwsh:'shell',bash:'shell',shell:'shell',command_execution:'shell',
 read:'read',glob:'search',grep:'search',web_search:'search',write:'write',edit:'edit',
 file_change:'change',mcp_tool_call:'mcp',skill:'skill',present:'deliverable',
 timeline_tasks:'plan',timeline_pull:'plan',timeline_tree:'plan',create_goal:'plan',
 get_goal:'plan',update_goal:'plan',collab_tool_call:'delegate'
}));
const phases=new Map(Object.entries({
 turn_start:'turn.start',turn_end:'turn.end',step_start:'step.start',step_end:'step.end',
 'turn/start':'turn.start','turn/end':'turn.end','step/start':'step.start','step/end':'step.end',
 'job/registered':'job.start','job/settled':'job.end','workspace/changes':'workspace.change',
 'approval/asked':'approval.request','approval/decided':'approval.end','deliverables/presented':'deliverable',
 'command/run':'command.start','command/done':'command.end','agent/error':'agent.error'
}));
export function collector(source){
 if(!['dsh','codex','dsh-history'].includes(source))throw Error('Unsupported input');
 const calls=new Map();
 let origin,ordinal=0,turns=0,ends=0,errors=0,terminal=false,failed=false;
 return {
  parse(row){
   const history=source==='dsh-history';
   const time=history?row?.time:Date.now();
   if(!row||typeof row!=='object'||!Number.isSafeInteger(time)||time<0)return;
   const d=history?row.data:row;
   const ty=row.type;
   let kind,tool,call,outcome;
   if(source==='codex'){
    if(ty==='turn.started'){kind='turn.start';terminal=false}
    if(ty==='turn.completed'||ty==='turn.failed'){
      kind='turn.end';failed||=ty==='turn.failed';terminal=true;
      outcome=failed?'error':'completed';
    }
    if(ty==='error')kind='agent.error';
    if((ty==='item.started'||ty==='item.completed')&&groups.has(row.item?.type)){
     kind=ty==='item.started'?'tool.start':'tool.end';call=row.item.id;tool=row.item.type;
     if(kind==='tool.end'){
      outcome=row.item.status==='failed'||row.item.error!=null||Number.isInteger(row.item.exit_code)&&row.item.exit_code!==0?'error':
        row.item.status==='completed'||row.item.exit_code===0?'completed':'unknown';
     }
    }
   }else{
    kind=phases.get(ty==='status'?row.phase:ty);
    if(ty==='tool/call'||ty==='tool_call'){kind='tool.start';tool=history?d.name:d.tool;call=d.callId}
    if(ty==='tool/result'||ty==='tool_result'){
     if(history&&row.surfaceOp&&row.surfaceOp!=='append')return;
     kind='tool.end';call=history?d.message?.toolCallId:d.callId;
     outcome=(history?d.message?.isError===true:d.status==='error')?'error':
       (history?!!d.message:d.status==='completed')?'completed':'unknown';
    }
    if(ty==='final')terminal=true;
    if(kind==='turn.end'&&['error','aborted','cancelled','interrupted','failed'].includes(d?.reason?.kind??d?.reason)){
     outcome='interrupted';failed=true;
    }
   }
   if(!kind)return;
   origin??=time;
   const event={ms:Math.max(0,time-origin),kind};
   if(kind==='turn.start')turns++;
   if(kind==='turn.end')ends++;
   if(kind==='tool.start'||kind==='tool.end'){
    const start=kind==='tool.start';
    const pair=(!start&&calls.get(call))||{n:++ordinal,group:groups.get(tool)||'other'};
    Object.assign(event,pair);
    if(start)calls.set(call,pair);else calls.delete(call);
    if(outcome==='error')errors++;
   }
   if(outcome)event.outcome=outcome;
   return event;
  },
  summary(){
   return {turns,ends,toolErrors:errors,unpaired:calls.size,
     complete:!!turns&&turns===ends&&!calls.size&&!failed&&(source==='dsh-history'||terminal)};
  }
 };
}
export async function record(input,source,store){
 const parser=collector(source),counts={},hash=createHash('sha256');
 let batch=[],total=0,bad=0,offset=store?.status().events||0;
 if(store?.status().closed)throw Error('Closed');
 async function flush(closed=false){
  if(!batch.length)return;
  if(store)await store.stream(source,batch,offset,closed);
  offset+=batch.length;batch=[];
 }
 function push(event){
  hash.update(JSON.stringify(event)+'\n');
  counts[event.kind]=(counts[event.kind]||0)+1;total++;batch.push(event);
 }
 for await(const line of createInterface({input,crlfDelay:Infinity})){
  if(!line.trim())continue;
  let row;
  try{row=JSON.parse(line)}catch{bad++;continue}
  const event=parser.parse(row);
  if(!event)continue;
  push(event);
  if(batch.length>=(source==='dsh-history'?64:16)||event.kind==='turn.end'||
    source!=='dsh-history'&&(event.kind==='turn.start'||event.outcome==='error'))await flush();
 }
 if(!total)throw Error('No recognized events');
 const summary=parser.summary();
 const closed=summary.complete&&!bad;
 push({kind:closed?'capture.end':'capture.incomplete'});
 await flush(closed);
 return {...store?.status(),preview:!store,source,counts,...summary,complete:closed,malformed:bad,
  total,digest:hash.digest('hex')};
}
async function main(){
 const [issue,source,flag]=process.argv.slice(2);
 issueURL(issue);
 if(!['--preview','--upload','--retry'].includes(flag))throw Error('Explicit mode required');
 const store=flag==='--preview'?null:ledger(issue,process.env.ATLAS_UPLOAD_TICKET,seal,{session:process.env.ATLAS_SESSION_ID});
 if(flag==='--retry'&&!process.env.ATLAS_SESSION_ID)throw Error('Session required');
 if(store)console.error('Atlas session:',store.status().session);
 const result=flag==='--retry'?await store.flush():await record(process.stdin,source,store);
 console.log(JSON.stringify(result));
 if(result.pending||result.complete===false)process.exitCode=2;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 main().catch(()=>{console.error('Check issue, input, session and ticket. No raw input logged.');process.exitCode=1});
}
