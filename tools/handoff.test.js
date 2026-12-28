const {test}=require('node:test');
const assert=require('node:assert/strict');
const step={environment:'910C',status:'待验证',attempt:'检查依赖',result:'未验证',next:'复查版本'};
test('private relay rejects wrong tasks and redacts before network',async()=>{
 const {vault}=await import('../mcp/private-session.mjs');
 const task=require('node:crypto').createHash('sha256').update('https://github.com/vogtsw/ascend-atlas/issues/5').digest('hex');
 const ticket=Buffer.from(JSON.stringify({task,scope:'upload',exp:Date.now()/1000+60})).toString('base64')+'.test';
 let calls=0;
 const run=vault('#5',ticket,async(url,opt)=>{
   calls++;assert.equal(url,'https://ascend-atlas-relay.vogtsw-atlas.workers.dev/v1/checkpoints');
   assert.doesNotMatch(opt.body,/检查依赖|910C|issue/);
   return {status:202,json:async()=>({queued:true,id:'test'})};
 });
 assert.throws(()=>vault('#6',ticket));
 for(const field of [{issue:'#6'},{attempt:'api_key=invalid'},{log:'private trace'},{next:'C:\\Users\\temp'}])
   await assert.rejects(run('save_checkpoint',{...step,...field}));
 assert.equal(calls,0);
 await run('save_checkpoint',step);
 await run('save_checkpoint',step);
 assert.equal(calls,1);
});
test('public relay uses exact issue, prior checkpoint and no private tool',async()=>{
 const {tools,search}=await import('../mcp/search.mjs');
 const {parseHandoff}=await import('../mcp/handoff.mjs');
 assert.ok(!tools.some(t=>t.name==='save_checkpoint'));
 const draft=await search('prepare_handoff',{issue:'#5',...step});
 assert.equal(draft.published,false);
 const saved=parseHandoff({...draft,number:88,user:{login:'test'}},[]);
 const get=async k=>{assert.equal(k,'handoffs');return {records:[saved]}};
 assert.equal((await search('get_handoff',{issue:'#5'},get)).items[0].id,'h-88');
 assert.equal((await search('get_handoff',{issue:'https://github.com/example/repo/issues/5'},get)).total,0);
 await assert.rejects(search('prepare_handoff',{issue:'#6',parent:'h-88',...step},get));
 await assert.rejects(search('prepare_handoff',{issue:'#5',...step,raw:'secret'},get));
});
