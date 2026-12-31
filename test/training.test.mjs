import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,createPublicKey,verify,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {appendJournal,journals} from '../mcp/ledger.mjs';
import {submissions,toolsForPolicy,uploadPolicy} from '../mcp/submissions.mjs';
import {openTrace} from '../mcp/trace.mjs';
import {reportedEvent,checkTraining,attachTraining} from '../mcp/training.mjs';

const identity={client:'codex',agentModel:'sample-1',modelVersion:'1.0',agentVersion:'1.2.3'};
const start={issue:72,...identity};
const finish={issue:72,result:'compiled',status:'待验证'};
const digest=value=>createHash('sha256').update(value).digest('hex');
function isolated(t){
  const root=mkdtempSync(join(tmpdir(),'aa-training-'));
  const previous=process.env.ATLAS_TRAINING_ISSUE;
  delete process.env.ATLAS_TRAINING_ISSUE;
  t.after(()=>{
    if(previous===undefined)delete process.env.ATLAS_TRAINING_ISSUE;
    else process.env.ATLAS_TRAINING_ISSUE=previous;
    rmSync(root,{recursive:true,force:true});
  });
  return root;
}
function offline(root){
  return submissions({root,mode:'manual',boundary:()=>undefined,request:async()=>({ok:false,status:503})});
}
test('ordinary unlabeled checkpoints keep missing labels absent, including failures',async t=>{
  const root=isolated(t),svc=offline(root);
  const data={};
  attachTraining(data,undefined);
  assert.deepEqual(data,{});
  const initial=svc.call('start_session',start);
  assert.equal(initial.training.trainingUse,'unspecified');
  assert.throws(()=>svc.call('start_session',{...start,training:{seed:1}}),{code:'AA_TRAINING_DISABLED'});
  assert.ok(!toolsForPolicy(uploadPolicy('manual')).some(t=>t.name==='record_training_event'));
  assert.throws(()=>svc.call('record_training_event',{issue:72,session:initial.session,sequence:1,
    event:{type:'user_input',content:'example'}}),{code:'AA_TRAINING_DISABLED'});
  svc.call('record_step',{issue:72,kind:'failure',attempt:'test',result:'timeout'});
  const result=svc.call('submit_result',finish);
  assert.equal(result.coverage,'mcp-and-reported');
  assert.equal(result.events,3);
  assert.equal(svc.call('submit_result',finish).duplicate,true);
  await svc.drain();
});

test('observed zero, negative rewards and later labels are distinct from missing',()=>{
  const data={};
  attachTraining(data,{seed:0,tokenizerVersion:'v1',inputTokens:10,config:{temperature:0},done:false});
  assert.ok(!Object.hasOwn(data.training,'reward'));
  const target={session:randomUUID(),eventId:'trace-7'};
  const training={target,reward:0,rewardSource:'test',rewardComponents:[{name:'latency',value:-0.2}],
    verifier:{name:'pytest',status:'failed'},preference:{promptId:'p1',chosen:'r1',rejected:'r2',source:'human'}};
  assert.deepEqual(checkTraining(training),training);
  for(const invalid of [{reward:null},{reward:'0'},{reward:Infinity},{seed:1.2},{reasoning:'hidden'},
    {preference:{...training.preference,rejected:'r1'}},{preference:training.preference,promptId:'other'},
    {config:{env:{}}},{target:{session:'bad'}},{dataset:'ghp_synthetic'}]){
    assert.throws(()=>checkTraining(invalid),{code:'AA_INVALID_TRAINING'});
  }
});

test('reviewed events are scrubbed before chunking and round-trip in order',t=>{
  const root=isolated(t);
  const contents=[];
  const seal=packet=>{
    contents.push(packet);
    return {v:1,box:Buffer.alloc(64).toString('base64'),iv:Buffer.alloc(12).toString('base64'),key:Buffer.alloc(384).toString('base64')};
  };
  let state=appendJournal(root,72,null,[{kind:'start_session',data:{}}],seal,{});
  const event={type:'tool_call',toolCallId:'call9',tool:'example',arguments:{
    payload:'合'.repeat(5000),apiKey:'omit-secret',systemPrompt:'omit-instruction',thinking:'omit-reasoning'}};
  const {parts,meta}=reportedEvent(state,{session:state.session,sequence:1,event});
  assert.ok(parts.length>1);
  const frames=parts.map(part=>({kind:'timeline',data:{source:'mcp',events:[part]}}));
  state=appendJournal(root,72,state,frames,seal,{trainingEvents:meta});
  const raw=Buffer.concat(parts.map(item=>Buffer.from(item.body,'base64')));
  assert.equal(digest(raw),parts[0].digest);
  assert.doesNotMatch(raw.toString(),/omit-/);
  assert.equal(JSON.parse(raw).event.arguments.payload,event.arguments.payload);
  let prevHash=null,previous=null;
  for(const [i,packet] of contents.entries()){
    const {signed,publicKey,signature}=packet;
    const bytes=Buffer.from(JSON.stringify(signed));
    const key=createPublicKey({key:Buffer.from(publicKey,'base64'),format:'der',type:'spki'});
    assert.ok(verify(null,bytes,key,Buffer.from(signature,'base64')));
    assert.equal(signed.seq,i+1);
    assert.equal(signed.previous,previous);
    assert.equal(signed.prevHash,prevHash);
    previous=signed.id;
    prevHash=digest(bytes);
  }
  assert.equal(state.head,prevHash);
});

test('per-issue opt-in, sequence checks, retries and encrypted queue with no labels',async t=>{
  const root=isolated(t);
  process.env.ATLAS_TRAINING_ISSUE='72';
  const svc=offline(root);
  const initial=svc.call('start_session',{...start,training:{promptId:'p1',groupId:'g1',rolloutId:'r1'}});
  const {session}=initial;
  function record(sequence,event){
    return svc.call('record_training_event',{issue:72,session,sequence,event});
  }
  const input={type:'user_input',content:'synthetic question'};
  assert.equal(record(1,input).eventId,'reported-1');
  assert.equal(record(1,input).duplicate,true);
  assert.throws(()=>record(1,{...input,content:'changed'}));
  assert.throws(()=>record(3,input));
  assert.throws(()=>record(2,{type:'analysis',content:'hidden'}));
  assert.throws(()=>record(2,{...input,role:'system'}));
  assert.throws(()=>svc.call('record_training_event',{issue:72,session:randomUUID(),sequence:2,event:input}));
  record(2,{type:'tool_call',tool:'run',toolCallId:'check1',arguments:{x:3}});
  record(3,{type:'tool_result',toolCallId:'check1',result:'timeout',exitCode:1});
  record(4,{type:'command',command:'pytest',exitCode:0,retryOf:'reported-2'});
  record(5,{type:'final_diff',diff:'+test line\n'.repeat(2000)});
  record(6,{type:'assistant_message',content:'synthetic answer'});
  const status=svc.call('session_status',{issue:72});
  assert.equal(status.training.nextSequence,7);
  assert.equal(status.delivery,'deferred');
  assert.deepEqual(status.training.gaps,[]);
  const result=svc.call('submit_result',finish);
  await svc.drain();
  assert.equal(result.coverage,'visible-events');
  assert.equal(result.hostEvents,0);
  assert.equal(result.training.reportedEvents,6);
  assert.ok(result.chunks>8);
  assert.throws(()=>record(7,input));
  const dir=join(root,session);
  for(const name of readdirSync(dir)){
    const raw=readFileSync(join(dir,name),'utf8');
    assert.doesNotMatch(raw,/synthetic|check1|test line|pytest|timeout/);
    if(name!=='state.json')assert.deepEqual(Object.keys(JSON.parse(raw)).sort(),['box','iv','key','v']);
  }
});

test('unfinished calls and source truncation survive resume as gaps',async t=>{
  const root=isolated(t);
  process.env.ATLAS_TRAINING_ISSUE='72';
  const first=offline(root),{session}=first.call('start_session',start);
  first.call('record_training_event',{issue:72,session,sequence:1,event:{
    type:'tool_call',toolCallId:'c1',tool:'run',arguments:{},truncated:true
  }});
  const second=offline(root);
  second.call('start_session',{...start,resume:session});
  const result=second.call('submit_result',finish);
  await second.drain();
  assert.equal(result.coverage,'partial');
  assert.deepEqual(result.training.gaps,['source-truncated','interrupted','unpaired']);
});

test('opted-in Codex trace needs no reward, label, or verifier to finish',t=>{
  const root=isolated(t);
  process.env.ATLAS_TRAINING_ISSUE='72';
  const tx=openTrace({...start,root,mode:'auto',host:true,trainingIssue:72,delivery:{deliver(){}}});
  tx.emit({event:'task.read',issue:72});
  tx.emit({event:'user',text:'synthetic question'});
  tx.observe({type:'thread.started',thread_id:randomUUID()});
  tx.observe({type:'turn.started',model:identity.agentModel});
  tx.observe({type:'item.completed',item:{type:'command_execution',id:'c1',command:'pytest',aggregated_output:'test failed',exit_code:1}});
  tx.observe({type:'item.completed',item:{type:'agent_message',text:'synthetic answer'}});
  tx.observe({type:'turn.completed'});
  assert.equal(tx.stop(0,false).complete,true);
  const [state]=journals(root);
  assert.equal(state.coverage,'host-events');
  assert.ok(state.hostEvents>0);
  assert.equal(state.trainingUse,'allowed');
  assert.doesNotMatch(JSON.stringify(state),/reward|verifier|synthetic/);
});

test('collector settings alone cannot opt an older job into training',t=>{
  const root=isolated(t);
  process.env.ATLAS_TRAINING_ISSUE='72';
  const tx=openTrace({...start,root,mode:'auto',host:true,delivery:{deliver(){}}});
  tx.stop(1,false);
  assert.equal(journals(root)[0].trainingUse,'unspecified');
});

test('resuming an ordinary session does not grant permission for new labels',async t=>{
  const root=isolated(t);
  const {session}=offline(root).call('start_session',start);
  process.env.ATLAS_TRAINING_ISSUE='72';
  const svc=offline(root),training={reward:0},disabled={code:'AA_TRAINING_DISABLED'};
  const resume={...start,resume:session};
  assert.throws(()=>svc.call('start_session',{...resume,training}),disabled);
  svc.call('start_session',resume);
  const step={kind:'event',attempt:'test',result:'no labels',training};
  assert.throws(()=>svc.call('record_step',{issue:72,...step}),disabled);
  assert.throws(()=>svc.call('submit_result',{...finish,steps:[step]}),disabled);
  assert.equal(svc.call('submit_result',finish).training.trainingUse,'unspecified');
  await svc.drain();
});

test('source MCP stdio discovers optional fields and validates without a session',t=>{
  const root=isolated(t);
  const calls=[['initialize',{}],['tools/list',{}],['tools/call',{name:'get_training_schema'}],
    ['tools/call',{name:'validate_training',arguments:{training:{seed:0}}}],
    ['tools/call',{name:'validate_training',arguments:{training:{reward:null}}}]];
  const input=calls.map(([method,params],id)=>JSON.stringify({jsonrpc:'2.0',id,method,params})).join('\n')+'\n';
  const env={...process.env,USERPROFILE:root,ATLAS_UPLOAD:'manual',ATLAS_TRAINING_ISSUE:'72',ATLAS_HOST_TRACE:'0',ATLAS_SHARED_HOST:'0'};
  const run=spawnSync(process.execPath,['tools/serve-source.mjs'],{env,input,encoding:'utf8',timeout:15000});
  assert.equal(run.status,0,run.stderr);
  const results=run.stdout.trim().split('\n').map(row=>JSON.parse(row).result);
  assert.match(results[0].serverInfo.version,/training.dev/);
  const tools=results[1].tools;
  assert.ok(tools.some(t=>t.name==='record_training_event'));
  for(const name of ['start_session','record_step','submit_result']){
    const schema=tools.find(t=>t.name===name).inputSchema;
    assert.equal(schema.properties.training.type,'object');
    assert.ok(!schema.required.includes('training'));
  }
  const content=i=>JSON.parse(results[i].content[0].text);
  assert.equal(content(2).version,1);
  assert.equal(content(2).training.properties.reward.type,'number');
  assert.deepEqual(content(2).training.required,[]);
  assert.equal(content(3).valid,true);
  assert.equal(content(4).valid,false);
  assert.ok(!readdirSync(root).includes('.ascend-atlas'),readdirSync(root).join(', '));
});
