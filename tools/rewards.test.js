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

test('device families do not turn 8-card evidence into a dual-card recommendation',async()=>{
 const {search}=await api;
 const data={...rewards,tasks:rewards.tasks.map(t=>({...t,status:'待认领'}))};
 const get=()=>data;
 const rows=(await search('list_bounties',{chip:'910B'},get)).items;
 const t=rows.find(t=>t.id==='trinity-rft');
 assert.equal(t.resource.match,'family');
 assert.equal(t.referenceCards,8);
 assert.equal(t.requiredCards,null);
 const shortlist=await search('recommend_task',{chip:'910B3',cards:2},get);
 assert.ok(shortlist.excluded.some(t=>t.id==='trinity-rft'));
 assert.ok(shortlist.needsReview.some(t=>t.id==='vllm'&&t.needs.length));
 assert.ok(!shortlist.items.some(t=>['vllm','trinity-rft'].includes(t.id)));
 assert.equal((await search('list_bounties',{chip:'910B4',id:'trinity-rft'},get)).total,0);
});
test('a public name is a draft only and does not change rank or identity',async()=>{
 const {search}=await api;
 const draft=await search('prepare_profile',{displayName:'云上实验室'});
 assert.equal(draft.published,false);
 assert.equal(new URL(draft.url).searchParams.get('body'),'榜单昵称：云上实验室');
 await assert.rejects(search('prepare_profile',{displayName:'abc\nuserId:1'}));
 await assert.rejects(search('prepare_profile',{displayName:'abc',login:'other'}));
 const ledger=[100,50,50,10].map((points,i)=>({userId:i+1,login:'login'+i,date:'2026-12-12T12:00:00Z',points}));
 const get=()=>({tasks:[],ledger,profiles:{2:'云上实验室',3:'云上实验室'}});
 const result=await search('get_contributor',{query:'云上'},get);
 assert.deepEqual(result.items.map(u=>[u.rank,u.userId]),[[2,2],[2,3]]);
 assert.equal((await search('get_contributor',{login:'login3'},get)).items[0].rank,4);
});
test('community reviews use source URLs and distinguish merge from validation',async()=>{
 const {search}=await api;
 const url='https://gitcode.com/Ascend/MindSpeed-LLM/issues/2041';
 const get=k=>k==='community'?{items:[5,52].map(number=>({number,user:{login:'test'},title:'question',body:'- 链接：'+url}))}:require('../data/scouting.json');
 const rows=await search('search_community',{query:'#5'},get);
 assert.equal(rows.total,1);
 assert.equal(rows.items[0].checkpoint.changeStage,'merged');
 assert.equal(rows.items[0].checkpoint.verified,null);
 assert.equal(rows.items[0].checkpoint.released,null);
});
