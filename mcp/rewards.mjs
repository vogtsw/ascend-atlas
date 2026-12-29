const field={type:'string',maxLength:120};
const offset={type:'integer',minimum:0,maximum:100000};
const filters={id:field,framework:field,chip:field,area:field,minPoints:{type:'integer',minimum:0,maximum:500},
  cards:{type:'integer',minimum:0,maximum:65536,description:'Available physical cards. 0 means CPU only.'},
  requiresNpu:{type:'boolean'},status:{type:'string',enum:['待认领','进行中','已完成','全部']},offset};
export const rewardTools={
  list_bounties:['List Atlas bounties in AP. Includes family matches, reference setup, missing evidence and resource warnings. Defaults to unclaimed.',filters],
  recommend_task:['Shortlist unclaimed tasks for a device budget. Read needsReview and excluded separately; a family match is not verification.',filters],
  get_reward_rules:['Read the AP rubric, eligible actions and review policy.',{}],
  prepare_claim:['Draft a GitHub claim for an open bounty by id. Does not publish or reserve a task.',{id:field}],
  prepare_profile:['After contribution, draft an optional public leaderboard name or reset for the submitting GitHub account. Never publishes.',{displayName:field,reset:{type:'boolean'}}],
  get_contributor:['Read approved AP, rank and evidence by login or search display names with query. Omit login for the leaderboard.',{login:field,period:{type:'string',enum:['总榜','月榜','年榜']},offset}]
};
const site='https://ascend-atlas.vogtsw-atlas.workers.dev/';
const norm=s=>String(s||'').normalize('NFKC').trim().toLowerCase().replace(/^@/,'');
const hardware=s=>norm(s).replace(/^(?:ascend|昇腾)\s*/,'');
export function chipMatch(chips,chip){
 if(!chip)return 'any';
 const query=hardware(chip),values=chips.map(hardware);
 if(values.includes(query))return 'exact';
 if(values.some(v=>query==='910b'&&/^910b[1-4]$/.test(v)||query==='950'&&/^950(pr|dt)$/.test(v)||query==='310p'&&/^310p[1-4]$/.test(v)))return 'family';
 if(values.some(v=>/^910b[1-4]?$/.test(query)&&v==='a2'||/^910b[1-4]$/.test(query)&&v==='910b'||query==='a2'&&/^910b[1-4]?$/.test(v)))return 'platform';
 return values.length?'different':'unknown';
}
export function assess(t,chip,cards){
 const match=chipMatch(t.chips,chip), warnings=[];
 let fit='candidate';
 if(match==='different')return {match,fit:'excluded',warnings:['卡型不匹配']};
 if(cards!==undefined&&t.requiresNpu){
   if(cards===0||t.requiredCards>cards||!t.requiredCards&&t.referenceCards>cards){
     fit='excluded';
     warnings.push(!cards?'验收需要真机':t.requiredCards?'验收需要 '+t.requiredCards+' 卡':'原测 '+t.referenceCards+' 卡，未确认可缩小规模');
   }else if(!t.requiredCards)warnings.push('验收卡数待核对');
 }
 if(match==='platform'||match==='family')warnings.push('仅系列匹配，需核对具体型号');
 if(match==='unknown')warnings.push('卡型未注明');
 if(t.needs?.length)warnings.push('核对：'+t.needs.join('、'));
 if(warnings.length&&fit!=='excluded')fit='review';
 return {match,fit,warnings};
}
export function profileDraft({displayName,reset}){
 const name=(displayName||'').normalize('NFKC').trim();
 if(reset?name:!(/^[\u3400-\u9fffA-Za-z0-9][\u3400-\u9fffA-Za-z0-9_ -]{0,19}$/u.test(name)))
   throw Error('昵称需为 1–20 个汉字、字母、数字、空格、短横线或下划线，以汉字、字母或数字开头。恢复默认时不要填昵称。');
 const title='[Atlas 昵称]',body=reset?'恢复默认':'榜单昵称：'+name;
 return {published:false,title,body,url:'https://github.com/vogtsw/ascend-atlas/issues/new?'+new URLSearchParams({title,body}),
  notice:'由本人登录 GitHub 确认。昵称只改变榜单显示，账号、提交与证据仍公开。获得有效 AP 后上榜。'};
}
export function claimDraft(t){
 if(!t||t.status!=='待认领')throw Error('请确认任务存在且仍可认领');
 const title='[Atlas-'+t.id+'] 认领：'+t.title;
 const body=['项目：'+t.framework,'目标：'+t.title,'验收：'+t.acceptance,'',
   '- 设备和版本：','- 计划与时间：','- 验收结果（完成后补充）：','- 公开 PR 或报告（完成后补充）：','',
   '请用本人 GitHub 账号提交，先确认没有重复认领。完成后另用 prepare_post 提交悬赏成果，勿填写密钥或内部日志。'].join('\n');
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
 const rows=[...users.values()].sort((a,b)=>b.points-a.points||a.userId-b.userId);
 let rank=0;
 return rows.map((u,i)=>{
   if(!i||rows[i-1].points!==u.points)rank=i+1;
   return {...u,rank,displayName:data.profiles?.[u.userId]||'@'+u.login,
     awards:u.awards.sort((a,b)=>b.date.localeCompare(a.date))};
 });
}
export async function rewards(name,args,get){
 if(name==='prepare_profile')return profileDraft(args);
 const data=await get('rewards');
 const {unit,rules,levels,rubric,policy,tasks}=data;
 if(name==='get_reward_rules')return {unit,rules,levels,rubric,policy};
 if(name==='prepare_claim')return {...claimDraft(tasks.find(t=>t.id===args.id)),
   afterSubmission:'用 prepare_post（悬赏成果）附任务 ID 和公开证据。可选 prepare_profile 设置昵称，验收后用 get_contributor 查排名。'};
 const start=args.offset||0;
 if(name==='get_contributor'){
   const login=norm(args.login),users=leaders(data,args.period);
   const rows=users.filter(u=>(!login||norm(u.login)===login)&&[u.login,u.displayName].some(s=>norm(s).includes(norm(args.query))));
   const items=rows.slice(start,start+(args.limit||10));
   return {unit,total:rows.length,items,nextOffset:start+items.length<rows.length?start+items.length:null,
     claims:login?tasks.filter(t=>t.status==='进行中'&&t.claims.some(c=>norm(c.login)===login)).map(t=>t.id):[]};
 }
 const status=args.status||(args.id?'全部':'待认领');
 const rows=tasks.filter(t=>(!args.id||args.id===t.id)&&(status==='全部'||status===t.status)&&
   (!args.framework||[t.id,t.framework].some(k=>norm(k)===norm(args.framework)))&&
   (!args.chip||['exact','family','platform'].includes(chipMatch(t.chips,args.chip)))&&
   (!args.area||t.area.split(' / ').includes(args.area))&&(args.requiresNpu===undefined||t.requiresNpu===args.requiresNpu)&&
   t.points>=(args.minPoints||0)&&norm(args.query).split(/\s+/).every(w=>norm([t.id,t.framework,t.area,t.kind,t.title,t.context,t.acceptance,t.chips,t.needs,t.models,t.operators,t.purpose,t.models?.length?'模型适配':'',t.operators?.length?'算子适配':''].join(' ')).includes(w)))
   .map(t=>({...t,resource:assess(t,args.chip,args.cards),link:site+'#tasks?task=bounty/'+encodeURIComponent(t.id)}));
 const shortlist=name==='recommend_task';
 const candidates=shortlist?rows.filter(r=>r.resource.fit==='candidate'&&r.status==='待认领'):rows;
 const items=candidates.slice(start,start+(args.limit||5));
 const pending=rows.filter(r=>r.resource.fit==='review'&&r.status==='待认领');
 const excluded=rows.filter(r=>r.resource.fit==='excluded'||r.status!=='待认领');
 return {unit,policy,total:candidates.length,items,nextOffset:start+items.length<candidates.length?start+items.length:null,
  ...(shortlist?{needsReview:pending.slice(0,args.limit||5),excluded:excluded.map(t=>({id:t.id,status:t.status,resource:t.resource})),
    note:'候选仍需核对版本、权重和已有工作；卡型筛选不含未标注卡型的任务。'}:{})};
}
