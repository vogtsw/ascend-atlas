const {test}=require('node:test');
const assert=require('node:assert/strict');
const {compact}=require('./community_snapshot.js');
const community=require('../assets/community.js');

test('community fallback retains display fields but omits raw commands and unrelated issues',()=>{
 const post={number:814,user:{login:'sample'},comments:4,
   ...community.submission({type:'run',config:'new',name:'Model',project:'sglang',route:'test',count:8,chip:'A3',
     version:'CANN',command:'omitted',result:'100 tokens/s',notes:'omitted',repository:'https://github.com/example/bench'})};
 assert.deepEqual(community.report(compact(post)),community.report(post));
 assert(!JSON.stringify(compact(post)).includes('omitted'));
 assert.equal(compact({...post,title:'plain'}),undefined);
 assert.equal(compact({...post,pull_request:{}}),undefined);
});
test('login and posting use only the configured repository and do not return tokens',async t=>{
 const worker=(await import('../worker/index.mjs')).default;
 const env={CLIENT_ID:'test',CLIENT_SECRET:'fixture-secret'};
 const origin='https://vogtsw.github.io';
 const payload={code:'sample-code',verifier:'A'.repeat(43),title:'[社区任务:other] Test',body:'- 框架：example',labels:['admin']};
 const send=(input,site=origin)=>{const body=JSON.stringify(input);return worker.fetch(new Request('https://example.com/publish',{
  method:'POST',body,headers:{Origin:site,'Content-Length':Buffer.byteLength(body),'Content-Type':'application/json'}}),env)};
 const requests=[];
 t.mock.method(global,'fetch',async(url,init)=>{
   requests.push(url);
   if(url==='https://github.com/login/oauth/access_token'){
     assert.equal(JSON.parse(init.body).code_verifier,payload.verifier);
     return Response.json(requests.length===1?{access_token:'test-token'}:{error:'bad_verification_code'});
   }
   assert.equal(init.headers.Authorization,'Bearer test-token');
   assert.deepEqual(JSON.parse(init.body),{title:payload.title,body:payload.body});
   return Response.json({number:7,user:{login:'tester'}},{status:201});
 });
 assert.equal((await send(payload,'https://other.example')).status,403);
 assert.equal((await send({...payload,title:'incorrect'})).status,400);
 assert.equal((await send({...payload,verifier:''})).status,400);
 const response=await send(payload);
 assert.equal(response.status,201);
 assert.deepEqual(await response.json(),{number:7,login:'tester'});
 assert.deepEqual(requests,['https://github.com/login/oauth/access_token','https://api.github.com/repos/vogtsw/ascend-atlas/issues']);
 assert.equal((await send(payload)).status,401);
 assert.equal(requests.length,3);
});
