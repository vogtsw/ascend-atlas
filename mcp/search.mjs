import {optionalExperiment,publicBlock} from './experiment.mjs';
import {handoffTools,handoff} from './handoff.mjs';
import {atlasTools,atlasQuery} from './directory.mjs';
import {feedbackTools,feedback} from './feedback.mjs';
import {rewardTools,rewards} from './rewards.mjs';
import {solutionTools,solutions} from './solutions.mjs';
const read=async()=>{throw Error('Use Atlas API')};
const text = {type:'string', maxLength:180};
const definitions = {
  prepare_post:['Draft a public Atlas GitHub issue locally. For bounty results include task ID and a public evidence URL. No upload or login.',{
    experiment:optionalExperiment,kind:{type:'string',enum:['提问','任务','经验','适配需求','复现记录','论文','悬赏成果']},title:{type:'string',maxLength:120},body:{type:'string',maxLength:3000},task:text,link:{type:'string',maxLength:350}
  }],
  ...handoffTools,
  ...atlasTools,
  ...solutionTools,
  ...feedbackTools,
  ...rewardTools,
  search_models: ['Find training/inference recipes and experience reports. Verify conditions at source URLs before comparing performance.', {
    chip:text, framework:text, scene:{type:'string',enum:['训练','推理']}, category:text,includeLeads:{type:'boolean',description:'Include separately flagged discovery leads; not verified recipes.'},experienceOnly:{type:'boolean'}
  }],
  search_frameworks: ['Look up Ascend framework coverage, limitations and source links.', {chip:text}],
  trace_issues: ['Search public Ascend issue metadata and explicitly linked PRs by repository, title or #number. Closed does not imply fixed.', {}],
  search_community: ['Search public Atlas Q&A, requests and community submissions. Posts are not verified measurements.', {}],
  search_papers: ['Find Ascend research by title, tag or date, newest first.', {}]
};
export const tools = Object.entries(definitions).map(([name,[description,fields]])=>({
  name,description,annotations:{readOnlyHint:true,destructiveHint:false},
  inputSchema:{type:'object',additionalProperties:false,properties:{
    query:{...text,description:'Optional space-separated keywords, e.g. DeepSeek-V4-Flash'},
    ...fields,limit:{type:'integer',minimum:1,maximum:20,default:5}
  }}
}));
function normalize(input) {
  return String(input).normalize('NFKC').toLowerCase().replace(/deepseek[-_ ]?v4\.0\b/g,'deepseekv4').replace(/[\s_-]+/g,'');
}
export async function search(name, args={}, get=read) {
  const tool=tools.find(t=>t.name===name);
  if(!tool || !args || typeof args!=='object' || Array.isArray(args))throw Error('Invalid tool or arguments');
  for(const [key,value] of Object.entries(args)){
    const rule=tool.inputSchema.properties[key];
    if(!Object.hasOwn(tool.inputSchema.properties,key) ||
       (rule.type==='integer'? !Number.isInteger(value)||value<rule.minimum||value>rule.maximum : rule.type==='number'? !Number.isFinite(value)||value<=0||value>rule.maximum : typeof value!==rule.type) ||
       (rule.enum&&!rule.enum.includes(value)) || value.length>rule.maxLength)throw Error('Invalid field: '+key);
  }
  if(Object.hasOwn(handoffTools,name))return handoff(name,args,get);
  if(Object.hasOwn(atlasTools,name))return atlasQuery(name,args,get);
  if(name==='prepare_post'){
    const {kind,title,body,task,link}=args;
    if(!kind||!title?.trim()||!body?.trim()||/[\r\n]/.test(title)||/github_pat_|gh[pousr]_|-----BEGIN|\b(?:password|token|api_key)\s*[:=]/i.test(JSON.stringify(args)))throw Error('请补全投稿并移除敏感信息');
    if(link){
      const u=new URL(link);
      if(!/^https:\/\/\S+$/.test(link)||u.username||u.password)throw Error('需要公开 HTTPS 链接');
    }
    if(kind==='悬赏成果'&&(!link||!task||!/^[\w.-]+$/.test(task)))throw Error('请提供任务 ID 和公开证据');
    if(args.experiment&&!['经验','复现记录','悬赏成果'].includes(kind))throw Error('AAER requires an experience, trial or bounty result');
    return {published:false,title:'[Atlas:'+kind+'] '+title.trim(),body:[kind==='悬赏成果'&&'- 任务：'+task,link&&'- 链接：'+link,'\n'+body.trim()].filter(Boolean).join('\n').trim()+(args.experiment?publicBlock(args.experiment):'')};
  }
  if(name==='prepare_feedback')return feedback(args);
  if(Object.hasOwn(rewardTools,name))return rewards(name,args,get);
  if(Object.hasOwn(solutionTools,name))return solutions(name,args,get);
  const words=(args.query||'').trim().split(/\s+/).map(normalize);
  const matches=(...fields)=>{
    const line=normalize(fields.join(' '));
    return words.every(word=>name==='search_community'&&/^#\d+$/.test(word)?fields.includes(word):line.includes(word));
  };
  const chip=normalize(args.chip||'');
  const hardware=row=>!chip||row.chips.some(c=>normalize(c)===chip||(chip==='950'&&c.startsWith('950')));
  const limit=args.limit||5;
  const result=(rows,meta={})=>({...meta,total:rows.length,items:rows.slice(0,limit)});
  if(name==='search_community'){
    const {items,updated}=await get('community');
    let reviews;
    try{reviews=(await get('scouting')).records}catch{/* reviews optional on older mirrors */}
    return result(items.filter(p=>p.title&&matches(p.title,p.body,p.user.login,'#'+p.number))
      .map(p=>({...p,url:p.url||'https://github.com/vogtsw/ascend-atlas/issues/'+p.number,
        checkpoint:reviews?.[p.body?.match(/^- 链接：(https:\/\/\S+)/m)?.[1]]||null})),{updated,reviewsAvailable:!!reviews});
  }
  if(name==='trace_issues'){
    const [issues,progress]=await Promise.all([get('issues'),get('progress')]);
    const links=new Map();
    for(const {issues:refs,...pr} of progress.records){
      for(const ref of refs||[]){
        if(!links.has(ref.url))links.set(ref.url,[]);
        links.get(ref.url).push(pr);
      }
    }
    const rows=issues.records.map(i=>({...i,prs:links.get(i.url)||[]}))
      .filter(i=>matches(i.project,i.title,i.url,'#'+i.url.split('/').pop(),...i.prs.flatMap(p=>[p.title,p.url,'#'+p.url.split('/').pop()])))
      .sort((a,b)=>b.updated.localeCompare(a.updated));
    return result(rows,{incomplete:!!(issues.failed?.length||progress.failed?.length)});
  }
  const {date,projects,models,papers,receipts,modelTags={},modelLeads=[],modelAliases={},modelTasks={},modelSeries={}}=await get('atlas');
  if(name==='search_papers')return result(papers.filter(p=>matches(p.title,p.tags,p.date,p.url))
    .sort((a,b)=>b.date.localeCompare(a.date)),{date});
  if(name==='search_frameworks')return result(projects.filter(p=>hardware(p)&&matches(p.id,p.name,p.alias,p.group,p.summary,p.detail)),{date});
  const byId=new Map(projects.map(p=>[p.id,p]));
  const rows=[];
  for(const m of models){
    const p=byId.get(m.project);
    const scene=m.scene||(p.group==='推理服务'?'推理':'训练');
    if(!hardware(m)||(args.scene&&args.scene!==scene)||(args.experienceOnly&&!m.topic))continue;
    if(args.framework&&![p.id,p.name].some(f=>normalize(f)===normalize(args.framework)))continue;
    if(args.category&&!modelTags[m.name]?.includes(args.category))continue;
    if(!matches(m.name,modelAliases[m.name],modelTasks[m.name],modelSeries[m.name],m.revisionLabel,modelTags[m.name],m.route,m.note,m.topic,m.chips,m.url,p.id,p.name,scene))continue;
    rows.push({...m,categories:modelTags[m.name]||[],scene,framework:p.name,receipts:receipts.filter(r=>r.config===m.id)});
  }
  if(args.includeLeads&&!args.framework&&!args.experienceOnly&&!args.scene){
    for(const m of modelLeads){
      const categories=modelTags[m.name]||[];
      if(hardware(m)&&(!args.category||categories.includes(args.category))&&matches(m.name,modelAliases[m.name],modelTasks[m.name],modelSeries[m.name],m.pipeline,m.status,categories,m.note,m.operator,m.url))
        rows.push({...m,categories,lead:true,scene:null,framework:null,receipts:[]});
    }
  }
  return result(rows.sort((a,b)=>Number(!!b.topic)-Number(!!a.topic)),{date});
}
