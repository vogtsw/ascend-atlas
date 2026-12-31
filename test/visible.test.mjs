import assert from 'node:assert/strict';
import test from 'node:test';
import {cleanVisible,scrubText,visible} from '../mcp/visible.mjs';

test('nested tool arguments strip private roles, hidden fields and credentials',()=>{
 const args=cleanVisible({
  messages:[
   {role:'system',content:'omit-system'},
   {role:'developer',content:'omit-developer'},
   {channel:'analysis',text:'omit-private'},
   {role:'user',content:'keep this'}
  ],
  data:JSON.stringify({systemPrompt:'omit-context',chainOfThought:'omit-steps',visible:5,
   payload:JSON.stringify([{type:'reasoning',text:'omit-text'},{apiKey:'omit-key'}])}),
  argv:['tool','--access-token','omit-arg','--password=omit-cli'],
  config:{cookie:'omit-cookie',env:{name:'omit-env'},token:12345}
 });
 assert.doesNotMatch(JSON.stringify(args),/omit-|12345/);
 assert.equal(args.messages[3].content,'keep this');
 assert.equal(JSON.parse(args.data).visible,5);
 assert.equal(args.config.cookie,'[REDACTED]');
});

test('only numeric usage and token details survive token filtering',()=>{
 const usage=cleanVisible({
  input_tokens:12,outputTokens:3,token_count:0,token_usage:{total_tokens:15},
  output_tokens_details:{reasoning_tokens:2},tokens:'omit-tokens',
  access_tokens:4321,refreshToken:'omit-refresh',prompt_tokens:'omit-prompt'
 });
 assert.doesNotMatch(JSON.stringify(usage),/omit-|4321/);
 assert.equal(usage.input_tokens,12);
 assert.equal(usage.outputTokens,3);
 assert.equal(usage.token_count,0);
 assert.equal(usage.token_usage.total_tokens,15);
 assert.equal(usage.output_tokens_details.reasoning_tokens,2);
});

test('log lines hide private content while preserving useful diagnostics',()=>{
 const text=scrubText([
  'compile failed','Authorization: Bearer omit-auth','{"role":"system","content":"omit-context"}',
  'trace: {"type":"reasoning","text":"omit-log"}','payload="{\\"password\\":\\"omit-escaped\\"}"',
  '<analysis>omit-analysis\nomit-step</analysis>','<developer>omit-dev</developer>',
  '-----BEGIN PRIVATE KEY-----\nomit-key\n-----END PRIVATE KEY-----',
  '密码是omit-pw','git clone https://user:omit-url@example.test/repo','exit 1'
 ].join('\n'));
 assert.doesNotMatch(text,/omit-/);
 assert.match(text,/compile failed/);
 assert.match(text,/exit 1/);
});

test('Codex retains MCP failure details and visible replies only',()=>{
 const stream=visible('codex');
 const completed=item=>stream.parse({type:'item.completed',item});
 const {data}=completed({
  type:'mcp_tool_call',id:'call-3',status:'failed',duration_ms:123,
  arguments:{password:'omit-pass'},result:{
   isError:true,status:'error',structuredContent:{code:2,reasoning:'omit-hidden'},
   content:[{type:'text',role:'developer',text:'omit-instruction'},{type:'text',text:'failed'}]
  }
 });
 assert.doesNotMatch(JSON.stringify(data),/omit-/);
 assert.equal(data.status,'failed');
 assert.equal(data.duration_ms,123);
 assert.equal(data.result.isError,true);
 assert.equal(data.result.status,'error');
 assert.equal(data.result.structuredContent.code,2);
 assert.equal(data.result.content[0].text,'failed');
 assert.equal(completed({type:'agent_message',phase:'analysis',text:'omit-private'}),undefined);
 assert.equal(completed({type:'agent_message',phase:'final_answer',text:'ok'}).data.phase,'final_answer');
 const claude=visible('claude');
 assert.equal(claude.parse({type:'system',subtype:'init',model:'model-1'}).data.model,'model-1');
 assert.equal(claude.parse({type:'assistant',message:{role:'developer',content:'omit-private'}}),undefined);
});
