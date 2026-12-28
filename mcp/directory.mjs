import {redactCheck} from './feedback.mjs';
// Shared by the leaderboard and local MCP. Never assign ranks across evidence groups.
const text={type:'string',maxLength:180};
export const metrics={ttftMs:'首字时延',tpotMs:'每 token 时延',outputTokensPerSec:'输出吞吐'};
export const atlasTools={
  search_operators:['Find operator sources, migration references and transport components. Code presence is not device verification.',{
    offset:{type:'integer',minimum:0,maximum:100000},repository:text,group:text,kind:{type:'string',enum:['适配受阻','已有补丁','已有复测','昇腾代码','昇腾文档','迁移参考','通信组件']}
  }],
  list_inference_baselines:['Public inference runs. Filter by exact model, chip, framework or metric. Rank only within each matched group; source account is not necessarily tester.',{
    offset:{type:'integer',minimum:0,maximum:100000},model:text,chip:text,framework:text,metric:{type:'string',enum:Object.keys(metrics)}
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
export function baselines(data,a){
  const chip=norm(a.chip), exact=s=>norm(s).replace(/^deepseekv4\.0/,'deepseekv4');
  return data.records.filter(g=>(!a.model||exact(g.model)===exact(a.model))&&
    (!chip||norm(g.chip)===chip||(['950','910b'].includes(chip)&&norm(g.chip).startsWith(chip))||
      (chip==='a3'&&g.chip==='910C'))&&norm(g.framework).includes(norm(a.framework))&&
    match((a.query||'').replace(/\bds\s*(?=v?\d)/gi,'DeepSeek').replace(/deepseek[- ]?v?4\.0/gi,'DeepSeekV4'),
      [g.model,g.chip,g.framework,g.github,g.parallel,g.backend,g.note,g.topology,g.source,g.precision,g.workload,g.protocol,g.strategy,g.scenario,g.statistic,...g.runs.map(r=>r.label)]))
    .map(g=>{
      // One primary metric. Missing TTFT must not silently switch the leaderboard to throughput.
      const metric=a.metric||'ttftMs';
      const valid=x=>Number.isFinite(x)&&x>0;
      const runs=g.runs.filter(r=>!a.metric||valid(r[metric]));
      const refs=runs.filter(r=>r.label===g.baselineLabel&&valid(r.ttftMs));
      const comparable=metric==='ttftMs'&&refs.length===1&&runs.filter(r=>valid(r.ttftMs)).length>1;
      const base=comparable?refs[0].ttftMs:null;
      const order=metric==='outputTokensPerSec'?-1:1;
      runs.sort((x,y)=>valid(x[metric])&&valid(y[metric])?order*(x[metric]-y[metric]):Number(valid(y[metric]))-Number(valid(x[metric])));
      return {...g,metric,primaryMetric:'ttftMs',comparable,runs:runs.map(r=>{
        const ranked=comparable&&valid(r.ttftMs),isBaseline=refs.length===1&&r===refs[0];
        return {...r,isBaseline,rank:ranked?1+runs.filter(t=>valid(t.ttftMs)&&t.ttftMs<r.ttftMs).length:null,
          ttftReductionPct:ranked&&!isBaseline?Number(((base-r.ttftMs)*100/base).toFixed(2)):null}
      })};
    }).filter(g=>g.runs.length);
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
  return {total:rows.length,items:rows.slice(start,start+(args.limit||5)),...(op?{}:{reviewed:data.reviewed,scope:'TTFT only, lower is better. Rank within an explicitly paired group. Positive ttftReductionPct means lower latency vs baselineLabel. Public evidence, not independently verified.'})};
}
