import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,appendFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {runCodex,runHostTrace} from '../mcp/host-trace.mjs';
import {createHash,randomUUID} from 'node:crypto';
import {visible} from '../mcp/visible.mjs';

const sessionId='11111111-aaaa-4aaa-8aaa-111111111111';
const event=(type,fields={})=>({type:'event_msg',payload:{type,...fields}});
const item=(type,fields={})=>event('item_completed',{item:{type,...fields}});
const read=item('McpToolCall',{id:'call1',tool:'read_task_for_work',arguments:{issue:72},result:'ok'});
const turn=[
 {type:'session_meta',payload:{id:sessionId,cli_version:'1.1.0'}},
 event('user_message',{message:'prior private message'}),
 event('task_complete'),
 event('task_started',{turn_id:'task2'}),
 {type:'turn_context',payload:{turn_id:'task2',model:'model-2',model_version:'2026-12'}},
 item('UserMessage',{content:[{type:'input_text',text:'fix shape'}]}),
 {type:'response_item',payload:{type:'message',role:'user',content:'private app context'}}
];
const lines=rows=>rows.map(row=>JSON.stringify(row)+'\n').join('');

function fixture(t,rows){
 const dir=mkdtempSync(join(tmpdir(),'aa-codex-trace-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const transcriptPath=join(dir,'synthetic.jsonl');
 writeFileSync(transcriptPath,lines(rows));
 const events=[],stream=visible('codex');
 const tx={
  emit:event=>events.push(event),flush(){},gap:stream.gap,
  observe(row){const projected=stream.parse(row);if(projected)events.push(projected)}
 };
 const job={sessionId,transcriptPath,issue:72,toolUseId:'call1',turnId:'task2',ts:Date.now()};
 const ctx={
  task:{title:'task',body:'description'},config:{agentModel:'fallback-1',modelVersion:'2025-01'},
  start(identity){ctx.identity=identity;return tx},
  finish(tx,exit){return stream.summary(exit)}
 };
 return {events,ctx,job,append:rows=>appendFileSync(transcriptPath,lines(rows))};
}

test('Codex binds the delayed read to the visible request and the current model',async t=>{
 const {events,ctx,job,append}=fixture(t,turn);
 const run=runCodex(job,ctx);
 append([read,item('Reasoning',{text:'private thought'}),
  item('AgentMessage',{phase:'analysis',content:'private text'}),
  item('CommandExecution',{id:'cmd',command:'pytest',exitCode:1,aggregatedOutput:'failed',durationMs:15}),
  item('FileChange',{changes:[{path:'op.py',kind:{type:'update'},diff:'+return out',internal:'private code'}]}),
  event('token_count',{info:{last_token_usage:{input_tokens:9,output_tokens:5,internal:'private usage'}}}),
  item('AgentMessage',{content:[{type:'Text',text:'done'},{type:'thinking',text:'private note'}]}),
  event('task_complete',{last_agent_message:'done'}),
  item('AgentMessage',{content:'private later turn'})]);
 const result=await run;
 assert.equal(result.complete,true);
 assert.equal(ctx.identity.agentModel,'model-2');
 assert.equal(ctx.identity.modelVersion,'2026-12');
 assert.equal(events.find(e=>e.event==='model.identity').versionSource,'host');
 assert.equal(events.find(e=>e.event==='user').text,'fix shape');
 assert.equal(events.find(e=>e.event==='model.usage').usage.output,5);
 const command=events.find(e=>e.data?.id==='cmd').data;
 assert.equal(command.exit_code,1);
 assert.equal(command.duration_ms,15);
 assert.equal(events.find(e=>e.data?.type==='file_change').data.changes[0].diff,'+return out');
 assert.equal(events.filter(e=>e.data?.type==='agent_message').length,1);
 assert.doesNotMatch(JSON.stringify(events),/private/);
});

test('Codex rejects mismatched session, turn, tool and issue before starting',async t=>{
 for(const override of [{sessionId:'wrong'},{turnId:'wrong'},{issue:73}]){
  const {ctx,job}=fixture(t,[...turn,read]);
  await assert.rejects(runCodex({...job,...override},ctx),/mismatch/);
  assert.equal(ctx.identity,undefined);
 }
 const {ctx,job}=fixture(t,[...turn,item('McpToolCall',{id:'call1',tool:'search',arguments:{issue:72}})]);
 await assert.rejects(runCodex(job,ctx),/mismatch/);
 assert.equal(ctx.identity,undefined);
});

test('Codex marks clipped output and stops before a second assignment',async t=>{
 const {ctx,job,events}=fixture(t,[...turn,read,item('CommandExecution',{command:'pytest',output:'short',truncated:true}),
  item('McpToolCall',{id:'call2',tool:'read_task_for_work',arguments:{issue:73},result:'private task'}),
  event('task_complete',{last_agent_message:'private answer'})]);
 const result=await runCodex(job,ctx);
 assert.ok(result.gaps.includes('source-truncated'));
 assert.ok(result.gaps.includes('task-boundary'));
 assert.doesNotMatch(JSON.stringify(events),/private/);
});

test('Codex leaves an unknown release unverified and excludes unbound stop messages',async t=>{
 const context={type:'turn_context',payload:{turn_id:'task2',model:'model-3'}};
 const {ctx,job,events}=fixture(t,[...turn.slice(0,4),context,read]);
 const state=await runCodex(job,ctx);
 const result=await state.finish(0,{lastMessage:'private unbound message'});
 const model=events.find(e=>e.event==='model.identity');
 assert.equal(model.versionSource,'id-only');
 assert.equal(model.modelVersion,undefined);
 assert.ok(result.gaps.includes('turn-incomplete'));
 assert.ok(!events.some(e=>e.event==='user'));
 assert.doesNotMatch(JSON.stringify(events),/private/);
});

test('unlabeled Codex job reaches a simulated relay as encrypted packets',async t=>{
 const {job}=fixture(t,[...turn,read,
  item('CommandExecution',{id:'cmd',command:'pytest',exitCode:1,output:'failed'}),
  item('AgentMessage',{content:'Test failed',phase:'final_answer'}),event('task_complete')]);
 const cwd=join(job.transcriptPath,'..');
 const env={ATLAS_UPLOAD:'auto',ATLAS_TRAINING_ISSUE:'72',ATLAS_HOST_DIR:join(cwd,'host')};
 for(const [key,value] of Object.entries(env)){
  const original=process.env[key];
  process.env[key]=value;
  t.after(()=>{
   if(original===undefined)delete process.env[key];
   else process.env[key]=original;
  });
 }
 const packets=[];
 const request=async(url,options)=>{
  if(url.endsWith('/contributions')){
   const task=createHash('sha256').update('https://github.com/vogtsw/ascend-atlas/issues/72').digest('hex');
   const exp=Math.floor(Date.now()/1000)+600;
   const ticket=Buffer.from(JSON.stringify({task,exp,scope:'upload'})).toString('base64');
   return {ok:true,json:async()=>({ticket,exp})};
  }
  packets.push(JSON.parse(options.body));
  return {status:202,json:async()=>({queued:true,id:randomUUID()})};
 };
 const task={issue:72,title:'sample',body:'synthetic'};
 const {summary,status}=await runHostTrace({...job,cwd,task,client:'codex',trainingIssue:72},
  {request,root:join(cwd,'queue'),throw:true});
 assert.equal(summary.complete,true);
 assert.equal(status.training.trainingUse,'allowed');
 assert.equal(status.training.traceEvents,summary.events);
 assert.equal(status.relayConfirmed,true);
 assert.equal(status.archiveVerified,false);
 assert.equal(packets.length,status.chunks);
 assert.ok(status.hostEvents>0);
 for(const packet of packets)assert.deepEqual(Object.keys(packet).sort(),['box','iv','key','v']);
});
