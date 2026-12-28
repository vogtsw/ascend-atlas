const {test}=require('node:test');
const assert=require('node:assert/strict');
const {compact}=require('./community_snapshot.js');
const {task}=require('../assets/community.js');
const search=async(name,args)=>(await import('../mcp/search.mjs')).search(name,args,k=>require('../data/'+k+'.json'));

test('adaptation preview survives snapshot and task parsing, without publishing',async()=>{
 const request={targetType:'算子',framework:'vLLM-Ascend',target:'rms_norm',goal:'BF16',acceptance:'对照输出',chip:'A3',source:'https://github.com/org/repo/issues/7'};
 const draft=await search('prepare_adaptation',request);
 const parsed=task(compact({...draft,number:30,user:{login:'someone'},state:'open'}));
 assert.equal(draft.published,false);
 assert.equal(parsed.area,'算子');
 assert.equal(parsed.link,request.source);
 assert.equal(parsed.task.kind,'适配需求');
 assert.match(parsed.task.accept,/对照输出/);
 await assert.rejects(search('prepare_adaptation',{...request,goal:'password=bad'}));
 await assert.rejects(search('prepare_adaptation',{...request,source:'https://github.com.invalid/a/b'}));
});
test('operator results preserve source revisions and do not call transport a kernel',async()=>{
 const rows=await search('search_operators',{query:'Mooncake'});
 assert.ok(rows.total);
 for(const r of rows.items)for(const s of r.sources){
   assert.equal(s.kind,'通信组件');
   assert.match(s.url,/\/blob\/[0-9a-f]{40}\//);
 }
 assert.ok((await search('search_operators',{query:'rms_norm',kind:'昇腾代码'})).total);
});
test('one matched comparison may reverse order by metric; different workloads never rank together',async()=>{
 const list=metric=>search('list_inference_baselines',{model:'DeepSeek-V4.0-Pro',metric});
 const latency=(await list('ttftMs')).items.find(g=>g.parallel.includes('MTP3'));
 const throughput=(await list('outputTokensPerSec')).items.find(g=>g.parallel.includes('MTP3'));
 assert.notEqual(latency.runs[0].label,throughput.runs[0].label);
 assert.equal(latency.runs[0].rank,1);
 const ds=await search('list_inference_baselines',{model:'DeepSeek-V4.1-Flash',chip:'A3'});
 assert.ok(ds.total>=2);
 assert.ok(ds.items.every(g=>g.runs[0].rank===null));
});

test('model leads are opt-in and preserve the model card in a community draft',async()=>{
 const q={query:'DreamDojo',category:'世界模型',includeLeads:true};
 const m=(await search('search_models',q)).items.find(r=>r.lead);
 assert.equal(m.scene,null);
 for(const opts of [{includeLeads:false},{scene:'训练'},{experienceOnly:true},{category:'向量与重排'}])
   assert.ok(!(await search('search_models',{...q,...opts})).items.some(r=>r.lead));
 const request={targetType:'模型',framework:'Diffusers',target:m.name,goal:'BF16',acceptance:'对照输出',chip:'A3',source:m.url};
 const draft=await search('prepare_adaptation',request);
 const parsed=task(compact({...draft,number:33,user:{login:'someone'},state:'open'}));
 assert.equal(parsed.link,m.url);
 assert.equal(parsed.source,'社区发布');
 await assert.rejects(search('prepare_adaptation',{...request,source:m.url.replace('.co/','.co.invalid/')}));
});
test('environment-specific issues precede references; patches keep both links',async()=>{
 const op=(await search('search_operators',{})).items[0];
 assert.equal(op.status,'适配受阻');
 assert.ok(op.issue && op.note);
 const patched=(await search('search_operators',{query:'TRELLIS',kind:'已有补丁'})).items[0];
 assert.match(patched.issue,/issues\/17816/);
 assert.match(patched.implementation,/pull\/17942/);
 const data=require('../data/operators.json');
 assert.deepEqual(data.cases,require('../data/operator-cases.json'));
 for(const c of data.cases)assert.ok(c.status==='适配受阻'||c.implementation);
});
