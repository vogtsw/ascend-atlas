import {redactCheck} from './feedback.mjs';
// Shared by the leaderboard and local MCP. Never assign ranks across evidence groups.
const text={type:'string',maxLength:180};
export const metrics={
 outputTokensPerSec:'输出吞吐',ttftMs:'TTFT',tpotMs:'TPOT',e2eMs:'端到端时延',
 tokensPerCardSec:'单卡吞吐',requestsPerSec:'请求吞吐',goodputRps:'Goodput',peakGiB:'峰值显存'
};
const objectives={maximize_output_throughput:'outputTokensPerSec',maximize_throughput:'outputTokensPerSec',
 minimize_ttft:'ttftMs',minimize_tpot:'tpotMs',minimize_e2e:'e2eMs',maximize_per_card:'tokensPerCardSec',
 maximize_request_throughput:'requestsPerSec',maximize_goodput:'goodputRps',minimize_peak_memory:'peakGiB'};
const count={type:'integer',minimum:1,maximum:1e9},limitMs={type:'number',exclusiveMinimum:0,maximum:1e9};
const positive=v=>Number.isFinite(v)&&v>0;
export const atlasTools={
  search_operators:['Find operator sources, migration references and transport components. Code presence is not device verification.',{
    offset:{type:'integer',minimum:0,maximum:100000},repository:text,group:text,kind:{type:'string',enum:['适配受阻','已有补丁','已有复测','昇腾代码','昇腾文档','迁移参考','通信组件']}
  }],
  list_inference_baselines:['Compare measured inference within each evidence group. Defaults to output tokens/s. Explicit metrics and latency constraints exclude missing values. Only quality-checked pairs rank. MTP depth is a configuration, not a score.',{
    offset:{type:'integer',minimum:0,maximum:100000},model:text,chip:text,framework:text,precision:text,
    cards:count,inputTokens:count,outputTokens:count,concurrency:count,mtpDepth:count,speculation:text,
    maxTTFTMs:limitMs,maxTPOTMs:limitMs,maxE2EMs:limitMs,objective:{type:'string',enum:Object.keys(objectives)},
    metric:{type:'string',enum:Object.keys(metrics)},rankedOnly:{type:'boolean'}
  }],
  prepare_adaptation:['Preview an Atlas model or operator request. Supply targetType, target, framework, chip, goal, acceptance and optional source. No posting.',{
    targetType:{type:'string',enum:['模型','算子']},target:{type:'string',maxLength:70},framework:{type:'string',maxLength:70},
    chip:{type:'string',maxLength:40},goal:text,acceptance:text,source:{type:'string',maxLength:350},area:{type:'string',enum:['推理','预训练','后训练','算子']}
  }]
};
const norm=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[\s_-]/g,'');
function match(q,values){
  const hay=norm(values.join(' '));
  return (q||'').trim().split(/\s+/).every(word=>hay.includes(norm(word)));
}
export function operators(data,a){
  const cases=(data.cases||[]).filter(c=>(!a.kind||c.status===a.kind)&&norm(c.repo).includes(norm(a.repository))&&
    match(a.query,[c.name,c.group,c.model,c.repo,c.note,c.status,c.issue])).map(c=>({...c,sources:[{repo:c.repo,kind:c.status,symbol:c.name,url:c.issue}]}));
  const results=[];
  for(const row of data.records){
    const sources=row.sources.filter(s=>(!a.kind||s.kind===a.kind)&&norm(s.repo).includes(norm(a.repository))&&
      match(a.query,[row.name,row.group,s.repo,s.kind,s.symbol,s.path])).map(s=>({
        ...s,url:'https://github.com/'+s.repo+(s.path.endsWith('/op_kernel')?'/tree/':'/blob/')+data.revisions[s.repo]+'/'+s.path
      }));
    if(sources.length)results.push({...row,sources});
  }
  const priority=r=>r.sources.every(s=>s.kind==='迁移参考')?0:1;
  const order=['适配受阻','已有补丁','已有复测'];
  cases.sort((a,b)=>order.indexOf(a.status)-order.indexOf(b.status));
  return [...cases,...results.sort((a,b)=>priority(a)-priority(b))].filter(r=>!a.group||r.group===a.group);
}
export function baselines(data,a={}){
  const chip=norm(a.chip), exact=s=>norm(s).replace(/^deepseekv4\.0/,'deepseekv4');
  const metric=a.metric||objectives[a.objective]||'outputTokensPerSec';
  if(!Object.hasOwn(metrics,metric)||a.objective&&objectives[a.objective]!==metric)throw Error('Invalid or conflicting objective');
  const higher=!['ttftMs','tpotMs','e2eMs','peakGiB'].includes(metric),order=higher?-1:1;
  const numeric=['cards','concurrency','inputTokens','outputTokens','mtpDepth'];
  const limits={maxTTFTMs:'ttftMs',maxTPOTMs:'tpotMs',maxE2EMs:'e2eMs'};
  for(const key of [...numeric,...Object.keys(limits)])if(a[key]!=null&&a[key]!==''&&
    (!positive(+a[key])||numeric.includes(key)&&!Number.isSafeInteger(+a[key])))throw Error('Invalid '+key);
  const valid=(r,k)=>positive(r[k])||k==='goodputRps'&&r[k]===0;
  const measured=r=>valid(r,metric);
  return data.records.filter(g=>(!a.model||exact(g.model)===exact(a.model))&&
    (!chip||norm(g.chip)===chip||(['950','910b'].includes(chip)&&norm(g.chip).startsWith(chip))||
      (chip==='a3'&&g.chip==='910C'))&&norm(g.framework).includes(norm(a.framework))&&
    numeric.every(k=>!a[k]||g[k]===Number(a[k]))&&['precision','speculation'].every(k=>!a[k]||norm(g[k])===norm(a[k]))&&
    match((a.query||'').replace(/\bds\s*(?=v?\d)/gi,'DeepSeek').replace(/deepseek[- ]?v4\.0/gi,'DeepSeekV4'),
      [g.model,g.chip,g.framework,g.github,g.parallel,g.backend,g.note,g.topology,g.source,g.precision,g.workload,g.protocol,g.strategy,g.scenario,g.statistic,g.speculation,g.mtpDepth&&'MTP'+g.mtpDepth,...g.runs.map(r=>r.label)]))
    .map(g=>{
      const runs=g.runs.map(run=>{
        const r={...run};
        if(r.tokensPerCardSec==null&&positive(r.outputTokensPerSec)&&Number.isInteger(g.cards)&&g.cards>0){
          r.tokensPerCardSec=r.outputTokensPerSec/g.cards;r.perCardDerived=true;
        }
        return r;
      }).filter(r=>(a.layout==='models'||!a.metric&&!a.objective||measured(r))&&
        Object.entries(limits).every(([param,k])=>!a[param]||valid(r,k)&&r[k]<=Number(a[param])));
      const refs=runs.filter(r=>g.baselineLabel&&r.label===g.baselineLabel);
      const base=refs.length===1?refs[0]:null;
      const passing=r=>measured(r)&&(r.correctness??g.correctness)==='passed'&&
        (metric!=='goodputRps'||!!g.slo);
      const eligible=runs.filter(passing);
      const comparable=!!base&&passing(base)&&eligible.length>1;
      runs.sort((x,y)=>measured(x)&&measured(y)?order*(x[metric]-y[metric]):Number(measured(y))-Number(measured(x)));
      return {...g,metric,primaryMetric:metric,higherIsBetter:higher,comparable,hasMetric:runs.some(measured),
        runs:runs.map(r=>{
          const ranked=comparable&&passing(r),isBaseline=r===base;
          const pct=ranked&&!isBaseline&&base[metric]>0?Number((order*(base[metric]-r[metric])*100/base[metric]).toFixed(2)):null;
          return {...r,isBaseline,rank:ranked?1+eligible.filter(t=>order*(t[metric]-r[metric])<0).length:null,
            improvementPct:pct,ttftReductionPct:metric==='ttftMs'?pct:null};
        })};
    }).filter(g=>g.runs.length&&(!a.rankedOnly||a.rankedOnly==='false'||g.comparable))
      .sort((x,y)=>Number(y.comparable)-Number(x.comparable)||Number(y.hasMetric)-Number(x.hasMetric));
}
function request(a){
  const missing=['targetType','target','framework','chip','goal','acceptance'].filter(k=>!a[k]?.trim());
  if(missing.length)return {missing};
  redactCheck(a);
  const link=a.source||'';
  const modelCard=/^https:\/\/huggingface\.co\/[\w.-]+\/[\w.-]+(?:\/discussions\/[1-9]\d*)?\/?$/.test(link);
  if(link&&!modelCard&&!/^https:\/\/(github\.com|gitcode\.com)\/[\w.-]+\/[\w.-]+(?:\/[^\s?#]*)?(?:#[-\w]+)?$/.test(link))throw Error('Use a public GitHub, GitCode or Hugging Face model URL');
  const title='[适配需求:other] '+a.targetType+'适配 · '+a.target;
  const body=['- 框架：'+a.framework,'- 卡型：'+a.chip,'- 链接：'+link,'- 领域：'+(a.targetType==='算子'?'算子':a.area||'推理'),
    '- 来源：'+(/\/(issues|discussions)\/\d+/.test(link)?'开源项目需求':'社区发布'),'','### 问题与目标',a.targetType+'：'+a.target,'目标：'+a.goal,'验收：'+a.acceptance].join('\n');
  return {title,body,published:false,previewOnly:true,url:'https://github.com/vogtsw/ascend-atlas/issues/new?'+new URLSearchParams({title,body})};
}
export async function atlasQuery(name,args,get){
  if(name==='prepare_adaptation')return request(args);
  const op=name==='search_operators';
  const data=await get(op?'operators':'baselines');
  const rows=(op?operators:baselines)(data,args);
  const start=args.offset||0;
  return {total:rows.length,items:rows.slice(start,start+(args.limit||5)),...(op?{}:{reviewed:data.reviewed,scope:'Default: output tokens/s. Rank only within one quality-checked matched group. Positive improvementPct is better for the selected metric. Null rank = reference. MTP acceptance is diagnostic. Per-card uses physical cards only. Public evidence, not independent verification.'})};
}
