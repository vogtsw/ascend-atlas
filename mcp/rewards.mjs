const field={type:'string',maxLength:120};
const filters={id:field,framework:field,chip:field,area:field,minPoints:{type:'integer',minimum:0,maximum:500},
  requiresNpu:{type:'boolean'},status:{type:'string',enum:['待认领','进行中','已完成','全部']},offset:{type:'integer',minimum:0,maximum:100000}};
export const rewardTools={
  list_bounties:['List current Atlas bounties in AP, highest first. Defaults to unclaimed. Points are not money. Check acceptance criteria.',filters],
  recommend_task:['Filter open tasks by area, framework, chip and minimum AP. Unknown hardware is not an exact match.',filters],
  get_reward_rules:['Read the AP rubric, eligible actions and review policy.',{}],
  prepare_claim:['Draft a GitHub claim for an open bounty by id. Does not publish or reserve a task.',{id:field}],
  get_contributor:['Read approved AP, evidence and current claims by GitHub login. Omit login for the leaderboard.',{login:field,period:{type:'string',enum:['总榜','月榜','年榜']}}]
};
export function claimDraft(t){
 if(!t||t.status!=='待认领')throw Error('请确认任务存在且仍可认领');
 const title='[Atlas-'+t.id+'] 认领：'+t.title;
 const body=['项目：'+t.framework,'目标：'+t.title,'验收：'+t.acceptance,'',
   '- 设备和版本：','- 计划与时间：','- 验收结果（完成后补充）：','- 公开 PR 或报告（完成后补充）：','',
   '请用本人 GitHub 账号提交，先确认没有重复认领。更新此帖即可，勿填写密钥或内部日志。'].join('\n');
 return {id:t.id,points:t.points,published:false,title,body,url:'https://github.com/vogtsw/ascend-atlas/issues/new?'+new URLSearchParams({title,body})};
}
export function leaders(data,period='总榜',now=Date.now()){
 const prefix=new Date(now+8*3600000).toISOString().slice(0,period==='月榜'?7:period==='年榜'?4:0);
 const users=new Map();
 for(const e of data.ledger){
   if(e.revoked||!new Date(Date.parse(e.date)+8*3600000).toISOString().startsWith(prefix))continue;
   const u=users.get(e.userId)||{login:e.login,userId:e.userId,points:0,awards:[]};
   u.points+=e.points;u.login=e.login;u.awards.push(e);users.set(e.userId,u);
 }
 return [...users.values()].sort((a,b)=>b.points-a.points||a.userId-b.userId);
}
export async function rewards(name,args,get){
 const {unit,rules,levels,rubric,policy,tasks,ledger}=await get('rewards');
 const norm=s=>String(s||'').toLowerCase().replace(/^@/,'').trim();
 if(name==='get_reward_rules')return {unit,rules,levels,rubric,policy};
 if(name==='prepare_claim')return claimDraft(tasks.find(t=>t.id===args.id));
 if(name==='get_contributor'){
   const login=norm(args.login),users=leaders({ledger},args.period);
   const rows=users.filter(u=>!login||norm(u.login)===login);
   return {unit,total:rows.length,items:rows.slice(0,args.limit||10),claims:login?tasks.filter(t=>t.status==='进行中'&&t.claims.some(c=>norm(c.login)===login)).map(t=>t.id):[]};
 }
 const status=args.status||(args.id?'全部':'待认领');
 const rows=tasks.filter(t=>(!args.id||args.id===t.id)&&(status==='全部'||status===t.status)&&
   (!args.framework||[t.id,t.framework].some(k=>norm(k)===norm(args.framework)))&&
   (!args.chip||t.chips.some(c=>norm(c)===norm(args.chip)||args.chip==='950'&&c.startsWith('950')))&&
   (!args.area||args.area===t.area)&&(args.requiresNpu===undefined||t.requiresNpu===args.requiresNpu)&&
   t.points>=(args.minPoints||0)&&norm(args.query).split(/\s+/).every(w=>norm([t.id,t.framework,t.area,t.kind,t.title,t.context,t.acceptance,t.chips].join(' ')).includes(w)));
 const start=args.offset||0;
 const items=rows.slice(start,start+(args.limit||5)).map(t=>({...t,link:'https://vogtsw.github.io/ascend-atlas/#tasks?tab=悬赏任务&q='+encodeURIComponent(t.title)}));
 return {unit,policy,total:rows.length,items,nextOffset:start+items.length<rows.length?start+items.length:null};
}
