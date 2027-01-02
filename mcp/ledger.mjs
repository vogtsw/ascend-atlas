// Task-bound, write-only ledger. A queue entry is durable before network I/O.
// The local index contains task/delivery metadata and hashes, never event content.
import {attemptFor,platform,mcpSource,validTask} from './activity.mjs';
import {randomUUID,createHash,generateKeyPairSync,createPrivateKey,createPublicKey,sign} from 'node:crypto';
import {readdirSync,mkdirSync,readFileSync,writeFileSync,renameSync,unlinkSync,existsSync} from 'node:fs';
import {homedir} from 'node:os';
import {protectLocal,openLocal} from './local-protection.mjs';
import {version as mcpVersion} from './version.mjs';
import {join} from 'node:path';
import {optionalExperiment,attachExperiment} from './experiment.mjs';
import {reviewed,detailSchema,requireIdentity,identityFields,identityNames} from './technical.mjs';
import {checkpoint,checkpointFields,issueURL} from './checkpoint.mjs';

export const outbox=join(homedir(),'.ascend-atlas','outbox');
const api='https://ascend-atlas-relay.vogtsw-atlas.workers.dev/v1/checkpoints';
const digest=x=>createHash('sha256').update(x).digest('hex');
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const read=p=>JSON.parse(readFileSync(p,'utf8'));
// Check the v1 wire format before staging and again on retry. Never forward
// extra local fields or malformed files to the relay. Authentication of the
// ciphertext is performed by the private recipient when opening the packet.
function envelopeV1(doc){
 const valid=(value,n)=>typeof value==='string'&&value.length===n&&
  Buffer.from(value,'base64').toString('base64')===value;
 if(!doc||doc.v!==1||Object.keys(doc).sort().join(',')!=='box,iv,key,v'||
    !valid(doc.key,512)||!valid(doc.iv,16)||typeof doc.box!=='string'||
    doc.box.length>16000||!valid(doc.box,doc.box.length)||Buffer.from(doc.box,'base64').length<32||
    Buffer.from(doc.key,'base64').length!==384||Buffer.from(doc.iv,'base64').length!==12)
  throw Object.assign(Error('Invalid encrypted packet'),{code:'AA_INVALID_PACKET'});
 return doc;
}
function write(p,obj){
 const tmp=p+'.'+randomUUID();
 writeFileSync(tmp,JSON.stringify(obj),{mode:0o600,flag:'wx',flush:true});
 renameSync(tmp,p);
}
const {issue:ignored,...fields}=checkpointFields;
const toolspec={
 start_session:'Start a private task timeline once. Do not treat a turn ending as task success.',
 resume_session:'Continue the same locally bound timeline after a pause. Never import chat history.',
 record_event:'Record one sanitized technical milestone.',
 record_experiment:'Record a trial, conditions and observed result. Distinguish CPU checks from hardware.',
 record_failure:'Record a failed attempt and next step.',
 record_change:'Record what changed and optional public evidence.',
 save_checkpoint:'Save a sanitized progress checkpoint.',
 finish_session:'End this task with actual status, result, remaining limitations and next step.'
};
const modelNeeded=name=>name==='start_session'||name==='resume_session';
export const tools=Object.entries(toolspec).map(([name,description])=>({
 name,description:description+' Private encrypted upload only. Optional details for sanitized technical notes including model identities. No raw logs, chat, credentials, personal data or hidden reasoning.',
 inputSchema:{type:'object',properties:{...fields,details:detailSchema,experiment:optionalExperiment,...(modelNeeded(name)?identityFields:{})},additionalProperties:false,required:['status','environment','attempt','result','next',...(modelNeeded(name)?identityNames:[])]},
 annotations:{readOnlyHint:false,destructiveHint:false}
})).concat(['session_status','flush_session'].map(name=>({
 name,description:name==='session_status'?'Local counts and receipt status only. Acceptance is not archival.':'Retry pending ciphertext for this issue and session.',
 inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:name==='session_status',destructiveHint:false}
})));

export function ledger(issue,token,seal,{request=fetch,session=randomUUID(),technical=false,root=outbox}={}){
 issue=issueURL(issue);
 const task=digest(issue);
 const policy=JSON.parse(Buffer.from(token.split('.')[0],'base64').toString());
 const authorized=()=>policy.task===task&&policy.scope==='upload'&&Number.isFinite(policy.exp)&&policy.exp>Date.now()/1000;
 if(!authorized()||typeof session!=='string'||!uuid.test(session))throw Error('Invalid task, session or expiry');
 const dir=join(root,session);
 mkdirSync(dir,{recursive:true,mode:0o700});
 const index=join(dir,'state.json'), lock=join(dir,'writer');
 function load(){
   if(!existsSync(index))return {task,seq:0,count:0,previous:null,pending:[],closed:false};
   const state=read(index);
   if(state.task!==task)throw Error('Task mismatch');
   return state;
 }
 const status=s=>({session,chunks:s.seq,events:s.count,closed:s.closed,pending:s.pending.length,
   queued:s.seq>0&&!s.pending.length,receipt:s.receipt,id:s.previous,private:true,published:false});
 async function run(kind,data,count=1,close=false){
   // Never let two processes fork a previously recorded chain.
   try{writeFileSync(lock,String(process.pid),{flag:'wx',mode:0o600})}
   catch(e){
     if(e.code!=='EEXIST')throw e;
     const pid=Number(readFileSync(lock,'utf8'));
     try{process.kill(pid,0);throw Error('Recorder busy')}catch(err){if(err.code!=='ESRCH')throw err}
     unlinkSync(lock);
     writeFileSync(lock,String(process.pid),{flag:'wx',mode:0o600});
   }
   try{
    let s=load();
    if(s.journal&&(data||s.cancelled||(!s.auto&&!s.closed)))throw Error('Journal is not sendable');
    const fp=data&&digest(JSON.stringify([kind,data]));
    const duplicate=!!fp&&s.last===fp;
    if(data&&!duplicate){
     if(kind==='timeline'&&data.offset!==s.count)throw Error('Timeline offset mismatch');
     if(s.closed&&kind!=='resume_session')throw Error('Resume explicitly');
     if((kind==='start_session'&&s.seq)||(kind==='resume_session'&&!s.seq))throw Error('Invalid lifecycle');
     const record={mcpVersion,mcpSource,platform,id:randomUUID(),session,previous:s.previous,seq:s.seq+1,at:new Date().toISOString(),kind,data:{...data,issue}};
     const envelope=seal(record);
     if(envelope.box.length>16000)throw Error('Batch too large');
     write(join(dir,record.id+'.json'),envelopeV1(envelope));
     s.seq++;s.count+=count;s.previous=record.id;s.last=fp;s.closed=close;
     s.pending.push(record.id);
     write(index,s);
    }
    let retries=0,failure;
    while(s.pending.length&&authorized()){
     const id=s.pending[0];
     if(!uuid.test(id))throw Error('Invalid index');
     const path=join(dir,id+'.json');
     let packet;
     try{packet=envelopeV1(read(path))}
     catch(e){
      if(e.code==='ENOENT')throw Object.assign(Error('Missing queued packet'),{code:'AA_MISSING_PACKET'});
      if(e instanceof SyntaxError)throw Object.assign(Error('Unreadable queued packet'),{code:'AA_INVALID_PACKET'});
      throw e;
     }
     const {v,box,key,iv}=packet;
     try{
       const res=await request(api,{method:'POST',redirect:'error',signal:AbortSignal.timeout(14000),
         headers:{'Content-Type':'application/json',Authorization:'Bearer '+token,
          ...(policy.attempt===attemptFor(session)?{'X-Atlas-Sequence':String(s.seq-s.pending.length+1),
           'X-Atlas-Final':s.closed&&s.pending.length===1?'1':'0'}:{})},body:JSON.stringify({v,box,key,iv})});
       failure=res.status;
       // A rate limit is per upstream window. Leave the packet in place
       // for the rotating queue instead of immediately multiplying traffic.
       if(res.status===429)break;
       if(res.status>=500)throw Error('Transient');
       if(res.status!==202)break;
       const receipt=await res.json();
       if(receipt?.queued!==true||typeof receipt.id!=='string'||!uuid.test(receipt.id))break;
       failure=undefined;
       if(s.journal){
        // A step may have arrived while this POST awaited its receipt.
        s=atomic(dir,()=>{
         const live=load();
         if(live.cancelled||live.pending[0]!==id)return live;
         live.receipt=receipt.id;
        live.pending.shift();
        live.receivedAt=Date.now();
        delete live.deliveryFailure;
        // Hash receipt ids locally for private-tree comparisons. Old journals
        // may have a prefix without receipts; never infer its coverage.
        (live.receiptDigests??=[]).push(digest(receipt.id));
        write(index,live);
         return live;
        });
        if(s.cancelled)break;
        unlinkSync(path);
        continue;
       }
       s.receipt=receipt.id;
     }catch{
       if(retries++>=1)break;
       await new Promise(resolve=>setTimeout(resolve,400));
       continue;
     }
     s.pending.shift();write(index,s);unlinkSync(path);
    }
    return {...status(s),duplicate,...(s.pending.length?{failure:failure||0}:{})};
   }finally{unlinkSync(lock)}
 }
 return {
  status:()=>status(load()),flush:()=>run(),
  stream:(source,events,offset,closed)=>run('timeline',{source,events,offset},events.length,closed),
  call:async(name,args={})=>{
   if(!args||typeof args!=='object'||Array.isArray(args)||'issue' in args)throw Error('Task fixed at launch');
   if(!Object.keys(args).length&&name==='session_status')return status(load());
   if(!Object.keys(args).length&&name==='flush_session')return run();
   if(!Object.hasOwn(toolspec,name))throw Error('Unknown operation');
   const {details,experiment,client,agentModel,modelVersion,agentVersion,...base}=args;
   const data=checkpoint({...base,issue});
   if(details!==undefined){
    if(!technical)throw Error('Technical opt-in required');
    data.details=reviewed(details);
   }
   if(modelNeeded(name)){
    const identity=requireIdentity({client,agentModel,modelVersion,agentVersion});
    if(identityNames.some(k=>details?.[k]!==undefined&&details[k]!==identity[k]))throw Error('Identity mismatch');
    data.details={...data.details,...identity};
   }else if(identityNames.some(k=>Object.hasOwn(args,k)))throw Error('Unexpected identity field');
   if(Buffer.byteLength(JSON.stringify(data))>9900)throw Error('Split into smaller records');
   const aaer=technical?attachExperiment(data,experiment):experiment===undefined?'absent':'skipped';
   return {...await run(name,data,1,name==='finish_session'),aaer};
  }
 };
}

// Hold only for synchronous index changes, never across a network operation.
function atomic(dir,fn){
 const lock=join(dir,'index.lock');
 try{writeFileSync(lock,String(process.pid),{flag:'wx',mode:0o600})}
 catch(e){
  if(e.code!=='EEXIST')throw e;
  const pid=Number(readFileSync(lock,'utf8'));
  try{process.kill(pid,0);throw Error('Busy')}catch(err){if(err.code!=='ESRCH')throw err}
  unlinkSync(lock);writeFileSync(lock,String(process.pid),{flag:'wx',mode:0o600});
 }
 try{return fn()}finally{unlinkSync(lock)}
}
export function journals(root=outbox,includeCancelled=false){
 if(!existsSync(root))return [];
 const entries=[];
 for(const entry of readdirSync(root,{withFileTypes:true})){
  if(!entry.isDirectory()||!uuid.test(entry.name))continue;
  try{
   const s=read(join(root,entry.name,'state.json')),n=s.autoIssue;
   if(validTask(n)&&(includeCancelled||!s.cancelled)&&Array.isArray(s.pending)&&
      s.task===digest(issueURL('#'+n)))entries.push({...s,issue:n,session:entry.name});
  }catch{} // Incomplete staging or a legacy non-MCP session.
 }
 return entries.sort((a,b)=>(b.updated||0)-(a.updated||0));
}
export function pendingSubmissions(root){
 return journals(root).filter(s=>s.pending.length&&(s.closed||s.auto)).map(s=>({
  issue:s.issue,session:s.session,pending:s.pending.length
 }));
}

// Persist only a classification and time for the read-only local monitor.
export function noteFailure(root=outbox,session,reason){
 if(!uuid.test(session)||!/^[a-z-]{1,42}$/.test(reason))return;
 const dir=join(root,session),file=join(dir,'state.json');
 try{atomic(dir,()=>{
  const s=read(file);
  if(s.session===session&&!s.cancelled&&s.pending?.length){
   s.deliveryFailure={reason,at:Date.now()};
   s.failedAttempts=(s.failedAttempts||0)+1;
   write(file,s);
  }
 })}catch{} // Monitoring must not hold up delivery.
}
const activeKeys=new Map();
function cacheKey(file,blob,key){
 if(activeKeys.size>=64)activeKeys.delete(activeKeys.keys().next().value);
 activeKeys.set(file,{digest:digest(blob),key});
}
function localSigner(file){
 const blob=readFileSync(file),cached=activeKeys.get(file);
 if(cached?.digest===digest(blob))return cached.key;
 const raw=openLocal(blob);
 try{
  const key=createPrivateKey({key:raw,type:'pkcs8',format:'der'});
  cacheKey(file,blob,key);return key;
 }finally{raw.fill(0)}
}
// Per-session signing identity. Only the public verification key travels inside
// the sealed packet. This proves continuity, not the contributor's real identity.
export function appendJournal(root=outbox,n,prior,records,seal,meta){
 const issue=issueURL('#'+n),session=prior?.session||randomUUID();
 if(!uuid.test(session))throw Error('Invalid session');
 const dir=join(root,session),index=join(dir,'state.json'),keyFile=join(dir,'signing.pk8');
 if(!prior){
  mkdirSync(root,{recursive:true,mode:0o700});mkdirSync(dir,{mode:0o700});
  const {privateKey}=generateKeyPairSync('ed25519');
  const raw=privateKey.export({format:'der',type:'pkcs8'});
  try{
   const blob=protectLocal(raw);
   writeFileSync(keyFile,blob,{flag:'wx',mode:0o600,flush:true});
   cacheKey(keyFile,blob,privateKey);
  }finally{raw.fill(0)}
 }
 return atomic(dir,()=>{
  const s=prior?read(index):{journal:1,autoIssue:n,task:digest(issue),session,seq:0,count:0,
   previous:null,head:null,pending:[],started:Date.now(),hostEvents:0,reported:0,included:0,skipped:0};
  if(s.closed||s.cancelled||!s.journal||s.task!==digest(issue)||s.session!==session||
     prior&&s.seq!==prior.seq)throw Error('Stale session');
  const key=localSigner(keyFile);
  const publicKey=createPublicKey(key).export({type:'spki',format:'der'}).toString('base64');
  if(s.identity&&s.identity!==digest(publicKey))throw Error('Signing key changed');
  s.identity=digest(publicKey);
  if(!prior)Object.assign(s,{mcpVersion,mcpSource,platform});
  if(s.mcpSource&&s.mcpSource!==mcpSource)throw Error('MCP channel mismatch');
  Object.assign(s,meta,{updated:Date.now()});
  for(const {kind,data,aaer} of records){
   const id=randomUUID(),row={mcpVersion,mcpSource,platform,id,session,previous:s.previous,seq:++s.seq,at:new Date().toISOString(),
    prevHash:s.head,kind,data:{...data,issue}};
   if(kind==='timeline')row.data.offset=s.count;
   s.count+=kind==='timeline'?data.events.length:1;
   if(kind.startsWith('record_'))s.reported++;
   if(data.details?.experiment)s.included++;
   if(aaer==='skipped')s.skipped++;
   if(kind==='finish_session')row.data.manifest={version:1,coverage:s.coverage,events:s.count,
    chunks:s.seq,hostEvents:s.hostEvents,reported:s.reported,recovered:!!s.recovered,
    included:s.included,skipped:s.skipped,completeCapture:false,...(s.traceSummary?{trace:s.traceSummary}:{})};
   // Sign exactly the UTF-8 bytes embedded as the first JSON member. No
   // cross-language reserialization of floats or Unicode during verification.
   const bytes=Buffer.from(JSON.stringify(row));
   const envelope=seal({signed:row,publicKey,signature:sign(null,bytes,key).toString('base64')});
   if(envelope.box.length>16000)throw Error('Batch too large');
   write(join(dir,id+'.json'),envelopeV1(envelope));
   s.pending.push(id);s.previous=id;s.head=digest(bytes);
  }
  write(index,s);
  if(s.closed){activeKeys.delete(keyFile);try{unlinkSync(keyFile)}catch{}}
  return s;
 });
}

export function discardJournal(root=outbox,prior){
 const dir=join(root,prior.session),index=join(dir,'state.json');
 return atomic(dir,()=>{
  const s=read(index);
  if(!s.journal||s.closed||s.seq!==prior.seq||s.task!==prior.task)throw Error('Stale session');
  write(index,{...s,cancelled:true,closed:true,pending:[]});
  for(const id of s.pending)if(uuid.test(id))try{unlinkSync(join(dir,id+'.json'))}catch{}
  activeKeys.delete(join(dir,'signing.pk8'));
  try{unlinkSync(join(dir,'signing.pk8'))}catch{}
 });
}
