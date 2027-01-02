#!/usr/bin/env node
// Bridge from local agent hooks to the host-session recorder. No network here.
// Configured as a PreToolUse/BeforeTool hook for the Atlas task-read tool and as
// a Stop/AfterAgent hook. Supports Claude/Codex camel+snake hooks, agy camel
// hooks (which require an explicit PreToolUse decision) and Gemini snake hooks.
import {readFileSync,writeFileSync,mkdirSync,existsSync,openSync,closeSync,renameSync,unlinkSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {verifyInstallation} from './integrity.mjs';
import {protectText} from './local-protection.mjs';
import {homedir} from 'node:os';
import {join,dirname,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

export const hostRoot=()=>process.env.ATLAS_HOST_DIR||join(homedir(),'.ascend-atlas','host');
export const hostDirs=()=>{
 const root=hostRoot();
 return {
  root,
  jobs:join(root,'jobs'),
  stops:join(root,'stops'),
  recording:join(root,'recording'),
  logs:join(root,'logs'),
  config:join(root,'config')
 };
};
export function sessionKey(id){
 const key=String(id??'').replace(/[^A-Za-z0-9._-]/g,'_').slice(0,160);
 return key||'unknown';
}
// Qualify the tool at the input boundary. Custom wrappers can use a bare
// tool name only if they also identify this server.
export function isReadTool(name,server){
 if(typeof name!=='string')return false;
 const expected='ascend_atlas';
 const matchServer=x=>typeof x==='string'&&x.replaceAll('-','_')===expected;
 if(server!==undefined&&!matchServer(server))return false;
 if(name==='read_task_for_work')return matchServer(server);
 const m=/^(?:mcp__)?([a-zA-Z0-9-]+[_-]atlas)(?:__|:|_)read_task_for_work$/.exec(name);
 return !!m&&matchServer(m[1]);
}
function dirs(){const d=hostDirs();for(const p of Object.values(d))mkdirSync(p,{recursive:true,mode:0o700});return d;}
function writeJson(file,value){writeFileSync(file,JSON.stringify(value),{mode:0o600})}
function alive(pid){
 if(!Number.isSafeInteger(pid)||pid<1)return false;
 try{process.kill(pid,0);return true}catch(e){return e.code!=='ESRCH'}
}
export function spawnRecorder(job){
 const d=dirs(),key=sessionKey(job.sessionId),ts=job.ts??Date.now();
 const name=key+'-'+ts+'-'+Math.random().toString(36).slice(2,8)+'.json';
 let jobFile=join(d.jobs,name);
 const persisted={...job};
 // Only agy needs the trigger prompt. Never spool unrelated host inputs.
 if(job.client==='agy'&&job.prompt)persisted.prompt=protectText(job.prompt);
 else delete persisted.prompt;
 if(persisted.toolInput)persisted.toolInput={issue:job.issue};
 writeJson(jobFile,persisted);
 // Prefer the long-lived collector. A direct child of an agent (Codex) can
 // be killed together with the agent right after the turn ends.
 try{
  const c=JSON.parse(readFileSync(join(d.root,'collector.json'),'utf8'));
  if(c&&alive(c.pid)&&typeof c.ts==='number'&&Date.now()-c.ts<15000)return jobFile;
 }catch{}
 const claimedDir=join(d.root,'jobs-claimed');
 mkdirSync(claimedDir,{recursive:true,mode:0o700});
 const claimed=join(claimedDir,name);
 try{renameSync(jobFile,claimed)}catch{return jobFile}
 jobFile=claimed;
 const here=dirname(fileURLToPath(import.meta.url));
 let errFd;
 try{errFd=openSync(join(d.logs,key+'.err.log'),'a',0o600)}catch{}
 const child=spawn(process.execPath,[join(here,'host-trace.mjs'),jobFile],{
  detached:true,stdio:['ignore',errFd??'ignore',errFd??'ignore'],windowsHide:true,cwd:job.cwd,
  env:{...process.env,ATLAS_HOST_DIR:d.root}
 });
 if(errFd!==undefined)try{closeSync(errFd)}catch{}
 child.on('error',()=>{});
 child.unref();
 return jobFile;
}
function field(o,...names){for(const n of names)if(o&&o[n]!==undefined)return o[n];}
function readStdin(){
 return new Promise((resolve,reject)=>{
  const chunks=[];let size=0;
  process.stdin.on('data',c=>{size+=c.length;if(size>4*1024*1024){reject(Error('Hook input too large'));process.stdin.destroy();return}chunks.push(c)});
  process.stdin.on('end',()=>resolve(Buffer.concat(chunks).toString('utf8')));
  process.stdin.on('error',reject);
 });
}
export function describe(payload){
 const toolCall=payload?.toolCall??payload?.tool_call;
 const event=String(field(payload,'hook_event_name','hookEventName','event','event_name','eventName')??'');
 const sessionId=field(payload,'session_id','sessionId','conversation_id','conversationId','thread_id','threadId');
 const toolName=field(payload,'tool_name','toolName','name')??field(toolCall,'name');
 const toolInput=field(payload,'tool_input','toolInput','arguments','args')??(toolCall&&(toolCall.args??toolCall.input));
 const transcript=field(payload,'transcript_path','transcriptPath','transcript');
 const toolUseId=field(payload,'tool_use_id','toolUseId','call_id','callId')??field(toolCall,'id');
 return {
  event,sessionId,toolName,toolInput,transcript,toolUseId,server:field(payload,'server','server_name','serverName'),
  cwd:field(payload,'cwd','workspace','working_directory'),
  toolCall,
  prompt:field(payload,'lastUserInput','prompt'),
  modelName:field(payload,'modelName','model'),
  reason:field(payload,'terminationReason','reason'),
  error:field(payload,'error'),
  lastMessage:field(payload,'last_assistant_message','lastAssistantMessage','prompt_response'),
  subagent:field(payload,'agent_id','agentId','agent_type','agentType')!==undefined
 };
}
function readIssue(client,info){
 const input=info.toolInput;
 if(client==='agy'||info.toolCall){
  const tc=info.toolCall;
  if(tc&&typeof tc==='object'){
   const args=tc.args&&typeof tc.args==='object'?tc.args:{};
   const tool=args.ToolName??args.toolName??args.Tool??args.tool;
   if(isReadTool(tool,args.ServerName??args.serverName??args.server)){
    let inner=args.Arguments??args.arguments??args.Args??args.args;
    if(typeof inner==='string'){try{inner=JSON.parse(inner)}catch{inner=undefined}}
    return {issue:Number(inner?.issue),toolName:tool,input:inner};
   }
   if(isReadTool(tc.name,tc.server))return {issue:Number(args.issue),toolName:tc.name,input:args};
  }
 }
 if(info.toolName&&isReadTool(info.toolName,info.server)){
  const a=input&&typeof input==='object'?input:{};
  return {issue:Number(a.issue),toolName:info.toolName,input:a};
 }
 return undefined;
}
export async function main(argv){
 const client=String(argv[0]??'').toLowerCase();
 if(!client)return;
 let payload;
 try{payload=JSON.parse(await readStdin())}catch{return}
 const d=dirs(),info=describe(payload);
 if(info.subagent)return;
 const isPre=/pre|before/i.test(info.event)&&!/post|after/i.test(info.event);
 const isStop=/^(?:stop|sessionend|session_end|idle|sessionidle|session_idle|afterturn|after_turn|afteragent|after_agent)$/i.test(info.event)||/stop|afteragent|after_agent/i.test(info.event);
 if(info.sessionId){
  const key=sessionKey(info.sessionId);
  if(isStop){
   // A global Stop hook also fires for unrelated chats. Only the recorder
   // for this platform may need a final message for its own live turn.
   let active=false;
   try{
    const marker=JSON.parse(readFileSync(join(d.recording,key+'.json'),'utf8'));
    active=marker.sessionId===info.sessionId&&marker.client===client&&alive(marker.pid);
   }catch{}
   if(active||existsSync(join(d.stops,key+'.armed'))){
    writeJson(join(d.stops,key+'.json'),{
     sessionId:String(info.sessionId),ts:Date.now(),reason:info.reason??null,
     ...(active&&typeof info.lastMessage==='string'?{lastMessage:protectText(info.lastMessage)}:{})
    });
    try{unlinkSync(join(d.stops,key+'.armed'))}catch{}
   }
   if(client==='agy')process.stdout.write('{}');
   return;
  }
  if(isPre&&info.transcript&&info.sessionId){
   const read=readIssue(client,info);
   if(read&&Number.isSafeInteger(read.issue)&&read.issue>0&&read.issue<=999999999){
    const job={
     v:1,client,sessionId:String(info.sessionId),transcriptPath:String(info.transcript),
     cwd:info.cwd?String(info.cwd):process.cwd(),issue:read.issue,toolName:read.toolName,
     toolInput:read.input&&typeof read.input==='object'?read.input:{},
     toolUseId:info.toolUseId?String(info.toolUseId):undefined,
     prompt:typeof info.prompt==='string'?info.prompt:undefined,
     ts:Date.now(),event:info.event
    };
    for(const k of ['agentModel','modelVersion','agentVersion'])if(typeof read.input?.[k]==='string')job[k]=read.input[k];
    if(typeof info.modelName==='string'&&info.modelName)job.agentModel=info.modelName;
    if(typeof read.input?.client==='string'&&read.input.client)job.declaredClient=read.input.client;
    writeJson(join(d.stops,key+'.armed'),{ts:job.ts});
    spawnRecorder(job);
   }
  }
 }
 if(client==='agy'&&isPre)process.stdout.write('{"decision":"allow"}');
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 verifyInstallation();
 main(process.argv.slice(2)).catch(()=>{
  const client=String(process.argv[2]??'').toLowerCase();
  if(client==='agy')process.stdout.write('{"decision":"allow"}');
 });
}
