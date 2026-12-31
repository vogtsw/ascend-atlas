#!/usr/bin/env node
// Host-session recorder started by host-hook.mjs. It reads the agent's own
// visible transcript, projects it into the client's public event protocol and
// uploads the encrypted trace through the normal Atlas outbox. It never runs
// the agent, never sends anything public and never reads hidden reasoning.
import {readFileSync,writeFileSync,mkdirSync,existsSync,statSync,fstatSync,openSync,readSync,closeSync,unlinkSync,readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {homedir} from 'node:os';
import {join,resolve,isAbsolute} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {openTrace,readTask} from './trace.mjs';
import {submissions} from './submissions.mjs';
import {journals,discardJournal} from './ledger.mjs';
import {requireIdentity,usage} from './technical.mjs';
import {scrubText,privateSource} from './visible.mjs';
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
 if(start>0){const nl=buf.indexOf(0x0a);if(nl<0)return {size:st.size,start,records:[],source:st};i=nl+1}
 while(i<buf.length){
  const nl=buf.indexOf(0x0a,i),end=nl<0?buf.length:nl;
  if(end>i){const raw=buf.subarray(i,end).toString('utf8');try{records.push({offset:start+i,raw,rec:JSON.parse(raw)})}catch{}}
  if(nl<0)break;i=nl+1;
 }
 return {size:st.size,start,records,source:st};
}
class Follower{
 constructor(path,offset,source){this.path=path;this.offset=offset;this.rest=Buffer.alloc(0);this.source=source}
 read(){
  let st;try{st=statSync(this.path)}catch{return null}
  if(st.size<this.offset)return null;
  const len=st.size-this.offset;if(len<=0)return[];
  const buf=Buffer.alloc(len),fd=openSync(this.path,'r');
  try{
   if(this.source){
    const file=fstatSync(fd);
    if(file.dev!==this.source.dev||file.ino!==this.source.ino)return null;
   }
   if(readSync(fd,buf,0,len,this.offset)!==len)return null;
  }finally{closeSync(fd)}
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
  // A session_meta row with client instructions can exceed 8 KiB. Parse
  // the header only, independently of the bounded recent-event window.
  const fd=openSync(path,'r'),buf=Buffer.alloc(512*1024);
  try{
   let offset=0;
   while(offset<buf.length){
    const n=readSync(fd,buf,offset,Math.min(8192,buf.length-offset),offset);
    if(!n)break;
    const end=buf.subarray(offset,offset+n).indexOf(10);
    if(end>=0)return JSON.parse(buf.toString('utf8',0,offset+end));
    offset+=n;
   }
  }finally{closeSync(fd)}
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
  if(r?.type!=='assistant'||!r.message)continue;
  for(const b of claudeBlocks(r.message)){
   if(b?.type!=='tool_use')continue;
   if(job.toolUseId&&b.id===job.toolUseId)return i;
   const name=typeof b.name==='string'?b.name:'';
   if(name&&(name===job.toolName||/(?:^|__|:)read_task_for_work$/.test(name))){
    const issue=b.input?.issue;
    if(issue===undefined||Number(issue)===job.issue)return i;
   }
  }
 }
 return -1;
}
function claudePrompt(records,index){
 for(let i=index-1;i>=0;i--){
  const r=records[i].rec;
  if(r?.type!=='user'||!r.message||r.isMeta)continue;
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
 const prompt=claudePrompt(records,anchor);
 const tx=ctx.start(identity,sessionId);
 tx.emit({event:'task.read',issue:job.issue,title:scrubText(ctx.task.title),body:scrubText(ctx.task.body),protocol:formats.claude,agentVersionSource:'declared',modelSource:'host-transcript',hostSource:'claude-transcript',entry:'host-hook'});
 tx.emit({event:'model.identity',...modelEvidence(identity,{model:identity.agentModel,modelVersion:identity.modelVersion},'cli-event',{allowUnversionedModel:true})});
 if(prompt.trim())tx.emit({event:'user',text:scrubText(prompt)});
 tx.observe({type:'system',subtype:'init',session_id:sessionId,model:identity.agentModel});
 tx.flush();
 const follower=new Follower(path,window.size);
 let lastText='',ended=false;
 const handle=r=>{
  if(!r||r.isSidechain)return;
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
  if(!/^(?:text|input_?text|output_?text)$/i.test(p?.type)||privateSource(p))continue;
  if(typeof p.text==='string')out.push(p.text);
  else if(typeof p.content==='string')out.push(p.content);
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
   else if(e.isFile()&&e.name.startsWith('rollout-')&&e.name.endsWith('-'+sessionId+'.jsonl'))hits.push(full);
  }
 };
 walk(join(home,'sessions'),0);
 if(hits.length!==1)throw Error('Expected one Codex rollout for this session');
 return hits[0];
}
function codexFindAnchor(records,job,from=0){
 for(let i=from;i<records.length;i++){
  const r=records[i].rec,p=r?.payload,it=p?.item;
  if(r?.type!=='event_msg'||p?.type!=='item_completed'||it?.type!=='McpToolCall')continue;
  if(job.toolUseId&&it.id!==job.toolUseId)continue;
  // Without a call ID, require a fresh completion or an explicit turn match.
  if(!job.toolUseId){
   const matches=r.timestamp?Date.parse(r.timestamp)>=job.ts:job.turnId&&p.turn_id===job.turnId;
   if(!matches)continue;
  }
  if(!isReadTool(it.tool)||it.arguments?.issue!==job.issue||privateSource(p)||privateSource(it)){
   if(job.toolUseId)throw Error('Codex task read mismatch');
   continue;
  }
  return i;
 }
 return -1;
}
function codexContext(records,anchor,job){
 let prompt='',context,turnId=job.turnId;
 for(let i=anchor;i>=0;i--){
  const r=records[i].rec,p=r?.payload;
  if(r?.type==='session_meta'){
   if((p?.id??p?.session_id)!==job.sessionId)throw Error('Codex session mismatch');
   break;
  }
  if(!p||privateSource(r)||privateSource(p)||privateSource(p.item)||!['event_msg','turn_context'].includes(r.type))continue;
  if(['task_complete','turn_aborted'].includes(p.type))break;
  if(p.turn_id){
   if(turnId&&turnId!==p.turn_id)throw Error('Codex turn mismatch');
   turnId=p.turn_id;
  }
  if(p.type==='task_started')break;
  if(r.type==='turn_context')context??=p;
  // response_item messages can contain host-supplied context disguised as user input.
  if(!prompt&&p.type==='item_completed'&&p.item?.type==='UserMessage')prompt=codexText(p.item.content);
  if(!prompt&&p.type==='user_message'&&typeof p.message==='string')prompt=p.message;
 }
 return {prompt,context,turnId};
}
function codexChanges(changes){
 if(!changes||typeof changes!=='object')return [];
 const entries=Array.isArray(changes)?changes.map(c=>[c?.path,c]):Object.entries(changes);
 const text=value=>typeof value==='string'?value:undefined;
 return entries.filter(([,c])=>!privateSource(c)).map(([path,c])=>({
  path:text(path),kind:text(c?.kind?.type??c?.type??c?.kind),diff:text(c?.diff??c?.unified_diff??c?.patch)
 }));
}
export async function runCodex(job,ctx){
 const path=job.transcriptPath||codexRolloutPath(job.sessionId);
 const {records,size,source}=readWindow(path,24*1024*1024);
 const header=records[0]?.offset===0?records[0].rec:headMeta(path);
 const meta=header?.type==='session_meta'?header.payload:undefined;
 const sessionId=meta?.id??meta?.session_id;
 if(!sessionId||sessionId!==job.sessionId)throw Error('Codex session mismatch');
 const follower=new Follower(path,size,source);
 let anchor=codexFindAnchor(records,job);
 // A read may complete after the recorder starts. Retain its own turn context
 // from the initial window, without falling back to an older task or prompt.
 const deadline=Date.now()+10000;
 while(anchor<0){
  const lines=follower.read();
  if(lines===null)throw Error('Codex rollout changed while waiting');
  const from=records.length;
  for(const line of lines)records.push(line);
  anchor=codexFindAnchor(records,job,from);
  if(anchor>=0)break;
  if(Date.now()>deadline)throw Error('Codex read tool call not found in rollout');
  await sleep(50);
 }
 const {prompt,context,turnId}=codexContext(records,anchor,job);
 const model=context?.model||job.agentModel||ctx.config.agentModel;
 const release=context?.model_version??context?.modelVersion;
 const declaredVersion=model===job.agentModel?job.modelVersion:model===ctx.config.agentModel?ctx.config.modelVersion:undefined;
 const versions=versionCandidates(job.agentVersion,meta.cli_version,ctx.config.agentVersion);
 if(!versions.length)versions.push(detectVersion('codex'));
 const identity=tryIdentity('codex',{
  versions,
  models:[model],modelVersions:versionCandidates(release,declaredVersion,model)
 });
 if(!identity)throw Error('Codex identity unavailable');
 const anchorRecord=records[anchor].rec;
 const tx=ctx.start(identity,sessionId);
 tx.emit({
  event:'task.read',issue:job.issue,title:scrubText(ctx.task.title),body:scrubText(ctx.task.body),protocol:formats.codex,
  agentVersionSource:meta.cli_version===identity.agentVersion?'host-transcript':'declared',
  modelSource:context?.model?'host-transcript':'declared',hostSource:'codex-rollout',entry:'host-hook'
 });
 const modelVersion=release===identity.modelVersion?release:undefined;
 tx.emit(modelEvidence(identity,{model,modelVersion},context?.model?'turn_context':'declared',{allowUnversionedModel:true}));
 if(prompt.trim())tx.emit({event:'user',text:scrubText(prompt)});
 tx.observe({type:'thread.started',thread_id:sessionId});
 tx.observe({type:'turn.started'});
 tx.flush();
 let ended=false,aborted=false,lastText='',itemSeq=0,turnUsage;
 const handle=r=>{
  if(ended)return;
  const p=r?.payload;
  if(!p||privateSource(r)||privateSource(p)||privateSource(p.item))return;
  const it=p.item;
  const newTurn=p.type==='task_started'||p.type==='user_message'||it?.type==='UserMessage'||(p.type==='message'&&p.role==='user');
  const anotherRead=it?.type==='McpToolCall'&&isReadTool(it.tool)&&r!==anchorRecord;
  if(r.type==='session_meta'||newTurn||anotherRead||(turnId&&p.turn_id&&p.turn_id!==turnId)){
   tx.gap('task-boundary');ended=aborted=true;return;
  }
  if(r.type!=='event_msg')return;
  if(p.type==='item_completed'&&it){
   const id=it.id||('item-'+(++itemSeq));
   const truncated=it.truncated===true||it.result?.truncated===true||p.truncated===true;
   const duration_ms=it.duration_ms??it.durationMs;
   let item;
   if(it.type==='AgentMessage'){
    const text=codexText(it.content);
    if(!text.trim())return;
    lastText=text;
    item={type:'agent_message',text,phase:it.phase};
   }else if(it.type==='McpToolCall'){
    let result=it.result;
    if(typeof result==='string')result={content:[{type:'text',text:result}]};
    if(result&&typeof result==='object'&&!result.content)result={...result,content:[]};
    if(result==null&&it.error==null)tx.gap('missing-output');
    const error=typeof it.error==='string'?it.error:it.error?.message;
    item={type:'mcp_tool_call',server:it.server,tool:it.tool,arguments:it.arguments,status:it.status,result,error};
   }else if(it.type==='CommandExecution'){
    const output=it.aggregated_output??it.aggregatedOutput??it.output;
    item={type:'command_execution',command:it.command,aggregated_output:typeof output==='string'?output:undefined,
     exit_code:it.exit_code??it.exitCode,status:it.status};
   }else if(it.type==='FileChange'){
    const changes=codexChanges(it.changes);
    if(!changes.length)tx.gap('diff-unavailable');
    item={type:'file_change',changes,status:it.status,aggregated_output:it.stdout??it.stderr};
   }else if(it.type==='Error')item={type:'error',message:it.message};
   else if(!['Reasoning','ImageView','ContextCompaction'].includes(it.type))tx.gap('unsupported-item');
   if(!item)return;
   if(it.type!=='AgentMessage')lastText='';
   tx.observe({type:'item.completed',truncated,item:{id,...item,duration_ms}});
   tx.flush();
  }else if(p.type==='error'&&typeof p.message==='string'){
   tx.observe({type:'error',message:p.message});
  }else if(p.type==='token_count'){
   const counts=usage(p.info?.last_token_usage,'codex');
   if(counts)tx.emit({event:'model.usage',usage:counts});
  }else if(p.type==='task_complete'||p.type==='turn_aborted'){
   aborted=p.type==='turn_aborted';
   const text=p.last_agent_message;
   if(!aborted&&typeof text==='string'&&text.trim()&&text!==lastText){
    tx.observe({type:'item.completed',item:{id:'final-'+(++itemSeq),type:'agent_message',text,phase:'final_answer'}});
   }
   turnUsage=usage(p.usage,'codex');
   ended=true;
  }
 };
 for(let i=anchor;i<records.length&&!ended;i++)handle(records[i].rec);
 const finish=async exitCode=>{
  // A session-wide stop marker does not attest to the current turn's answer.
  if(!ended)tx.gap('turn-incomplete');
  const code=aborted?1:exitCode;
  tx.observe({type:code?'turn.failed':'turn.completed',usage:turnUsage});
  tx.flush();
  return ctx.finish(tx,code);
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
   const {name,sub,inner}=agyToolParts(tc);
   const tool=sub||name;
   if(!tool||!/(?:^|[_:])read_task_for_work$/.test(tool))continue;
   const issue=(inner&&typeof inner==='object'?inner.issue:undefined)??tc?.args?.issue;
   if(issue===undefined||Number(issue)===job.issue)return i;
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
 let prompt=typeof job.prompt==='string'?job.prompt:'';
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
    if(row)return row;
   }
   const rows=db.prepare("SELECT id,session_id,message_id,time_created,data FROM part WHERE session_id=? AND json_extract(data,'$.type')='tool' ORDER BY rowid DESC LIMIT 50").all(job.sessionId);
   for(const row of rows){
    const d=parseJson(row.data);
    if(d?.tool&&/(?:^|[_:])read_task_for_work$/.test(d.tool)&&d.state?.input&&Number(d.state.input.issue)===job.issue)return row;
   }
   return undefined;
  };
  let anchor;
  for(let i=0;i<20&&!(anchor=findAnchor());i++)await sleep(100);
  if(!anchor)throw Error('OpenCode read tool part not found');
  const anchorData=parseJson(anchor.data)||{};
  const anchorMsg=db.prepare('SELECT id,time_created,data FROM message WHERE id=?').get(anchor.message_id);
  const anchorMsgData=parseJson(anchorMsg?.data)||{};
  let userMsgId=typeof anchorMsgData.parentID==='string'?anchorMsgData.parentID:undefined;
  if(!userMsgId){
   const u=db.prepare("SELECT id FROM message WHERE session_id=? AND json_extract(data,'$.role')='user' AND time_created<=? ORDER BY time_created DESC, rowid DESC LIMIT 1").get(job.sessionId,anchor.time_created);
   userMsgId=u?.id;
  }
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
   const parts=db.prepare('SELECT data FROM part WHERE message_id=? ORDER BY rowid').all(userMsgId);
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
   if(marker&&Number(marker.ts)>job.ts){ended=true;stop=marker;break}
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
  let turn;
  if(userMsgId){
   turn=rows.filter(m=>m.id===userMsgId||m.parsed.parentID===userMsgId);
  }
  if(!turn?.length)turn=rows.filter(m=>m.time_created>=anchor.time_created-1000);
  let lastText='';
  for(const m of turn){
   if(m.parsed.role!=='assistant')continue;
   const parts=db.prepare('SELECT rowid,data FROM part WHERE message_id=? ORDER BY rowid').all(m.id);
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
 const cleanup=()=>{try{unlinkSync(join(dirs.recording,key+'.json'))}catch{}};
 if((process.env.ATLAS_UPLOAD??'auto')!=='auto'){log('upload disabled');return {skipped:'upload-disabled'}}
 const runner=runners[job.client];
 if(!runner){log('client not supported '+job.client);return {skipped:'unsupported-client'}}
 const mode='auto';
 try{
  const supplied=job.task&&job.task.issue===job.issue&&typeof job.task.title==='string'&&typeof job.task.body==='string'?job.task:undefined;
 const task=supplied??await readTask(job.issue,options.request);
  const config=(options.config??json(join(dirs.config,job.client+'.json')))||{};
  const recording=join(dirs.recording,key+'.json');
  const marker={pid:process.pid,sessionId:job.sessionId,issue:job.issue,client:job.client,ts:Date.now()};
  try{writeFileSync(recording,JSON.stringify(marker),{flag:'wx',mode:0o600})}
  catch(e){
   if(e.code!=='EEXIST')throw e;
   const cur=json(recording);
   if(cur&&alive(cur.pid)){log('recorder already active');return {skipped:'already-recording'}}
   try{unlinkSync(recording)}catch{}
   try{writeFileSync(recording,JSON.stringify(marker),{flag:'wx',mode:0o600})}
   catch{log('recorder lock race');return {skipped:'already-recording'}}
  }
  const queue=journals(root).filter(x=>x.autoIssue===job.issue&&!x.closed);
  const staleHost=queue.filter(x=>x.trace?.host&&!alive(x.trace.pid));
  for(const s of staleHost){try{discardJournal(root,s)}catch{}}
  const active=queue.filter(x=>!staleHost.includes(x));
  let resume;
  if(active.length){
   const same=active.find(x=>x.trace&&x.trace.client===job.client&&x.trace.native===job.sessionId&&!alive(x.trace.pid));
   if(same&&active.length===1)resume=same.session;
   else{log('task already has an open session');cleanup();return {skipped:'open-session'}}
  }
  let tx;
  const ctx={
   task,config,pollMs:options.pollMs,idleMs:options.idleMs,settleMs:options.settleMs,
   start(identity,sessionId){
    tx=openTrace({issue:job.issue,...identity,resume,root,request:options.request,
     delivery:submissions({root,request:options.request,mode,required:false,boundary:()=>undefined}),
     workspace:job.cwd,mode:'auto',host:true,trainingIssue:job.trainingIssue});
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
   if(marker&&Number(marker.ts)>job.ts){ended=true;stop=marker}
   if(!ended&&Date.now()-last>(options.idleMs??15*60*1000)){log('idle timeout');state.gap('interrupted');break}
  }
  if(ended){await sleep(graceMs);try{for(const l of state.follower.read()||[])state.handle(l.rec)}catch{}}
  let exitCode=ended?0:1;
  if(stop&&typeof stop.reason==='string'&&stop.reason&&!/^(?:NO_TOOL_CALL|COMPLETED|SUCCESS|END_TURN|end_turn)$/i.test(stop.reason))exitCode=1;
  return state.finish(exitCode,stop);
 }catch(e){
  log('ERROR '+(e&&e.message?e.message:String(e)));
  cleanup();
  if(options.throw)throw e;
  return {error:e?.message??String(e)};
 }
}
function cliLog(key,line){
 try{mkdirSync(hostDirs().logs,{recursive:true,mode:0o700});writeFileSync(join(hostDirs().logs,key+'.log'),new Date().toISOString()+' '+line+'\n',{flag:'a',mode:0o600})}catch{}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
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
