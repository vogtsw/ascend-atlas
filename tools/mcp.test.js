const {test}=require('node:test');
const assert=require('node:assert/strict');
const service=import('../mcp/search.mjs');

test('model results respect version, scene and the individual recipe hardware',async()=>{
  const {search}=await service;
  const projects=[{id:'engine',name:'Engine',group:'推理服务',chips:['950PR','A3']}];
  const base={project:'engine',name:'DeepSeek-V4-Flash',chips:['950PR']};
  const models=[base,{...base,name:'DeepSeek-V4.1-Flash'},{...base,chips:['A3']},{...base,scene:'训练'}];
  const result=await search('search_models',{query:'DeepSeek-V4.0-Flash',chip:'950',scene:'推理'},
    ()=>({models,projects,receipts:[]}));
  assert.equal(result.total,1);
  assert.equal(result.items[0].name,base.name);
  assert.deepEqual(result.items[0].chips,['950PR']);
});

test('a PR only follows the explicitly linked issue, even with matching issue numbers',async()=>{
  const {search}=await service;
  const issue=project=>({project,updated:'2026-12-25',url:'https://github.com/'+project+'/issues/11'});
  const a=issue('org/first'),b=issue('org/second');
  const pr={url:'https://github.com/org/first/pull/82',issues:[a]};
  const get=name=>({records:name==='issues'?[a,b]:[pr]});
  const result=await search('trace_issues',{query:'#11'},get);
  assert.equal(result.items.find(i=>i.url===a.url).prs[0].url,pr.url);
  assert.deepEqual(result.items.find(i=>i.url===b.url).prs,[]);
  await assert.rejects(search('trace_issues',{limit:1000},get),/Invalid field/);
});
