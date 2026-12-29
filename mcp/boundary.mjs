// Optional host events: accept only an exact host-provided ID and only bytes
// appended between start_session and submit_result. No path supplied by a tool.
import fs from 'node:fs';
import {join} from 'node:path';
import {homedir} from 'node:os';
import zlib from 'node:zlib';
import {collector} from './record.mjs';

export function taskBoundary(env=process.env){
 try{
  const dsh=!!env.DSH_SESSION_ID;
  const id=env.DSH_SESSION_ID||env.CODEX_THREAD_ID;
  if((dsh&&env.CODEX_THREAD_ID)||!id||!/^(session-)?[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id))return;
  const cwd=join(dsh?env.DSH_HOME||join(homedir(),'.dsh'):env.CODEX_HOME||join(homedir(),'.codex'),'sessions');
  const pattern=dsh?['*/session-','*/'].map(p=>p+id.replace(/^session-/,'')+'/session.v4.jsonl.zstd'):'*/*/*/rollout-*-'+id+'.jsonl';
  const hits=fs.globSync(pattern,{cwd});
  if(hits.length!==1)return;
  const path=join(cwd,hits[0]),start=fs.lstatSync(path);
  if(!start.isFile())return;
  const after=Date.now();
  return ()=>{
   const fd=fs.openSync(path,'r');
   try{
    const end=fs.fstatSync(fd),size=end.size-start.size;
    if(end.dev!==start.dev||end.ino!==start.ino||size<0||size>33554432)throw Error('Host event gap');
    if(!size)return [];
    const data=Buffer.alloc(size);
    if(fs.readSync(fd,data,0,size,start.size)!==size)throw Error('Short read');
    const lines=[];
    if(dsh){
     let pos=0,total=0;
     while(pos<size){
      const {buffer,engine}=zlib.zstdDecompressSync(data.subarray(pos),{info:true,maxOutputLength:16777216});
      if(!engine.bytesWritten||(total+=buffer.length)>67108864)throw Error('Oversized event log');
      pos+=engine.bytesWritten;lines.push(buffer);
     }
    }else lines.push(data);
    return project(Buffer.concat(lines).toString('utf8'),dsh,after);
   }finally{fs.closeSync(fd)}
  };
 }catch{return undefined}
}
function project(text,dsh,after){
 const parser=collector(dsh?'dsh-history':'codex',true);
 const events=[];
 const add=(row,time)=>{
  const event=parser.parse(row);
  if(event)events.push({...event,ms:time-after});
 };
 for(const line of text.split('\n')){
  if(!line)continue;
  let row;
  try{row=JSON.parse(line)}catch{events.partial=true;continue}
  const time=dsh?row.time:Date.parse(row.timestamp);
  if(!Number.isSafeInteger(time)||time<after||time>Date.now()+1000)continue;
  if(dsh){
   if(!['turn/start','turn/end','step/start','step/end','tool/call','tool/result','workspace/changes','assistant/message','agent/error'].includes(row.type))continue;
   const d=row.data;
   if(row.type==='tool/call'){
    try{d.args=JSON.parse(d.arguments)}catch{}
   }
   if(row.type==='tool/result')d.output=d.message?.content?.filter(b=>b.type==='text').map(b=>b.text).join('\n');
   add(row,time);
  }else{
   const p=row.payload;
   if(row.type==='turn_context'&&p?.model)add({type:'atlas.model',model:p.model},time);
   if(row.type!=='event_msg'||!p)continue;
   const type=p.type;
   if(type==='task_started')add({type:'turn.started'},time);
   if(type==='task_complete'||type==='turn_aborted')add({type:type==='task_complete'?'turn.completed':'turn.failed'},time);
   if(type==='exec_command_end')add({type:'item.completed',item:{type:'command_execution',id:p.call_id,exit_code:p.exit_code,aggregated_output:p.aggregated_output}},time);
   if(type==='patch_apply_end')add({type:'item.completed',item:{type:'file_change',id:p.call_id,status:p.success?'completed':'failed',changes:Object.values(p.changes||{}).map(c=>({kind:c.type}))}},time);
   if(type==='token_count'&&p.info?.last_token_usage)add({type:'atlas.usage',usage:p.info.last_token_usage},time);
  }
 }
 return events;
}
