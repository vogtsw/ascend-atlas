const {test}=require('node:test');
const assert=require('node:assert/strict');
const get=k=>require('../data/'+k+'.json');
const call=async (key,args)=>(await import('../mcp/search.mjs')).search(key,args,get);
test('an OOM lead must not masquerade as a confirmed solution',async()=>{
 const d=await call('diagnose_error',{query:'RuntimeError: NPU out of memory'});
 assert.match(d.check,/训练/);
 assert(d.leads.some(r=>r.issue.includes('/issues/12692')));
 assert(!d.items.some(r=>r.issue?.includes('/issues/12692')));
 assert(d.leads.every(r=>r.symptoms.includes('显存不足')));
});
test('resource estimates distinguish replicas, full sharding and mixed precision AdamW',async()=>{
 const args={parametersB:8,mode:'adamw',memoryGiB:64,cards:2};
 const a=await call('estimate_resources',args);
 assert.equal(a.perDeviceGiB,119.21);
 assert.equal(a.insufficient,true);
 const b=await call('estimate_resources',{...args,sharding:'full'});
 assert.equal(b.insufficient,false);
 assert.equal(b.minDevicesIfFullySharded,2);
 await assert.rejects(call('estimate_resources',{...args,cards:0}));
});
test('equipment conflicts do not disappear when discussing alternatives',async()=>{
 const r=await call('recommend_solution',{framework:'verl',task:'GRPO',chip:'910C',cards:8});
 assert(!r.items.some(x=>x.id==='model-verl-ext-006'));
 assert(r.alternatives.some(x=>x.id==='model-verl-ext-006'&&x.compatibility.requiredDevices===64));
 const plan=await call('get_reproduction',{id:'model-verl-ext-006'});
 assert.match(plan.plan.commands[0],/veomni/);
 assert.equal(plan.plan.draft.source,'');
 const through=await call('recommend_solution',{objective:'maximize_throughput',scene:'推理'});
 assert(through.items[0].throughputEvidence.length>0);
 assert(!through.items.some(r=>r.caution));
});
