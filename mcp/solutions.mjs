// Public, reviewed cases. A PR status is never a verification level.
import {optionalExperiment,publicBlock} from './experiment.mjs';
import {conditions,level,reportFields,redactCheck,scopeFields,validateMetric} from './feedback.mjs';
import {estimate,diagnose,experimentPlan} from './lab.mjs';
import {referenceDraft} from './reference.mjs';
const field={type:'string',maxLength:180};
const filters={...conditions,profile:field,firstFailedStage:field,errorCode:field,level,measuredOnly:{type:'boolean',description:'Includes reported measurements of historical patches. Check caution and revision.'},strategy:field,id:field,scene:{type:'string',enum:['训练','推理'],description:'Only records with this explicit usage scene.'},model:field,framework:field,chip:field,category:field,verification:field,publicOnly:{type:'boolean',description:'Require a public benchmark with traceable source, not a local reproduction.'}};
const resources={...filters,task:field,cards:{type:'integer',minimum:1,maximum:99999},precision:field,cann:field,torch_npu:field,version:field};
export const solutionTools={
  estimate_resources:['Static memory lower bound. Use total parameters in billions, not active MoE size. Excludes activations and KV cache.',{
    parametersB:{type:'number',exclusiveMinimum:0,maximum:100000},memoryGiB:{type:'number',exclusiveMinimum:0,maximum:10000},cards:resources.cards,
    precision:{type:'string',enum:['FP32','FP16','BF16','INT8','INT4']},mode:{type:'string',enum:['inference','adamw']},sharding:{type:'string',enum:['full','replicated']}}],
  get_reproduction:['Read the local experiment plan and approved trial evidence by solution id. No execution.',{id:field}],
  get_updates:['Recent public issue and PR changes, optionally since YYYY-MM-DD, filtered by keyword.',{since:field}],
  prepare_reference:['Draft an unpublished citation without local hardware. Cite one measured value and unit, source and conditions. Never count this as an independent run.',{
    ...reportFields,id:field,model:field,framework:field,chip:field,category:field,metric:field,value:{...field,description:'Numeric string, e.g. 131.72'},unit:field,
    source:{type:'string',maxLength:350},setup:{type:'string',maxLength:350},notes:{type:'string',maxLength:350}
  }],
  prepare_experiment:['Create a local, unpublished Atlas experiment preview from a baseline id, public report/PR URL, change, setup, outcome and result. Redact first. Show user before public submission.',{
    ...reportFields,experiment:optionalExperiment,unit:field,id:field,source:{type:'string',maxLength:350},chip:field,change:field,setup:field,result:field,
    outcome:{type:'string',enum:['仅本轮实测','复现成功','有提升','无提升','出现回退','复现失败']},
    sameConditions:{type:'boolean'},metric:field,before:field,after:field
  }],
  get_recipe:['Read a solution by id including its baseline, setup, verification, next experiment and trial reports. Missing commands are unknown. Never auto-run third party code.',{id:field}],
  check_compatibility:['Check a recipe id against chip, available cards, task and versions. Missing conditions are unknown; not a runtime guarantee.',resources],
  recommend_solution:['Shortlist non-expired evidence for the given model, framework, chip, card count and task. Does not claim a fastest solution.',{...resources,objective:{type:'string',enum:['maximize_throughput']}}],
  diagnose_error:['Use query for a short sanitized symptom. Matches specific documented signatures, not a confirmed diagnosis. 文档修订 means a documentation change, not a verified fix.',filters],
  compare_benchmarks:['Compare paired results for one solution id. No cross-environment ranking.',filters],
  search_solutions:['Find fixes, recipes and reported benchmarks. Cite source, environment and limits. Check caution and follow-up PRs.',filters],
  compare_optimizations:['List measured before/after pairs with their test conditions. Only compare within the same test; excludes superseded and expired results.',filters],
  trace_solution:['Trace a solution by id or query (URL, issue, PR or model). Returns follow-up changes and original issue states. A merge alone does not prove resolution.',filters]
};
function environment(r){
  const x=r.experiment||{};
  return {cards:x.cards,nodes:x.nodes,topology:x.topology,backend:x.backend,network:x.actualNetwork,precision:x.precision,
    ...Object.fromEntries(Object.entries(r.applicability||{}).filter(([,v])=>v!=null))};
}
function compatibility(r,args){
  const x=r.experiment||{},a=environment(r);
  const recipe={...r.recipe,...Object.fromEntries(Object.entries(a).filter(([,v])=>v!==undefined))};
  const versions={cann:x.cann,torch_npu:x.torch_npu,framework:x.frameworkVersion,...recipe.versions};
  const unknown=[],conflicts=[];
  for(const [key,value] of Object.entries({chip:r.chips,cards:recipe.cards,task:recipe.task,precision:recipe.precision,
    nodes:a.nodes,topology:a.topology,backend:a.backend,network:a.network,transport:a.transport,
    cann:versions.cann||versions.CANN,torch_npu:versions.torch_npu,version:versions.framework||versions[r.framework]})){
    const request=args[key];
    if(request===undefined)continue;
    if(value==null||Array.isArray(value)&&!value.length)unknown.push(key);
    else if(key==='cards'?request<value:key==='chip'?!value.some(v=>norm(v)===norm(request)||request==='950'&&v.startsWith('950')):norm(value)!==norm(request))conflicts.push(key);
  }
  if(args.cards&&recipe.devices){unknown.push('物理卡与逻辑设备映射');if(args.cards<recipe.devices)conflicts.push('需核对逻辑设备数')}
  if(a.matchedRerun===false||r.caution)unknown.push('当前修订需复测');
  if(a.backend&&!a.network&&!args.network)unknown.push('network');
  if(['failed','blocked','unverified'].includes(x.outcome))unknown.push('原始实验未通过或未验证，需核实后续修复');
  return {requiredDevices:recipe.devices||null,status:conflicts.length?'条件不符':unknown.length||!args.chip||!args.cards?'信息不足':'所填条件匹配',unknown,conflicts,
    note:'仅检查记录中的条件。未核对显存、驱动和未提供的软件版本，不能保证运行。'};
}
const norm=v=>String(v??'').normalize('NFKC').toLowerCase()
  .replace(/(?:deepseek|ds)[\s_-]*v?4(?:\.([01]))?(?=$|[\s_-]|flash|pro)/g,(_,minor)=>'deepseekv4.'+(minor||'0'))
  .replace(/[\s_-]+/g,'');
function byLevel(r,level){
  if(!level)return r;
  const item={...r};
  if(r.experiment?.measurements)item.experiment={...r.experiment,measurements:r.experiment.measurements.filter(x=>x.level===level)};
  for(const k of ['metrics','referenceValues','observations'])if(r[k])item[k]=r[k].filter(m=>m.level===level);
  if(r.measurement?.level!==level)delete item.measurement;
  return item;
}
export async function solutions(name,args,get){
  if(name==='estimate_resources')return estimate(args);
  if(name==='get_updates'){
    if(args.since&&!/^\d{4}-\d{2}-\d{2}$/.test(args.since))throw Error('Use YYYY-MM-DD');
    const [issues,progress]=await Promise.all([get('issues'),get('progress')]);
    const changes=[...issues.records,...progress.records].map(r=>({...r,day:(r.updated||r.date).slice(0,10)}))
      .filter(r=>r.day>=(args.since||'')&&norm(r.title+' '+r.url+' '+r.project).includes(norm(args.query)))
      .sort((a,b)=>b.day.localeCompare(a.day));
    return {total:changes.length,items:changes.slice(0,args.limit||5),incomplete:!!(issues.failed?.length||progress.failed?.length)};
  }
  if(['get_recipe','get_reproduction','check_compatibility','compare_benchmarks'].includes(name)&&!args.id)throw Error('Missing field: id');
  if(name==='diagnose_error'&&!args.query?.trim())throw Error('Use a sanitized error keyword');
  const {records}=await get('solutions');
  if(name==='get_reproduction'){
    const base=records.find(r=>r.id===args.id);
    if(!base)throw Error('Unknown solution');
    const trials=records.filter(r=>r.parent===args.id);
    return {plan:experimentPlan(base),total:trials.length,items:trials.slice(0,args.limit||5),
      verified:trials.filter(r=>r.independent===true&&r.verification==='已复核').length};
  }
  if(name==='prepare_reference')return referenceDraft(args,records);
  if(name==='prepare_experiment'){
    const base=records.find(r=>r.id===args.id);
    if(!base)throw Error('Unknown baseline id');
    const missing=['source','chip','change','setup','result','outcome'].filter(k=>!args[k]?.trim());
    if(missing.length)return {published:false,missing};
    if(args.source===base.source||args.source===(base.issues[0]||base.source)||!/^https:\/\/(github\.com|gitcode\.com)\/[\w.-]+\/[\w./-]+$/.test(args.source))throw Error('Use a public GitHub or GitCode link');
    if(Object.values(args).some(v=>/[\r\n]|(?:token|password|secret|api[_-]?key)\s*[:=]|gh[pousr]_|github_pat_|-----BEGIN|\b(?:10|127|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d+\.\d+\b/i.test(String(v))))throw Error('Remove credentials, internal IPs and line breaks');
    redactCheck(args);validateMetric(args);
    const single=args.after&&!args.before;
    if([args.metric,args.before,args.after].some(Boolean)&&(!args.metric?.trim()||!(single?[args.after]:[args.before,args.after]).every(v=>v?.trim()&&Number.isFinite(Number(v)))))throw Error('Include metric with units and numeric measurement');
    const fields={原问题:base.issues[0]||base.source,方案链接:args.source,方向:base.category,框架:base.framework,模型:base.model,卡型:args.chip,
      解决方法:args.change,复现:args.setup,结果:args.result,基线:base.id,实验结果:args.outcome,对照条件:args.sameConditions?'同条件对照':'条件不同或不完整',指标:args.metric,基线值:args.before,本轮值:args.after,单位:args.unit,...scopeFields(args)};
    if(single)Object.assign(fields,{实验结果:args.outcome==='复现失败'?'复现失败':'仅本轮实测',对照条件:'无本地基线'});
    const title='[方案跟踪] '+base.problem;
    const body=Object.entries(fields).filter(([,v])=>v!==undefined).map(([k,v])=>'- '+k+'：'+(v||'')).join('\n')+(args.experiment?publicBlock(args.experiment):'');
    const url='https://github.com/vogtsw/ascend-atlas/issues/new?';
    const link=url+new URLSearchParams({title,body});
    return {published:false,title,body,long:link.length>7500,url:link.length>7500?url+new URLSearchParams({title}):link};
  }
  const comparing=['compare_optimizations','compare_benchmarks'].includes(name);
  const unsafe=r=>['failed','blocked','unverified'].includes(r.experiment?.outcome)||r.caution||r.verification==='已失效'||r.prs.some(p=>p.stale)||['复现失败','出现回退'].includes(r.outcome);
  const words=(args.query||'').trim().replace(/\b(deepseek|ds)\s+v?4(?!\d)/gi,'DeepSeek-V4')
    .split(/\s+/).map(t=>t.startsWith('https://')?t.toLowerCase():norm(t));
  const matchesFilters=r=>{
    const a=environment(r);
    if(['profile','firstFailedStage','errorCode'].some(k=>args[k]&&norm(args[k])!==norm(r.experiment?.[k])))return false;
    const measured=[...(r.experiment?.measurements||[]),...r.metrics,...(r.referenceValues||[]),...(r.observations||[]),...(r.measurement?[r.measurement]:[])];
    if(args.measuredOnly&&!measured.length||args.level&&!measured.some(m=>m.level===args.level))return false;
    if(name!=='check_compatibility'&&Object.keys(conditions).some(k=>args[k]!==undefined&&norm(args[k])!==norm(a[k])))return false;
    if(args.strategy&&!r.strategies?.includes(args.strategy))return false;
    if(args.scene&&r.scene!==args.scene)return false;
    if(args.category&&args.category!==r.category||args.verification&&args.verification!==r.verification)return false;
    if(args.framework&&![r.framework,r.project,r.experiment?.backend].some(f=>norm(f)===norm(args.framework)))return false;
    if(args.model&&!norm(r.model).includes(norm(args.model)))return false;
    if(name!=='check_compatibility'&&args.chip&&!r.chips.some(c=>norm(c)===norm(args.chip)||args.chip==='950'&&c.startsWith('950')))return false;
    return true;
  };
  let rows=records.filter(r=>{
    if(!matchesFilters(r))return false;
    if(args.publicOnly&&(r.baselineOrigin!=='public'||unsafe(r)))return false;
    if(args.id&&args.id!==r.id)return false;
    if(comparing&&(!r.metrics.some(m=>!args.level||m.level===args.level)||unsafe(r)||r.sameConditions===false||r.verification==='已有方案'))return false;
    if(name==='recommend_solution'&&(unsafe(r)||r.evidence==='文档修订'||r.referenceFor||r.verification==='公开资料'||compatibility(r,args).conflicts.length||args.task&&!r.recipe?.task||args.task&&args.cards&&!r.recipe?.cards&&!r.recipe?.devices))return false;
    if(name==='diagnose_error')return [...(r.recipe?.signatures||[]),r.experiment?.errorCode,r.experiment?.firstFailedStage,r.experiment?.operation].some(s=>s&&norm(args.query).includes(norm(s)));
    const urls=[r.source,r.post,...r.issues,...r.prs.map(p=>p.url)].filter(Boolean);
    const nums=urls.map(u=>'#'+u.split('/').pop());
    const line=norm([r.id,r.model,r.project,r.framework,r.chips,r.scene,r.category,r.evidence,r.strategies,r.recipe?.task,r.problem,r.solution,r.environment,
      r.result,r.limits,r.verification,JSON.stringify(r.experiment||{}),JSON.stringify(r.applicability||{}),...(r.observations||[]).map(m=>m.metric),r.caution,r.contributor,r.baselineOrigin==='public'?'公开基线':'',
      ...(r.referenceValues||[]).map(m=>m.metric),...r.metrics.map(m=>m.metric),...urls,...r.prs.map(p=>p.by)].join(' '));
    return words.every(w=>/^#\d+$/.test(w)?nums.includes(w):w.startsWith('https://')?
      urls.some(url=>url.toLowerCase()===w):line.includes(w));
  });
  if(args.level){
    for(const [i,r] of rows.entries())rows[i]=byLevel(r,args.level);
  }
  if(name==='recommend_solution'&&args.objective){
    const signals=r=>[...r.metrics,...(r.referenceValues||[])].filter(m=>m.level==='End-to-End'&&/吞吐|throughput/i.test(m.metric)&&r.baselineOrigin==='public');
    rows.sort((a,b)=>Number(!!signals(b).length)-Number(!!signals(a).length));
    for(const [i,r] of rows.entries())rows[i]={...r,throughputEvidence:signals(r)};
  }
  const result={total:rows.length,items:rows.slice(0,args.limit||5)};
  if(name==='diagnose_error'){
    try{Object.assign(result,diagnose(await get('diagnostics'),args))}
    catch{Object.assign(result,{leads:[],incomplete:true})}
  }
  if(args.objective)result.ranking='优先列出有吞吐证据的候选；条件与口径不同，不宣称跨报告最快。';
  if(name==='recommend_solution'&&args.task&&!rows.length){
    result.alternatives=records.filter(r=>!unsafe(r)&&r.recipe?.commands?.length&&norm(r.recipe.task)===norm(args.task)&&
      (!args.framework||[r.framework,r.project].some(v=>norm(v)===norm(args.framework)))&&(!args.scene||args.scene===r.scene)&&
      (!args.model||norm(r.model).includes(norm(args.model)))&&(!args.publicOnly||r.baselineOrigin==='public'))
      .map(r=>({id:r.id,model:r.model,environment:r.environment,source:r.source,compatibility:compatibility(r,args)}))
      .sort((a,b)=>Number(a.compatibility.conflicts.includes('chip'))-Number(b.compatibility.conflicts.includes('chip'))||a.compatibility.conflicts.length-b.compatibility.conflicts.length).slice(0,3);
  }
  if(['check_compatibility','recommend_solution'].includes(name)){
    result.items=result.items.map(r=>({...r,compatibility:compatibility(r,args)}));
  }
  if(['trace_solution','get_recipe'].includes(name)){
    result.items=result.items.map(r=>({...r,publicReferences:records.filter(t=>t.referenceFor===r.id&&!unsafe(t)&&matchesFilters(t)),trials:records.filter(t=>t.parent===r.id).map(t=>({
      id:t.id,outcome:t.outcome,verification:t.verification,post:t.post,source:t.source
    }))}));
  }
  if(name==='trace_solution'&&result.items.length){
    const [progress,issues]=await Promise.all(['progress','issues'].map(async k=>{try{return await get(k)}catch{return null}}));
    const prs=new Map(progress?.records?.map(p=>[p.url.toLowerCase(),p]));
    const problems=new Map(issues?.records?.map(i=>[i.url.toLowerCase(),i]));
    result.incomplete=!!(!progress||!issues||progress.failed?.length||issues.failed?.length);
    result.items=result.items.map(row=>({...row,
      issueStates:row.issues.map(url=>problems.get(url.toLowerCase())||{url,state:'unknown'}),
      prs:row.prs.map(p=>{
        const a=prs.get(p.url.toLowerCase());
        return a&&a.date>=p.date&&p.stage!=='merged'?{...p,...a}:p;
      })}));
  }
  if(comparing){
    result.comparison='Only within-report pairs. Public data are not independent reproductions. Never compare different environments or extrapolate kernel gains.';
    result.references=records.filter(r=>r.baselineOrigin==='public'&&!unsafe(r)&&matchesFilters(r)&&
      (r.id===args.id||r.referenceFor===args.id)&&r.referenceValues?.some(m=>!args.level||m.level===args.level)).map(r=>byLevel(r,args.level));
    result.items=result.items.map(r=>({...r,metrics:r.metrics.map(m=>({...m,
      changePercent:m.before?Number(((m.after-m.before)*100/m.before).toFixed(2)):null}))}));
  }
  return result;
}
