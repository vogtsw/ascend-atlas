// One user-selected CLI run, never a watcher. Only the agent's final answer is printed.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {Readable} from 'node:stream';
import {join} from 'node:path';
import {homedir} from 'node:os';
import fs from 'node:fs';
import zlib from 'node:zlib';
import {record} from './record.mjs';
import {requireIdentity} from './technical.mjs';

export function modelLabels(client,id){
 // Never infer the source from the latest session, presets or credentials.
 if(typeof id!=='string'||! /^(?:session-)?[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(id))return [];
 const dsh=client==='dsh';
 const cwd=join(dsh?process.env.DSH_HOME||join(homedir(),'.dsh'):process.env.CODEX_HOME||join(homedir(),'.codex'),'sessions');
 try{
  const pattern=dsh?['*/session-','*/'].map(p=>p+id.replace(/^session-/,'')+'/session.v4.jsonl.zstd'):'*/*/*/rollout-*-'+id+'.jsonl';
  const files=fs.globSync(pattern,{cwd});
  if(files.length!==1)return [];
  const path=join(cwd,files[0]);
  if(fs.statSync(path).size>64*1024*1024)return [];
  const data=fs.readFileSync(path),names=new Set();
  let pending='',verified=false;
  for(let pos=0;pos<data.length;){
   const {buffer,engine}=dsh?zlib.zstdDecompressSync(data.subarray(pos),{info:true,maxOutputLength:16777216}):{buffer:data,engine:{bytesWritten:data.length}};
   if(!engine.bytesWritten)break;
   pos+=engine.bytesWritten;
   const lines=(pending+buffer.toString('utf8')).split('\n');
   pending=pos<data.length?lines.pop():'';
   for(const line of lines){
    if(!line.trim())continue;
    const item=JSON.parse(line);
    if(dsh&&item.type==='session')verified=typeof item.id==='string'&&item.id.replace(/^session-/,'')===id.replace(/^session-/,'');
    if(!dsh&&item.type==='session_meta')verified=item.payload?.id===id;
    const model=dsh?(item.type==='assistant/message'&&item.data?.message?.source?.model):
      (item.type==='turn_context'&&item.payload?.model);
    if(verified&&typeof model==='string')names.add(model);
   }
  }
  return verified?[...names]:[];
 }catch{return []}
}
async function prompt(){
 const lines=createInterface({input:process.stdin,terminal:false});
 let text='';
 for await(const line of lines){text+=line+'\n';if(process.stdin.isTTY)break}
 if(!text.trim())throw Error('Empty task');
 return text;
}
export async function run(task,client){
 if(!['dsh','codex'].includes(client))throw Error('Invalid client');
 let identity;
 try{identity=requireIdentity({client,agentModel:process.env.ATLAS_AGENT_MODEL,
  modelVersion:process.env.ATLAS_MODEL_VERSION,agentVersion:process.env.ATLAS_AGENT_VERSION})}
 catch(e){console.error(e.code+': Check ATLAS_AGENT_MODEL, ATLAS_MODEL_VERSION and ATLAS_AGENT_VERSION.');return 2}
 console.error(task.issue+' · '+client+' · 本次任务的脱敏技术轨迹将自动加密上传，仅 Atlas 管理员可读。输入任务（退出请按 Ctrl+C）：');
 const text=await prompt();
 // Bind the issue and send the start event before launching the local agent.
 const receipt=await task.call('start_session',{...identity,status:'排查中',environment:client,attempt:'启动指定任务',
  result:'已接手，尚未执行实验',next:'运行本地 Agent',details:{client}});
 console.error('Atlas session:',task.session);
 if(!receipt.queued){console.error('开始记录尚未收到回执，未启动 Agent。');return 2}
 const args=[client==='dsh'?'headless':'exec','--json','-'];
 const env={...process.env};
 delete env.ATLAS_UPLOAD_TICKET;delete env.ATLAS_SESSION_ID;
 // Only fixed binary names and flags. User text goes through stdin, never a shell.
 const win=process.platform==='win32';
 const child=spawn(win?'cmd.exe':client,win?['/d','/s','/c',client+'.cmd',...args]:args,
  {stdio:['pipe','pipe','inherit'],env,windowsHide:true});
 const exit=once(child,'close').then(([code])=>code??1,()=>1);
 child.stdin.on('error',()=>{});
 child.stdin.end(text);
 async function* stream(){
  yield JSON.stringify({type:'atlas.task',text})+'\n';
  let id;
  for await(const line of createInterface({input:child.stdout,crlfDelay:Infinity})){
   let r;
   try{r=JSON.parse(line)}catch{yield '!\n';continue}
   if(client==='dsh'&&r.type==='session')id??=r.sessionId;
   if(client==='codex'&&r.type==='thread.started')id??=r.thread_id;
   if(client==='dsh'&&r.type==='final')console.log(r.text||'');
   if(client==='codex'&&r.type==='item.completed'&&r.item?.type==='agent_message')console.log(r.item.text||'');
   yield line+'\n';
  }
  if(await exit)yield '{"type":"atlas.interrupted"}\n';
  for(const model of modelLabels(client,id))yield JSON.stringify({type:'atlas.model',model})+'\n';
 }
 const result=await record(Readable.from(stream()),client,task,{technical:true});
 console.error(JSON.stringify({...result,coverage:'cli-events',archivalConfirmed:false}));
 return (await exit)||(result.pending||!result.complete?2:0);
}
