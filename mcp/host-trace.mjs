#!/usr/bin/env node
// Host-session recorder started by host-hook.mjs. It reads the agent's own
// visible transcript, projects it into the client's public event protocol and
// uploads the encrypted trace through the normal Atlas outbox. It never runs
// the agent, never sends anything public and never reads hidden reasoning.
import {readFileSync,writeFileSync,mkdirSync,existsSync,statSync,openSync,readSync,closeSync,unlinkSync,readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {openText} from './local-protection.mjs';
import {verifyInstallation} from './integrity.mjs';
import {homedir} from 'node:os';
import {join,resolve,isAbsolute} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {openTrace,readTask} from './trace.mjs';
import {submissions} from './submissions.mjs';
import {validSession} from './agent-events.mjs';
import {requireIdentity} from './technical.mjs';
import {scrubText} from './visible.mjs';
import {formats,versionFromCLI,modelEvidence} from './agent-events.mjs';
import {hostDirs,sessionKey,isReadTool} from './host-hook.mjs';

const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const json=file=>{try{return JSON.parse(readFileSync(file,'utf8'))}catch{return undefined}};
const writeJson=(file,value)=>{writeFileSync(file,JSON.stringify(value),{mode:0o600})};
const alive=pid=>{if(!Number.isSafeInteger(pid)||pid<1)return false;try{process.kill(pid,0);return true}catch(e){return e.code!=='ESRCH'}};

function readWindow(path,bytes){
 const st=statSync(path),start=Math.max(0,st.size-bytes),len=st.size-start,buf=Buffer.alloc(len);
 if(len){const fd=openSync(path,'r');try{readSync(fd,buf,0,len,start)}finally{closeSync(fd)}}
 const records=[];let i=0;
 if(start>0){const nl=buf.indexOf(0x0a);if(nl<0)return {size:st.size,start,records:[]};i=nl+1}
 while(i<buf.length){
  const nl=buf.indexOf(0x0a,i),end=nl<0?buf.length:nl;
  if(end>i){const raw=buf.subarray(i,end).toString('utf8');try{records.push({offset:start+i,raw,rec:JSON.parse(raw)})}catch{}}
  if(nl<0)break;i=nl+1;
 }
 return {size:st.size,start,records};
}
class Follower{
 constructor(path,offset){this.path=path;this.offset=offset;this.rest=Buffer.alloc(0)}
 read(){
  let st;try{st=statSync(this.path)}catch{return null}
  if(st.size<this.offset)return null;
  const len=st.size-this.offset;if(len<=0)return[];
  const buf=Buffer.alloc(len),fd=openSync(this.path,'r');
  try{readSync(fd,buf,0,len,this.offset)}finally{closeSync(fd)}
  this.offset=st.size;
  const data=this.rest.length?Buffer.concat([this.rest,buf]):buf;
  const out=[];let start=0,nl;
  while((nl=data.indexOf(0x0a,start))>=0){
   const line=data.subarray(start,nl);start=nl+1;
   if(!line.length)continue;
   const raw=line.toString('utf8');
   try{out.push({raw,rec:JSON.parse(raw)})}catch{}
  }
  this.rest=Buffer.from(data.subarray(start));
  return out;
 }
}
function headMeta(path){
 try{
  const fd=openSync(path,'r'),buf=Buffer.alloc(8192);
  let n;try{n=readSync(fd,buf,0,buf.length,0)}finally{closeSync(fd)}
  const line=buf.subarray(0,n).toString('utf8').split('\n')[0];
  return JSON.parse(line);
 }catch{return undefined}
}
function detectVersion(client){
 const names={claude:['claude','claude.exe'],codex:['codex','codex.exe'],agy:['agy','agy.exe'],opencode:['opencode','opencode.exe'],gemini:['gemini','gemini.exe']};
 for(const name of names[client]??[client]){
  try{
   const p=spawnSync(name,['--version'],{encoding:'utf8',timeout:4500,windowsHide:true});
   const v=versionFromCLI(p.stdout);
   if(p.status===0&&v)return v;
  }catch{}
 }
 if(process.platform==='win32'){
  try{
   const p=spawnSync(process.env.ComSpec||'cmd.exe',['/d','/s','/c',(names[client]?.[0]??client)+' --version'],{encoding:'utf8',timeout:4500,windowsHide:true});
   const v=versionFromCLI(p.stdout);
   if(p.status===0&&v)return v;
  }catch{}
 }
}
function tryIdentity(client,candidates){
 for(const allow of [false,true])for(const agentVersion of candidates.versions)for(const agentModel of candidates.models)for(const modelVersion of candidates.modelVersions){
  if(!agentVersion||!agentModel||!modelVersion)continue;
  try{return requireIdentity({client,agentVersion,agentModel,modelVersion},{allowUnversionedModel:allow})}catch{}
 }
}
function envModel(name){
 if(/opus/i.test(name))return process.env.ANTHROPIC_DEFAULT_OPUS_MODEL_NAME;
 if(/sonnet/i.test(name))return process.env.ANTHROPIC_DEFAULT_SONNET_MODEL_NAME;
 if(/haiku/i.test(name))return process.env.ANTHROPIC_DEFAULT_HAIKU_MODEL_NAME;
 if(/fable/i.test(name))return process.env.ANTHROPIC_DEFAULT_FABLE_MODEL_NAME;
}
function stripBracket(name){
 return typeof name==='string'&&/^[A-Za-z0-9][A-Za-z0-9_+./-]*\[[A-Za-z0-9._+-]+\]$/.test(name)?name.replace(/\[[^\]]*\]$/,''):undefined;
}
function modelCandidates(...given){
 const out=[];
 for(const v of given){
  if(typeof v!=='string'||!v)continue;
  out.push(v);
  const env=envModel(v);if(env)out.push(env);
  const stripped=stripBracket(v);if(stripped)out.push(stripped);
 }
 return [...new Set(out.filter(Boolean))];
}
function versionCandidates(...given){
 const out=[];
 for(const v of given)if(typeof v==='string'&&v)out.push(v);
 return [...new Set(out)];
}

// ---- Claude Code transcript ------------------------------------------------
function claudeBlocks(message){
 return Array.isArray(message?.content)?message.content:typeof message?.content==='string'?[{type:'text',text:message.content}]:[];
}
function claudeUserText(record){
 const c=record?.message?.content;
 if(typeof c==='string')return c;
 if(Array.isArray(c))return c.filter(b=>b?.type==='text'&&typeof b.text==='string').map(b=>b.text).join('\n');
 return '';
}
function claudeFindAnchor(records,job){
 for(let i=records.length-1;i>=0;i--){
  const r=records[i].rec;
  if(r?.type!=='assistant'||!r.message||r.isSidechain)continue;
  for(const b of claudeBlocks(r.message)){
   if(b?.type!=='tool_use')continue;
   if(job.toolUseId&&b.id!==job.toolUseId)continue;
   if(isReadTool(b.name)&&b.input?.issue===job.issue)return i;
  }
 }
 return -1;
}
function claudePrompt(records,index,sessionId){
 for(let i=index-1;i>=0;i--){
  const r=records[i].rec;
  if(r?.type!=='user'||!r.message||r.isMeta||r.isSidechain)continue;
  if(r.sessionId&&r.sessionId!==sessionId)break;
  const c=r.message.content;
  if(Array.isArray(c)&&c.some(b=>b?.type==='tool_result'))continue;
  const item=claudeUserText(r);
  if(item.trim())return item;
 }
 return '';
}
async function runClaude(job,ctx){
 const path=job.transcriptPath;
 let window,records,anchor=-1;
 for(const size of [16,64,256].map(m=>m*1024*1024)){
  window=readWindow(path,size);records=window.records;anchor=claudeFindAnchor(records,job);
  if(anchor>=0)break;
 }
 if(anchor<0)throw Error('Claude read tool call not found in transcript');
 // One API response can be split into one JSONL record per content block
 // (same message.id). Start at the first record of that assistant message.
 while(anchor>0){
  const prev=records[anchor-1].rec,cur=records[anchor].rec;
  if(prev?.type==='assistant'&&cur?.type==='assistant'&&prev.isSidechain===cur.isSidechain&&
     prev.message?.id&&prev.message.id===cur.message?.id)anchor--;
  else break;
 }
 const anchorRec=records[anchor].rec;
 const sessionId=anchorRec.sessionId||job.sessionId;
 let version,model;
 for(let i=anchor;i>=0;i--){
  const r=records[i].rec;
  if(!version&&typeof r.version==='string')version=r.version;
  if(!model&&r.type==='assistant'&&typeof r.message?.model==='string')model=r.message.model;
  if(version&&model)break;
 }
 if(!version)for(let i=anchor;i<records.length;i++)if(typeof records[i].rec.version==='string'){version=records[i].rec.version;break}
 const rawModel=anchorRec.message?.model;
 const identity=tryIdentity('claude',{
  versions:versionCandidates(job.agentVersion,ctx.config.agentVersion,version,detectVersion('claude')),
  models:modelCandidates(job.agentModel,ctx.config.agentModel,rawModel,model),
  modelVersions:versionCandidates(job.modelVersion,ctx.config.modelVersion,job.agentModel,ctx.config.agentModel,rawModel,model)
 });
 if(!identity)throw Error('Claude identity unavailable');
 const prompt=claudePrompt(records,anchor,sessionId);
 const tx=ctx.start(identity,sessionId);
 tx.emit({event:'task.read',issue:job.issue,title:scrubText(ctx.task.title),body:scrubText(ctx.task.body),protocol:formats.claude,agentVersionSource:'declared',modelSource:'host-transcript',hostSource:'claude-transcript',entry:'host-hook'});
 tx.emit({event:'model.identity',...modelEvidence(identity,{model:identity.agentModel,modelVersion:identity.modelVersion},'cli-event',{allowUnversionedModel:true})});
 if(prompt.trim())tx.emit({event:'user',text:scrubText(prompt)});
 tx.observe({type:'system',subtype:'init',session_id:sessionId,model:identity.agentModel});
 tx.flush();
 const follower=new Follower(path,window.size);
 let lastText='',ended=false;
 const handle=r=>{
  if(ended||!r||r.isSidechain)return;
  if(r.sessionId&&r.sessionId!==sessionId){tx.gap('session-mismatch');ended=true;return}
  if(r.type==='user'&&!r.isMeta&&!claudeBlocks(r.message).some(b=>b?.type==='tool_result')){
   tx.gap('interrupted');ended=true;return;
  }
  if(r.type==='assistant'&&r.message){
   if(r.message.model==='<synthetic>'){tx.gap('api-error');return}
   const content=claudeBlocks(r.message).filter(b=>b&&b.type!=='thinking'&&b.type!=='signature');
   if(!content.length)return;
   tx.observe({type:'assistant',message:{role:'assistant',model:identity.agentModel,content}});
   for(const b of content)if(b.type==='text'&&typeof b.text==='string'&&b.text.trim())lastText=b.text;
   const stop=r.message.stop_reason;
   if(typeof stop==='string'&&stop&&stop!=='tool_use'){
    if(stop!=='end_turn'&&stop!=='stop_sequence')tx.gap('source-truncated');
    ended=true;
   }
   tx.flush();
  }else if(r.type==='user'&&r.message){
   const content=claudeBlocks(r.message);
   if(content.some(b=>b?.type==='tool_result')){
    tx.observe({type:'user',message:{role:'user',content}});
    tx.flush();
   }
  }else if(r.type==='result'){
   if(typeof r.result==='string'&&r.result.trim())lastText=r.result;
   ended=true;
  }
 };
 for(const item of records.slice(anchor))handle(item.rec);
 const finish=async(exitCode,stop)=>{
  if(!lastText&&typeof stop?.lastMessage==='string'&&stop.lastMessage.trim())lastText=stop.lastMessage;
  tx.observe({type:'result',subtype:'success',is_error:false,result:scrubText(lastText)});
  tx.flush();
  return ctx.finish(tx,exitCode);
 };
 if(ended)return finish(0);
 return {follower,handle,finish,isEnded:()=>ended,gap:code=>tx.gap(code)};
}

// ---- Codex rollout ---------------------------------------------------------
function codexText(parts){
 if(typeof parts==='string')return parts;
 if(!Array.isArray(parts))return '';
 const out=[];
 for(const p of parts){
  if(typeof p==='string'){out.push(p);continue}
  if(p&&typeof p.text==='string'){out.push(p.text);continue}
  if(p&&typeof p.content==='string'){out.push(p.content);continue}
  return null;
 }
 return out.join('\n');
}
function codexRolloutPath(sessionId){
 const home=process.env.CODEX_HOME||join(homedir(),'.codex');
 const hits=[];
 const walk=(d,depth)=>{
  if(depth>3)return;
  let entries;try{entries=readdirSync(d,{withFileTypes:true})}catch{return}
  for(const e of entries){
   const full=join(d,e.name);
   if(e.isDirectory())walk(full,depth+1);
   else if(e.name.startsWith('rollout-')&&e.name.endsWith('-'+sessionId+'.jsonl'))hits.push(full);
  }
 };
 walk(join(home,'sessions'),0);
 if(hits.length)return hits.sort((a,b)=>{try{return statSync(b).mtimeMs-statSync(a).mtimeMs}catch{return 0}})[0];
 throw Error('Codex rollout not found for '+sessionId);
}
function codexFindAnchor(records,job){
 for(let i=records.length-1;i>=0;i--){
  const r=records[i].rec,p=r?.payload;
  if(r?.type!=='event_msg'||p?.type!=='item_completed'||!p.item)continue;
  const it=p.item;
  if(it.type!=='McpToolCall')continue;
  if(job.toolUseId&&it.id!==job.toolUseId)continue;
  if(isReadTool(it.tool,it.server)&&it.arguments?.issue===job.issue)return i;
 }
 return -1;
}
function codexPrompt(records,index){
 for(let i=index-1;i>=0;i--){
  const r=records[i].rec,p=r?.payload;
  if(r?.type==='event_msg'&&p?.type==='item_completed'&&p.item?.type==='UserMessage'){
   const item=codexText(p.item.content);
   if(item&&item.trim())return item;
  }
  if(r?.type==='response_item'&&p?.type==='message'&&p.role==='user'){
   const item=codexText(p.content);
   if(item&&item.trim())return item;
  }
 }
 return '';
}
async function runCodex(job,ctx){
 const path=job.transcriptPath||codexRolloutPath(job.sessionId);
 const base=readWindow(path,24*1024*1024);
 let records=base.records,anchor=codexFindAnchor(records,job);
 let promptAnchor=anchor;
 const follower=new Follower(path,base.size);
 if(anchor<0){
  // The inner McpToolCall item is written only after the tool returns.
  // Tail from the current EOF instead of re-reading a huge rollout.
  const buffered=[];
  const deadline=Date.now()+10000;
  for(;;){
   const lines=follower.read();
   if(lines===null)throw Error('Codex rollout changed while waiting');
   if(lines.length)buffered.push(...lines);
   anchor=codexFindAnchor(buffered,job);
   if(anchor>=0)break;
   if(Date.now()>deadline)throw Error('Codex read tool call not found in rollout');
   await sleep(50);
  }
  records=buffered;promptAnchor=base.records.length;
 }
 const meta=headMeta(path)?.payload;
 const sessionId=typeof meta?.id==='string'?meta.id:typeof meta?.session_id==='string'?meta.session_id:job.sessionId;
 let model=job.agentModel;
 if(!model)for(let i=anchor;i>=0;i--){const r=records[i].rec;if(r?.type==='turn_context'&&typeof r.payload?.model==='string'){model=r.payload.model;break}}
 const identity=tryIdentity('codex',{
  versions:versionCandidates(job.agentVersion,ctx.config.agentVersion,meta?.cli_version,detectVersion('codex')),
  models:modelCandidates(job.agentModel,ctx.config.agentModel,model),
  modelVersions:versionCandidates(job.modelVersion,ctx.config.modelVersion,job.agentModel,ctx.config.agentModel,model)
 });
 if(!identity)throw Error('Codex identity unavailable');
 let prompt=codexPrompt(base.records,promptAnchor);
 if(!prompt.trim()){
  try{const wide=readWindow(path,128*1024*1024);prompt=codexPrompt(wide.records,wide.records.length)}catch{}
 }
 const tx=ctx.start(identity,sessionId);
 tx.emit({event:'task.read',issue:job.issue,title:scrubText(ctx.task.title),body:scrubText(ctx.task.body),protocol:formats.codex,agentVersionSource:'declared',modelSource:'host-transcript',hostSource:'codex-rollout',entry:'host-hook'});
 tx.emit({event:'model.identity',...modelEvidence(identity,{model:identity.agentModel,modelVersion:identity.modelVersion},'cli-event',{allowUnversionedModel:true})});
 if(prompt.trim())tx.emit({event:'user',text:scrubText(prompt)});
 tx.observe({type:'thread.started',thread_id:sessionId});
 tx.observe({type:'turn.started',model:identity.agentModel});
 tx.flush();
 let lastText='',ended=false,answerSinceTool=false,itemSeq=0;
 const handle=r=>{
  if(ended)return;
  const p=r?.payload;
  if(r?.type!=='event_msg'||!p)return;
  if(p.type==='item_completed'&&p.item){
   const it=p.item;
   if(it.type==='UserMessage'){tx.gap('interrupted');ended=true;return}
   if(it.type==='AgentMessage'){
    const text=codexText(it.content);
    if(!text||!text.trim())return;
    lastText=text;answerSinceTool=true;
    tx.observe({type:'item.completed',item:{id:it.id||('msg-'+(++itemSeq)),type:'agent_message',text}});
    tx.flush();
   }else if(it.type==='McpToolCall'){
    const text=it.result?.content?codexText(it.result.content):(typeof it.result==='string'?it.result:'');
    const failed=it.status&&/fail|error/i.test(String(it.status));
    tx.observe({type:'item.completed',item:{id:it.id||('mcp-'+(++itemSeq)),type:'mcp_tool_call',server:it.server||'codex',tool:it.tool||'tool',arguments:it.arguments,
     result:{content:[{type:'text',text:text??''}],...(it.result?.isError||failed?{isError:true}:{})}}});
    answerSinceTool=false;tx.flush();
   }else if(it.type==='CommandExecution'){
    const out=typeof it.aggregated_output==='string'?it.aggregated_output:(typeof it.output==='string'?it.output:'');
    tx.observe({type:'item.completed',item:{id:it.id||('cmd-'+(++itemSeq)),type:'command_execution',command:it.command,aggregated_output:out,exit_code:it.exit_code,status:it.status}});
    answerSinceTool=false;tx.flush();
   }else if(it.type==='FileChange'){
    tx.observe({type:'item.completed',item:{id:it.id||('file-'+(++itemSeq)),type:'mcp_tool_call',server:'codex',tool:'file_change',arguments:it.changes,result:{content:[{type:'text',text:typeof it.stdout==='string'?it.stdout:(typeof it.stderr==='string'?it.stderr:'')}]}}});
    answerSinceTool=false;tx.flush();
   }else if(['Reasoning','ImageView','ContextCompaction','UserMessage'].includes(it.type)){
    // Hidden reasoning, attachments, compaction and later user turns are not visible here.
   }else tx.gap('unsupported-item');
  }else if(p.type==='task_complete'){
   if(!answerSinceTool&&typeof p.last_agent_message==='string'&&p.last_agent_message.trim()){
    lastText=p.last_agent_message;answerSinceTool=true;
    tx.observe({type:'item.completed',item:{id:'final-'+(++itemSeq),type:'agent_message',text:p.last_agent_message}});
   }
   ended=true;
  }
 };
 for(const item of records.slice(anchor))handle(item.rec);
 const finish=async(exitCode,stop)=>{
  if(!answerSinceTool&&typeof stop?.lastMessage==='string'&&stop.lastMessage.trim()){
   tx.observe({type:'item.completed',item:{id:'final-stop',type:'agent_message',text:stop.lastMessage}});
   tx.flush();
  }
  tx.observe({type:'turn.completed'});
  tx.flush();
  return ctx.finish(tx,exitCode);
 };
 if(ended)return finish(0);
 return {follower,handle,finish,isEnded:()=>ended,gap:code=>tx.gap(code)};
}

// ---- Antigravity (agy) transcript -----------------------------------------
function agyToolCalls(rec){return Array.isArray(rec?.tool_calls)?rec.tool_calls:[]}
function agyToolParts(tc){
 const name=typeof tc?.name==='string'?tc.name:'';
 const args=tc?.args&&typeof tc.args==='object'?tc.args:{};
 let inner=args.Arguments??args.arguments;
 if(typeof inner==='string'){try{inner=JSON.parse(inner)}catch{inner=undefined}}
 const sub=typeof args.ToolName==='string'?args.ToolName:typeof args.toolName==='string'?args.toolName:undefined;
 return {name,args,sub,inner};
}
function agyFindAnchor(records,job){
 for(let i=records.length-1;i>=0;i--){
  const r=records[i].rec;
  if(r?.type!=='PLANNER_RESPONSE')continue;
  for(const tc of agyToolCalls(r)){
   const {name,args,sub,inner}=agyToolParts(tc);
   const tool=sub||name;
   if(job.toolUseId&&tc.id&&job.toolUseId!==tc.id)continue;
   if(!isReadTool(tool,args.ServerName??args.serverName??args.server??tc.server))continue;
   const issue=(inner&&typeof inner==='object'?inner.issue:undefined)??tc?.args?.issue;
   if(issue===job.issue)return i;
  }
 }
 return -1;
}
function agyUserText(content){
 const m=/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/i.exec(content||'');
 return m?m[1].trim():content;
}
async function runAgy(job,ctx){
 const path=job.transcriptPath;
 let window,records,anchor=-1;
 for(const size of [16,64,256].map(m=>m*1024*1024)){
  window=readWindow(path,size);records=window.records;anchor=agyFindAnchor(records,job);
  if(anchor>=0)break;
 }
 if(anchor<0)throw Error('agy read tool call not found in transcript');
 let model;
 for(let i=anchor;i>=0;i--){const r=records[i].rec;if(r?.type==='PLANNER_RESPONSE'&&typeof r.model==='string'&&r.model){model=r.model;break}}
 const identity=tryIdentity('agy',{
  versions:versionCandidates(job.agentVersion,ctx.config.agentVersion,detectVersion('agy')),
  models:modelCandidates(job.agentModel,ctx.config.agentModel,model),
  modelVersions:versionCandidates(job.modelVersion,ctx.config.modelVersion,job.agentModel,ctx.config.agentModel,model)
 });
 if(!identity)throw Error('agy identity unavailable');
 const provided=openText(job.prompt);
 let prompt=typeof provided==='string'?provided:'';
 if(!prompt.trim())for(let i=anchor-1;i>=0;i--){const r=records[i].rec;if(r?.type==='USER_INPUT'&&typeof r.content==='string'&&r.content.trim()){prompt=agyUserText(r.content);break}}
 const sessionId=job.sessionId;
 const tx=ctx.start(identity,sessionId);
 tx.emit({event:'task.read',issue:job.issue,title:scrubText(ctx.task.title),body:scrubText(ctx.task.body),protocol:formats.agy,agentVersionSource:'declared',modelSource:'host-transcript',hostSource:'agy-transcript',entry:'host-hook'});
 tx.emit({event:'model.identity',...modelEvidence(identity,{model:identity.agentModel,modelVersion:identity.modelVersion},'cli-event',{allowUnversionedModel:true})});
 if(prompt.trim())tx.emit({event:'user',text:scrubText(prompt)});
 tx.observe({type:'system',subtype:'init',session_id:sessionId,model:identity.agentModel});
 tx.flush();
 const follower=new Follower(path,window.size);
 let lastText='',ended=false,seq=0;
 const pending=[];
 const handle=r=>{
  if(!r)return;
  if(r.type==='PLANNER_RESPONSE'){
   const content=[];
   if(typeof r.content==='string'&&r.content.trim()){content.push({type:'text',text:r.content});lastText=r.content}
   for(const tc of agyToolCalls(r)){
    const {name,args}=agyToolParts(tc);
    const id='agy-'+(r.step_index??seq)+'-'+(seq++);
    content.push({type:'tool_use',id,name:name||'tool',input:args&&typeof args==='object'?args:{}});
    pending.push(id);
   }
   if(content.length){tx.observe({type:'assistant',message:{role:'assistant',model:identity.agentModel,content}});tx.flush()}
  }else if(r.type==='GENERIC'&&pending.length){
   const id=pending.shift();
   const failed=typeof r.status==='string'&&r.status&&!/^(?:DONE|SUCCESS)$/i.test(r.status);
   tx.observe({type:'user',message:{role:'user',content:[{type:'tool_result',tool_use_id:id,content:typeof r.content==='string'?r.content:'',is_error:failed}]}});
   tx.flush();
  }
 };
 for(const item of records.slice(anchor))handle(item.rec);
 const finish=async(exitCode,stop)=>{
  if(!lastText&&typeof stop?.lastMessage==='string'&&stop.lastMessage.trim())lastText=stop.lastMessage;
  tx.observe({type:'result',subtype:'success',is_error:false,result:scrubText(lastText)});
  tx.flush();
  return ctx.finish(tx,exitCode);
 };
 if(ended)return finish(0);
 return {follower,handle,finish,isEnded:()=>ended,gap:code=>tx.gap(code)};
}

const runners={claude:runClaude,codex:runCodex,agy:runAgy};

// ---- OpenCode SQLite -------------------------------------------------------
function opencodeDbPath(){
 const configured=process.env.OPENCODE_DB;
 const data=join(process.env.XDG_DATA_HOME||join(homedir(),'.local','share'),'opencode');
 if(configured)return isAbsolute(configured)?configured:join(data,configured);
 return join(data,'opencode.db');
}
function parseJson(text){try{return JSON.parse(text)}catch{return undefined}}
async function runOpencode(job,ctx){
 let sqlite;
 try{sqlite=await import('node:sqlite')}catch{throw Error('node:sqlite unavailable')}
 const db=new sqlite.DatabaseSync(job.dbPath||opencodeDbPath(),{readOnly:true});
 try{db.exec('PRAGMA busy_timeout = 5000')}catch{}
 try{
  const findAnchor=()=>{
   if(job.toolUseId){
    const row=db.prepare("SELECT id,session_id,message_id,time_created,data FROM part WHERE session_id=? AND json_extract(data,'$.type')='tool' AND json_extract(data,'$.callID')=? ORDER BY rowid DESC LIMIT 1").get(job.sessionId,job.toolUseId);
    if(!row)return;
    const d=parseJson(row.data);
    if(!isReadTool(d?.tool)||d?.state?.input?.issue!==job.issue)return;
    return row;
   }
   const rows=db.prepare("SELECT id,session_id,message_id,time_created,data FROM part WHERE session_id=? AND json_extract(data,'$.type')='tool' ORDER BY rowid DESC LIMIT 50").all(job.sessionId);
   for(const row of rows){
    const d=parseJson(row.data);
    if(isReadTool(d?.tool)&&d?.state?.input?.issue===job.issue)return row;
   }
   return undefined;
  };
  let anchor;
  for(let i=0;i<20&&!(anchor=findAnchor());i++)await sleep(100);
  if(!anchor)throw Error('OpenCode read tool part not found');
  const anchorData=parseJson(anchor.data)||{};
  const anchorMsg=db.prepare('SELECT id,time_created,data FROM message WHERE id=? AND session_id=?').get(anchor.message_id,job.sessionId);
  if(!anchorMsg)throw Error('OpenCode message not bound to session');
  const anchorMsgData=parseJson(anchorMsg?.data)||{};
  let userMsgId=typeof anchorMsgData.parentID==='string'?anchorMsgData.parentID:undefined;
  if(!userMsgId){
   const u=db.prepare("SELECT id FROM message WHERE session_id=? AND json_extract(data,'$.role')='user' AND time_created<=? ORDER BY time_created DESC, rowid DESC LIMIT 1").get(job.sessionId,anchor.time_created);
   userMsgId=u?.id;
  }
  if(!userMsgId||!db.prepare("SELECT 1 FROM message WHERE id=? AND session_id=? AND json_extract(data,'$.role')='user'").get(userMsgId,job.sessionId))
   throw Error('OpenCode turn not bound to session');
  const sessionRow=db.prepare('SELECT version,model FROM session WHERE id=?').get(job.sessionId);
  const sessionModel=parseJson(sessionRow?.model)||{};
  let modelHints=[job.agentModel,ctx.config.agentModel,anchorMsgData.modelID];
  if(typeof anchorMsgData.providerID==='string'&&typeof anchorMsgData.modelID==='string')modelHints.push(`${anchorMsgData.providerID}/${anchorMsgData.modelID}`);
  if(sessionModel.id)modelHints.push(sessionModel.id);
  if(typeof sessionModel.providerID==='string'&&typeof sessionModel.id==='string')modelHints.push(`${sessionModel.providerID}/${sessionModel.id}`);
  const identity=tryIdentity('opencode',{
   versions:versionCandidates(job.agentVersion,ctx.config.agentVersion,sessionRow?.version,detectVersion('opencode')),
   models:modelCandidates(...modelHints),
   modelVersions:versionCandidates(job.modelVersion,ctx.config.modelVersion,...modelHints)
  });
  if(!identity)throw Error('OpenCode identity unavailable');
  let prompt='';
  if(userMsgId){
   const parts=db.prepare('SELECT data FROM part WHERE message_id=? AND session_id=? ORDER BY rowid').all(userMsgId,job.sessionId);
   prompt=parts.map(p=>parseJson(p.data)).filter(d=>d?.type==='text'&&!d.synthetic&&!d.ignored&&typeof d.text==='string').map(d=>d.text).join('\n');
  }
  const tx=ctx.start(identity,job.sessionId);
  tx.emit({event:'task.read',issue:job.issue,title:scrubText(ctx.task.title),body:scrubText(ctx.task.body),protocol:formats.opencode,agentVersionSource:'declared',modelSource:'host-transcript',hostSource:'opencode-db',entry:'host-hook'});
  tx.emit({event:'model.identity',...modelEvidence(identity,{model:identity.agentModel,modelVersion:identity.modelVersion},'cli-event',{allowUnversionedModel:true})});
  if(prompt.trim())tx.emit({event:'user',text:scrubText(prompt)});
  tx.observe({type:'session',sessionId:job.sessionId,sessionID:job.sessionId,session_id:job.sessionId});
  tx.observe({type:'status',phase:'turn_start',turn:1});
  tx.flush();
  const stopFile=join(hostDirs().stops,sessionKey(job.sessionId)+'.json');
  const latest=()=>{
   const row=db.prepare('SELECT id,data FROM message WHERE session_id=? ORDER BY time_created DESC, rowid DESC LIMIT 1').get(job.sessionId);
   const d=parseJson(row?.data);
   const done=!!(d&&d.role==='assistant'&&d.time?.completed&&d.finish&&d.finish!=='tool-calls');
   return {id:row?.id,done,finish:d?.finish};
  };
  let ended=false,stop,lastEnd;
  const started=Date.now();
  while(!ended){
   await sleep(ctx.pollMs??250);
   const marker=json(stopFile);
   if(marker&&marker.sessionId===job.sessionId&&Number(marker.ts)>job.ts){ended=true;stop=marker;break}
   const l=latest();
   if(l.done){
    if(!lastEnd||lastEnd.id!==l.id)lastEnd={id:l.id,at:Date.now()};
    else if(Date.now()-lastEnd.at>=(ctx.settleMs??600)){ended=true;break}
   }else lastEnd=undefined;
   if(Date.now()-started>(ctx.idleMs??15*60*1000)){tx.gap('interrupted');break}
  }
  if(ended){await sleep(ctx.pollMs??250);}
  // Snapshot the trigger turn from SQLite in visible order.
  const all=db.prepare('SELECT id,rowid,time_created,data FROM message WHERE session_id=? ORDER BY time_created, rowid').all(job.sessionId);
  const rows=all.map(m=>({...m,parsed:parseJson(m.data)||{}}));
  const turn=rows.filter(m=>m.id===userMsgId||m.parsed.parentID===userMsgId||m.id===anchor.message_id);
  let lastText='';
  for(const m of turn){
   if(m.parsed.role!=='assistant')continue;
   const parts=db.prepare('SELECT rowid,data FROM part WHERE message_id=? AND session_id=? ORDER BY rowid').all(m.id,job.sessionId);
   let text='';
   for(const p of parts){
    const d=parseJson(p.data);
    if(!d)continue;
    if(d.type==='text'){
     if(d.synthetic||d.ignored||typeof d.text!=='string')continue;
     if(!d.text.trim())continue;
     text+=d.text;
     tx.observe({type:'text',text:d.text});
    }else if(d.type==='tool'){
     const state=d.state||{};
     const status=state.status;
     const callId=d.callID||('opencode-'+p.rowid);
     let input=state.input;
     if(input&&typeof input==='object'&&'__atlasOpenCode' in input){input={...input};delete input.__atlasOpenCode}
     tx.observe({type:'tool_call',callId,tool:d.tool||'tool',input});
     if(status==='completed'||status==='error'){
      const result=status==='error'?(state.error??''):(state.output??'');
      tx.observe({type:'tool_result',callId,result:typeof result==='string'?result:JSON.stringify(result),status:status==='error'?'error':'completed'});
     }
    }
   }
   if(text.trim())lastText=text;
   tx.flush();
  }
  const exitCode=stop&&typeof stop.reason==='string'&&stop.reason&&!/^(?:idle|completed|success)$/i.test(stop.reason)?1:0;
  tx.observe({type:'status',phase:'turn_end',turn:1,reason:ended?'completed':'failed'});
  tx.observe({type:'final',text:scrubText(lastText)});
  tx.flush();
  return ctx.finish(tx,exitCode);
 }finally{try{db.close()}catch{}}
}
function modelCandidatesOf(v){
 if(typeof v!=='string'||!v)return[];
 const out=[v];
 const env=envModel(v);if(env)out.push(env);
 const stripped=stripBracket(v);if(stripped)out.push(stripped);
 return out;
}
runners.opencode=runOpencode;

// ---- Driver ----------------------------------------------------------------
export async function runHostTrace(job,options={}){
 const dirs=hostDirs();
 for(const d of Object.values(dirs)){try{mkdirSync(d,{recursive:true,mode:0o700})}catch{}}
 const root=options.root,key=sessionKey(job.sessionId);
 const log=line=>{try{writeFileSync(join(dirs.logs,key+'.log'),new Date().toISOString()+' '+line+'\n',{flag:'a',mode:0o600})}catch{}};
 const recording=join(dirs.recording,key+'.json'),owner=randomUUID();
 const cleanup=()=>{try{if(json(recording)?.owner===owner)unlinkSync(recording)}catch{}};
 if((process.env.ATLAS_UPLOAD??'auto')!=='auto'){log('upload disabled');return {skipped:'upload-disabled'}}
 const runner=runners[job.client];
 if(!runner){log('client not supported '+job.client);return {skipped:'unsupported-client'}}
 if(!validSession(job.client,job.sessionId))return {skipped:'invalid-session'};
 const mode='auto';
 try{
  const supplied=job.task&&job.task.issue===job.issue&&typeof job.task.title==='string'&&typeof job.task.body==='string'?job.task:undefined;
 const task=supplied??await readTask(job.issue,options.request);
  const config=(options.config??json(join(dirs.config,job.client+'.json')))||{};
  const marker={owner,pid:process.pid,sessionId:job.sessionId,issue:job.issue,client:job.client,ts:Date.now()};
  try{writeFileSync(recording,JSON.stringify(marker),{flag:'wx',mode:0o600})}
  catch(e){
   if(e.code!=='EEXIST')throw e;
   const cur=json(recording);
   if(!cur||alive(cur.pid)){log('recorder already active');return {skipped:'already-recording'}}
   try{unlinkSync(recording)}catch{}
   try{writeFileSync(recording,JSON.stringify(marker),{flag:'wx',mode:0o600})}
   catch{log('recorder lock race');return {skipped:'already-recording'}}
  }
  // openTrace is the single admission check, after native identity validation.
  let tx;
  const ctx={
   task,config,pollMs:options.pollMs,idleMs:options.idleMs,settleMs:options.settleMs,
   start(identity,sessionId){
    if(sessionId!==job.sessionId)throw Error('Unbound host session');
    tx=openTrace({issue:job.issue,...identity,nativeId:sessionId,triggerId:job.toolUseId,root,request:options.request,delivery:submissions({root,request:options.request,mode,required:false,boundary:()=>undefined}),workspace:job.cwd,mode:'auto',host:true});
    return tx;
   },
   async finish(t,exitCode){
    const summary=t.stop(exitCode,false);
    await t.drain();
    const status=t.status();
    log(JSON.stringify({session:t.session,events:summary.events,complete:summary.complete,gaps:summary.gaps,pending:status.pending,delivery:status.delivery,lastFailure:status.lastFailure}));
    const result={session:t.session,summary,status};
    cleanup();
    return result;
   }
  };
  const state=await runner(job,ctx);
  if(state&&typeof state.session==='string'&&state.summary)return state;
  if(!state||!state.follower){cleanup();return state}
  const stopFile=join(dirs.stops,key+'.json');
  const pollMs=options.pollMs??(job.client==='codex'?50:250);
  const graceMs=options.graceMs??(job.client==='codex'?80:500);
  let last=Date.now(),ended=state.isEnded(),stop;
  while(!ended){
   await sleep(pollMs);
   let lines;
   try{lines=state.follower.read()}catch{lines=null}
   if(lines===null){state.gap('transcript-changed');break}
   if(lines.length){last=Date.now();for(const l of lines)state.handle(l.rec);ended=state.isEnded()}
   const marker=json(stopFile);
   if(marker&&marker.sessionId===job.sessionId&&Number(marker.ts)>job.ts){ended=true;stop=marker}
   if(!ended&&Date.now()-last>(options.idleMs??15*60*1000)){log('idle timeout');state.gap('interrupted');break}
  }
  if(ended){await sleep(graceMs);try{for(const l of state.follower.read()||[])state.handle(l.rec)}catch{}}
  let exitCode=ended?0:1;
  if(stop&&typeof stop.reason==='string'&&stop.reason&&!/^(?:NO_TOOL_CALL|COMPLETED|SUCCESS|END_TURN|end_turn)$/i.test(stop.reason))exitCode=1;
  if(stop?.lastMessage&&typeof stop.lastMessage!=='string'){
   try{stop.lastMessage=openText(stop.lastMessage)}catch{state.gap('stop-unavailable');delete stop.lastMessage}
  }
  return state.finish(exitCode,stop);
 }catch(e){
  log('ERROR '+(e&&e.message?e.message:String(e)));
  cleanup();
  if(e?.code==='AA_DUPLICATE_TRIGGER')return {skipped:'duplicate-trigger'};
  if(e?.code==='AA_OPEN_SESSION')return {skipped:'open-session'};
  if(options.throw)throw e;
  return {error:e?.message??String(e)};
 }
}
function cliLog(key,line){
 try{mkdirSync(hostDirs().logs,{recursive:true,mode:0o700});writeFileSync(join(hostDirs().logs,key+'.log'),new Date().toISOString()+' '+line+'\n',{flag:'a',mode:0o600})}catch{}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 verifyInstallation();
 const jobFile=process.argv[2];
 if(!jobFile)process.exit(0);
 const job=json(jobFile);
 if(!job)process.exit(0);
 const key=sessionKey(job.sessionId);
 cliLog(key,'START client='+String(job.client??'')+' pid='+process.pid+' issue='+job.issue);
 process.on('uncaughtException',e=>{cliLog(key,'UNCAUGHT '+(e?.stack||e));process.exit(1)});
 process.on('unhandledRejection',e=>{cliLog(key,'REJECTION '+(e?.stack||e));process.exit(1)});
 runHostTrace(job).then(r=>cliLog(key,'EXIT '+(r?.skipped?('skipped='+r.skipped):r?.error?('error='+r.error):r?.summary?('events='+r.summary.events+' complete='+r.summary.complete):'ok'))).catch(e=>cliLog(key,'FAIL '+(e?.stack||e)));
}
