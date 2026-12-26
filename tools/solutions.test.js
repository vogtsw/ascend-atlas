const {test}=require('node:test');
const assert=require('node:assert/strict');
const get=k=>require('../data/'+k+'.json');
const api=import('../mcp/search.mjs');
test('single public measurements remain citable without manufacturing gains or local results',async()=>{
 const {search}=await api;
 const q=await search('compare_benchmarks',{id:'qwen35-grpo'},get);
 assert.equal(q.total,0);
 assert.equal(q.references[0].referenceValues[0].value,131.72);
 assert.equal((await search('compare_benchmarks',{id:'qwen35-grpo',chip:'A3'},get)).references.length,0);
 const rows=await search('search_solutions',{publicOnly:true,query:'GRPO',chip:'910B3'},get);
 assert(rows.items.some(r=>r.id==='qwen3-lora-grpo'));
 assert.equal((await search('search_solutions',{id:'dsv4-breakable',publicOnly:true},get)).total,0);
 const input={id:'qwen35-grpo',source:'https://github.com/verl-project/verl-ascend-recipe/pull/146',
   metric:'单卡吞吐',unit:'tokens/s',value:'131.72',chip:'910B3',setup:'4 卡 100 步'};
 const draft=await search('prepare_reference',input,get);
 assert.equal(draft.published,false);
 assert.match(draft.body,/来源类型：公开基线/);
 assert.doesNotMatch(draft.body,/复现成功|本轮值/);
 assert.equal(new URL(draft.url).searchParams.get('body'),draft.body);
 await assert.rejects(search('prepare_reference',{...input,value:'NaN'},get));
 await assert.rejects(search('prepare_reference',{...input,source:'https://github.com.example.org/a/b'},get));
});
test('an unsuccessful experiment keeps its parent and generates only a public preview',async()=>{
 const {search}=await api;
 const input={id:'glm53-mhc',chip:'910B2C',source:'https://github.com/example/bench/pull/15',change:'融合',setup:'固定精度',outcome:'出现回退',result:'loss 异常'};
 const preview=await search('prepare_experiment',input,get);
 assert.equal(preview.published,false);
 assert.match(preview.body,/基线：glm53-mhc/);
 assert.match(preview.body,/实验结果：出现回退/);
 assert.equal(new URL(preview.url).searchParams.get('body'),preview.body);
 const solo=await search('prepare_experiment',{...input,metric:'TTFT(ms)',after:'17.3',outcome:'仅本轮实测',sameConditions:true},get);
 assert.match(solo.body,/对照条件：无本地基线/);
 await assert.rejects(search('prepare_experiment',{...input,result:'API_KEY=private'},get));
});
test('recipe tools flag resource conflicts, preserve missing version data and exclude stale gains',async()=>{
 const {search}=await api;
 const check=async args=>(await search('check_compatibility',{id:'qwen35-grpo',...args},get)).items[0].compatibility;
 assert.deepEqual((await check({chip:'910C',cards:2})).conflicts,['chip','cards']);
 assert.deepEqual((await check({chip:'910B3',cards:4,cann:'9.0'})).unknown,['cann']);
 assert(!(await search('recommend_solution',{chip:'A3',query:'显存'},get)).items.some(r=>r.id==='dsv4-breakable'));
 assert.equal((await search('diagnose_error',{query:'Error: indexer_kv_dtype invalid'},get)).items[0].id,'dsv4-indexer');
 assert.equal((await search('get_recipe',{id:'qwen35-grpo'},get)).items[0].recipe.cards,4);
});

test('solution search keeps version, exact PR and chip constraints', async()=>{
 const {search}=await api;
 const query=args=>search('search_solutions',args,get);
 const a=await query({query:'DeepSeek V4 显存',chip:'A3'});
 assert(a.items.some(r=>r.id==='dsv4-breakable'));
 assert(!(await query({query:'DS 4.1'})).items.some(r=>r.id==='dsv4-breakable'));
 assert(!(await query({query:'#2764'})).items.some(r=>r.id==='dsv4-breakable'));
 assert((await query({query:'#27646'})).items.some(r=>r.id==='dsv4-breakable'));
 assert((await query({chip:'950'})).items.some(r=>r.id==='mistral-wide'));
});
test('historical gains remain traceable but are excluded from comparisons',async()=>{
 const {search}=await api;
 const comparison=await search('compare_optimizations',{limit:20},get);
 assert(!comparison.items.some(r=>r.id==='dsv4-breakable'));
 assert.equal(comparison.items.find(r=>r.id==='glm53-mhc').metrics[0].changePercent,-4.2);
 const trace=await search('trace_solution',{id:'dsv4-breakable'},get);
 assert(trace.items[0].prs.some(p=>p.url.endsWith('/28572')));
 assert(trace.items[0].caution);
 assert(trace.items[0].issueStates.some(i=>i.url.endsWith('/27638')));
});
test('curated sources remain linked to their actual model records',()=>{
 const ids=new Set();
 for(const s of get('solutions').records){
  assert(!ids.has(s.id));ids.add(s.id);
  if(s.config)assert(get('atlas').models.some(m=>m.id===s.config&&m.name===s.model&&m.url===s.source));
  for(const url of [s.source,...s.issues,...s.prs.map(p=>p.url)])assert.equal(new URL(url).protocol,'https:');
 }
});

test('documentation fixes are scoped to matching symptoms and never recommended as recipes',async()=>{
 const {search}=await api;
 const args={query:'indexer_kv_dtype',chip:'A3',scene:'推理'};
 const hit=await search('diagnose_error',args,get);
 assert.equal(hit.items[0].evidence,'文档修订');
 assert.equal((await search('diagnose_error',{...args,scene:'训练'},get)).total,0);
 assert.equal((await search('diagnose_error',{...args,chip:'950DT'},get)).total,0);
 assert.equal((await search('recommend_solution',{model:'DeepSeek-V4-Flash',chip:'A3',scene:'推理'},get)).items.some(r=>r.id==='dsv4-indexer'),false);
 const training=await search('search_solutions',{scene:'训练',publicOnly:true},get);
 assert(training.items.some(r=>r.id==='qwen35-grpo'));
 assert(training.items.every(r=>r.scene==='训练'));
});
