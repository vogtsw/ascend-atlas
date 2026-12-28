const {test}=require('node:test');
const assert=require('node:assert/strict');
const search=async(name,args)=>(await import('../mcp/search.mjs')).search(name,args,k=>require('../data/'+k+'.json'));
const id='model-vl-m31-27944';
test('historical KV measurements are searchable, not an active deployment recommendation',async()=>{
 const env={chip:'950DT',nodes:2,topology:'PD',backend:'Mooncake',measuredOnly:true,level:'Transfer'};
 const {items}=await search('search_solutions',env);
 const row=items.find(r=>r.id===id);
 assert.equal(row.observations.length,1);
 assert.equal(row.observations[0].deltaPercent,-37.5);
 assert.equal(row.applicability.matchedRerun,false);
 assert.ok(row.caution);
 assert.equal((await search('recommend_solution',{...env,id})).total,0);
 assert.equal((await search('search_solutions',{...env,id,nodes:1})).total,0);
 const check=(await search('check_compatibility',{id,chip:'950DT',cards:12,nodes:1,network:'RoCE'})).items[0].compatibility;
 assert(check.unknown.includes('network')&&check.conflicts.includes('nodes'));
 const full=(await search('get_recipe',{id})).items[0];
 const delta=metric=>full.observations.find(m=>m.metric===metric).samples.find(s=>s.concurrency===4&&s.inputTokens===4096).deltaPercent;
 assert.equal(delta('TTFT'),-10.43);
 assert.equal(delta('Output throughput'),-3.45);
});
test('filtering measurements never merges a quality result into throughput',async()=>{
 const q=await search('compare_benchmarks',{id:'qwen3-lora-grpo',level:'Quality'});
 assert.deepEqual(q.references[0].referenceValues.map(m=>m.level),['Quality']);
});
test('feedback is a local, redacted preview with optional once-per-thread attribution',async()=>{
 const params={mode:'reply',language:'en',target:'https://github.com/org/demo/issues/12',summary:'A follow-up question.',atlasIssue:5};
 const draft=await search('prepare_feedback',params);
 assert.equal(draft.published,false);
 assert.match(draft.body,/Prepared with .*Ascend Atlas/);
 assert.match(draft.body,/issues\/5/);
 for(const change of [{alreadyAttributed:true},{attribution:'off'},{target:'https://github.com/vogtsw/ascend-atlas/issues/6'}]){
   assert.doesNotMatch((await search('prepare_feedback',{...params,...change})).body,/Ascend Atlas/);
 }
 await assert.rejects(search('prepare_feedback',{...params,summary:'api_key=test'}));
 await assert.rejects(search('prepare_feedback',{...params,level:'Transfer',metric:'TTFT'}));
 await assert.rejects(search('prepare_feedback',{...params,target:'https://github.com.evil.invalid/a/b/issues/1'}));
 const target='https://gitcode.com/org/demo';
 assert.ok((await search('prepare_feedback',{target,mode:'issue'})).missing.includes('steps'));
 const pr=await search('prepare_feedback',{mode:'pr',target,title:'fix',summary:'修改',verification:'仅 CPU'});
 assert.match(pr.body,/仅 CPU/);
 assert.match(pr.body,/借助/);
});
