const {test}=require('node:test');
const assert=require('node:assert/strict');
const rewards=require('../data/rewards.json');
const api=import('../mcp/search.mjs');
test('bounties expose reviewed points, not inferred hardware or an automatic claim',async()=>{
 const {search}=await api;
 const data={...rewards,tasks:rewards.tasks.map(t=>({...t,status:'待认领'}))};
 const get=()=>data;
 const t=(await search('list_bounties',{framework:'verl',minPoints:200},get)).items[0];
 assert.equal(t.points,200);
 assert(t.acceptance);
 assert.equal((await search('recommend_task',{framework:'verl',chip:'910C'},get)).total,0);
 const draft=await search('prepare_claim',{id:t.id},get);
 assert.equal(draft.published,false);
 assert.match(new URL(draft.url).searchParams.get('title'),/^\[Atlas-verl\] 认领/);
 t.status='进行中';
 const busy=()=>({...data,tasks:[t]});
 await assert.rejects(search('prepare_claim',{id:t.id},busy));
 assert.equal((await search('list_bounties',{},busy)).total,0);
});
test('reversals and upgrades do not stack, user IDs survive renames',async()=>{
 const {leaders}=await import('../mcp/rewards.mjs');
 const old={userId:1,login:'before',date:'2026-12-31T16:01:00Z',points:5};
 const data={ledger:[{...old,revoked:{run:'1'}},old,{...old,login:'after',points:30}]};
 const rows=leaders(data,'月榜',Date.parse('2027-01-01T01:00:00Z'));
 assert.deepEqual(rows.map(r=>[r.login,r.points]),[['after',35]]);
});
