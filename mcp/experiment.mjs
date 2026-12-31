// AAER 0.1: pure local helpers. No host discovery, network I/O or arbitrary log fields.
const choice=(...values)=>({type:'string',enum:values});
const number={type:'number',minimum:0,maximum:1e18};
const uint={type:'integer',minimum:0,maximum:1e9},positive={...uint,minimum:1};
const label={type:'string',maxLength:96,pattern:'^[A-Za-z0-9][A-Za-z0-9._+-]*(?:/[A-Za-z0-9][A-Za-z0-9._+-]*)?$'};
const version={...label,pattern:'^[A-Za-z0-9][A-Za-z0-9._+-]*$'};
const flag={type:'boolean'};
const extensions={
 operator:{operator:label,m:positive,n:positive,k:positive,batch:positive,layout:label,accumulation:label,warmup:uint,repeats:positive},
 communication:{backend:label,connector:label,requestedNetwork:label,actualNetwork:label,fallback:flag,
   sourceMemory:choice('HBM','Host'),targetMemory:choice('HBM','Host'),direction:choice('Pull','Push'),
   senderPageKiB:positive,receiverPageKiB:positive,senderGiB:number,receiverGiB:number,
   fabricMemory:flag,kvLayout:label,blockSize:positive,kvHeads:positive,payloadBytes:positive},
 inference:{speculation:label,mtpDepth:positive,sloTTFTMs:positive,sloTPOTMs:positive,sloE2EMs:positive,inputTokens:positive,outputTokens:positive,concurrency:positive,prefillTP:positive,decodeTP:positive,decodeDP:positive,
   backend:label,direction:choice('Pull','Push'),actualNetwork:label,kvLayout:label,cache:choice('cold','warm','disabled')},
 training:{algorithm:label,steps:positive,sequenceLength:positive,globalBatch:positive,microBatch:positive,optimizer:label,dp:positive,tp:positive,pp:positive}
};
const profile=choice(...Object.keys(extensions));
const stages=['environment','device_init','engine_init','allocate','register','connect','transfer','correctness','benchmark','end_to_end'];
const stage=choice(...stages);
const common={
 schemaVersion:choice('0.1'),profile,model:label,framework:label,frameworkVersion:version,agentModel:label,
 requestedChip:label,chip:label,cards:{...positive,maximum:65536},nodes:positive,topology:label,precision:label,
 cann:version,driver:version,firmware:version,torch_npu:version,mooncake:version,hixl:version,hcomm:version,
 revision:{type:'string',pattern:'^[a-fA-F0-9]{7,40}$'},workload:label,
 outcome:choice('passed','failed','blocked','unverified'),firstFailedStage:stage,component:label,operation:label,
 errorCode:version,rootCauseConfirmed:flag,
 checks:{type:'object',additionalProperties:false,properties:Object.fromEntries(stages.map(k=>[k,choice('passed','failed','not_run','unknown')]))}
};
export const metricMap={
 kernelMs:['Operator','ms'],tflops:['Operator','TFLOPS'],kvBytes:['Transfer','bytes'],bandwidth:['Transfer','GB/s'],transferMs:['Transfer','ms'],
 peakGiB:['Runtime','GiB'],compileMs:['Runtime','ms'],registrationMs:['Runtime','ms'],
 e2eMs:['End-to-End','ms'],outputTokensPerSec:['End-to-End','tokens/s'],requestsPerSec:['End-to-End','requests/s'],
 goodputRps:['End-to-End','requests/s'],acceptancePct:['Runtime','%'],meanAcceptedTokens:['Runtime','tokens'],
 decodeTokensPerSec:['Runtime','tokens/s'],decodeSpeedup:['Runtime','x'],extraGiB:['Runtime','GiB'],
 ttftMs:['End-to-End','ms'],tpotMs:['End-to-End','ms'],tokensPerSec:['End-to-End','tokens/s'],tokensPerCardSec:['End-to-End','tokens/s/card'],
 stepMs:['End-to-End','ms'],loss:['Quality','loss'],maxAbsError:['Quality','absolute'],accuracy:['Quality','%']
};
const measurement={type:'object',additionalProperties:false,required:['metric','value','statistic'],properties:{
 metric:choice(...Object.keys(metricMap)),value:number,statistic:choice('mean','median','p90','p95','p99','max','min','single'),
 level:choice(...new Set(Object.values(metricMap).map(x=>x[0]))),unit:choice(...new Set(Object.values(metricMap).map(x=>x[1])))
}};
common.measurements={type:'array',maxItems:12,items:measurement};
const minimum={
 operator:['operator','precision','layout','warmup','repeats'],
 communication:['backend','nodes','sourceMemory','targetMemory','actualNetwork','payloadBytes'],
 inference:['model','inputTokens','outputTokens','concurrency','precision','cache'],
 training:['model','algorithm','steps','globalBatch','sequenceLength','precision']
};
const fields=p=>({...common,...extensions[p],profile:choice(p)});
const sensitive=/password|passwd|secret|api[_-]?key|bearer|authorization|access[_-]?token|github_pat_|gh[pousr]_|^sk-|^AKIA|\.internal$|\.local$|\.corp$|(?:^|\D)(?:\d{1,3}\.){3}\d{1,3}(?:$|\D)|[a-z0-9_+-]{48,}/i;
export function matches(v,rule){
 if(rule.enum)return rule.enum.includes(v);
 if(rule.type==='array')return Array.isArray(v)&&v.length<=rule.maxItems&&v.every(x=>matches(x,rule.items));
 if(rule.type==='object')return !!v&&typeof v==='object'&&!Array.isArray(v)&&
   (rule.required||[]).every(k=>Object.hasOwn(v,k))&&Object.entries(v).every(([k,x])=>Object.hasOwn(rule.properties,k)&&matches(x,rule.properties[k]));
 if(rule.type==='string')return typeof v==='string'&&v.length<=(rule.maxLength||96)&&new RegExp(rule.pattern).test(v)&&
   (!sensitive.test(v)||rule===version&&/^\d+(?:\.\d+){3}(?:[.+-][a-z\d]+)*$/i.test(v)&&! /^(?:10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(v));
 if(rule.type==='boolean')return typeof v==='boolean';
 return Number.isFinite(v)&&v>=rule.minimum&&v<=rule.maximum&&(rule.type!=='integer'||Number.isInteger(v));
}
const plain=x=>x&&typeof x==='object'&&!Array.isArray(x);
const invalid=(error)=>({valid:false,complete:false,errors:[error]});
export function validateExperiment(input){
 if(!plain(input)||!profile.enum.includes(input.profile))return invalid('profile');
 const p=input.profile,props=fields(p);
 if(!matches(input,{type:'object',properties:props}))return invalid('Unexpected, unsafe or malformed field: '+Object.keys(props).filter(k=>Object.hasOwn(input,k)&&!matches(input[k],props[k])).join(', '));
 const record={schemaVersion:'0.1',...input};
 const seen=new Set();
 if(input.measurements){
  record.measurements=[];
  for(const m of input.measurements){
   const [level,unit]=metricMap[m.metric],key=m.metric+':'+m.statistic;
   if(seen.has(key)||m.level&&m.level!==level||m.unit&&m.unit!==unit||['accuracy','acceptancePct'].includes(m.metric)&&m.value>100)return invalid('metric, level, unit or duplicate');
   seen.add(key);record.measurements.push({...m,level,unit});
  }
 }
 if(input.mtpDepth&&input.speculation&&input.speculation!=='MTP')return invalid('mtpDepth needs MTP');
 if(input.measurements?.some(m=>m.metric==='goodputRps')&&!input.sloTTFTMs&&!input.sloTPOTMs&&!input.sloE2EMs)return invalid('Goodput requires an explicit SLO');
 const fail=input.firstFailedStage;
 if(fail&&input.checks?.[fail]&&input.checks[fail]!=='failed'||input.outcome==='passed'&&(fail||Object.values(input.checks||{}).includes('failed')))return invalid('Contradictory stage or outcome');
 const required=['chip','cards','framework','frameworkVersion','cann','outcome'];
 if(['failed','blocked'].includes(input.outcome))required.push('firstFailedStage','component');
 else{
   required.push(...minimum[p]);
   if(p==='operator'&&/gemm|matmul/i.test(input.operator||''))required.push('m','n','k','accumulation');
 }
 const missing=required.filter(k=>record[k]===undefined);
 if(input.outcome==='unverified')missing.push('verifiedOutcome');
 if(input.outcome==='passed'&&input.checks?.correctness!=='passed')missing.push('checks.correctness');
 return {valid:true,complete:!missing.length,missing,record};
}
const probes={
 environment:'核对设备型号、驱动、固件及 CANN 兼容组合。',
 device_init:'隔离到单设备，验证设备选择和最小张量计算。',
 engine_init:'先单独初始化通信引擎，记录首个失败调用和原生错误码；不要把未执行的传输记为失败。',
 allocate:'在同一设备与内存类型上缩小分配量，记录峰值和剩余空间。',
 register:'分别核对两端页大小、主机段容量和实际分配方式，单独验证注册。',
 connect:'固定源端和目标端内存类型，核对实际网络和回退，单独建链。',
 transfer:'固定大小与方向，先传输一块数据，逐字节校验，再测带宽。',
 correctness:'固定同一输入和随机种子，对照参考输出并报告误差。',
 benchmark:'固定负载，区分预热和计时，重复测量并报告统计口径。',
 end_to_end:'用最小整模请求复验；单算子或传输测试不能代替整模验证。'
};
const defaults={
 operator:'从目标模型实际执行中获取 Shape、布局和精度；先对照参考结果，再同步计时，分开测 Prefill 和 Decode。',
 communication:'对照请求与实际网络，使用相同内存类型做最小传输并校验内容，再逐级放大。',
 inference:'固定输入输出长度、缓存、并发和投机配置，先验正确性。分别测输出吞吐、TTFT、TPOT、E2E，记录实际卡数与 MTP 深度、接受率。',
 training:'固定批量、序列长度和随机种子，先核对一步损失与梯度，再测稳态步时。'
};
function compare(left,right){
 const a=validateExperiment(left),b=validateExperiment(right);
 if(!a.valid||!b.valid)return {comparable:false,errors:[a.errors,b.errors]};
 const l=a.record,r=b.record;
 const keys=Object.keys({...l,...r}).filter(k=>k!=='measurements'&&k!=='agentModel'&&k!=='checks');
 const differences=keys.filter(k=>l[k]!==r[k]).map(k=>({field:k,left:l[k]??null,right:r[k]??null}));
 const checks=stages.filter(k=>l.checks?.[k]!==r.checks?.[k]).map(k=>({stage:k,left:l.checks?.[k]||'unknown',right:r.checks?.[k]||'unknown'}));
 const missing=[...new Set([...(a.missing||[]),...(b.missing||[])])];
 const pairs=[];
 if(l.profile==='operator'&&!l.workload&&!l.m)missing.push('workload');
 if(l.profile==='communication'&&(!l.direction||!r.direction))missing.push('direction');
 if(!missing.length&&l.outcome==='passed'&&r.outcome==='passed'&&!differences.length&&!checks.length){
   for(const x of l.measurements||[]){
    const y=r.measurements?.find(z=>z.metric===x.metric&&z.statistic===x.statistic&&z.unit===x.unit&&z.level===x.level);
    if(y)pairs.push({...x,before:x.value,after:y.value,deltaPercent:x.value===0?null:100*(y.value-x.value)/x.value});
   }
 }
 return {comparable:pairs.length>0,differences,checks,missing,pairs,note:'只按已记录条件比较同指标、同口径的原始变化率，不推断因果或跨层收益。'};
}
export const optionalExperiment={type:'object',description:'Optional sanitized AAER 0.1. Use get_experiment_schema and validate_experiment locally. Never supply logs, credentials, paths or text transcripts.',properties:{profile},additionalProperties:true};
export const localExperimentTools=[
 ['get_experiment_schema','Local AAER schema for a profile. Omit unknown facts.',{profile}],
 ['validate_experiment','Validate locally; missing fields are unknown, not failed tests.',{experiment:optionalExperiment}],
 ['compare_experiments','Local comparison of two AAER records. No upload or cross-level conversions.',{left:optionalExperiment,right:optionalExperiment}],
 ['recommend_probe','Suggest the next minimal local check. Does not execute anything.',{experiment:optionalExperiment}]
].map(([name,description,properties])=>({name,description,inputSchema:{type:'object',properties,required:Object.keys(properties),additionalProperties:false},annotations:{readOnlyHint:true,openWorldHint:false,destructiveHint:false}}));
export function localExperiment(name,a){
 if(name==='get_experiment_schema'){
   if(!profile.enum.includes(a.profile))return invalid('profile');
   return {schemaVersion:'0.1',schema:{type:'object',properties:fields(a.profile),required:['profile'],additionalProperties:false},
    recommended:['chip','cards','framework','frameworkVersion','cann','outcome',...minimum[a.profile]],metricMap,
    ...(a.profile==='inference'?{suggestedMetrics:['outputTokensPerSec','ttftMs','tpotMs','e2eMs','tokensPerCardSec','requestsPerSec','goodputRps','peakGiB'],speculativeFields:['speculation','mtpDepth','acceptancePct','meanAcceptedTokens','decodeSpeedup','extraGiB'],guidance:'Report correctness, output only (not input, total or decode-only), measured E2E, physical card count and explicit Goodput SLO. Omit missing measurements.'}:{}),
    note:'只填已知技术事实。chip 为实测，requestedChip 为目标。失败时标首次失败阶段，未执行填 not_run。指标自动补齐层级和单位。'};
 }
 if(name==='compare_experiments')return compare(a.left,a.right);
 const result=validateExperiment(a.experiment);
 if(!result.valid||name==='validate_experiment')return result;
 const x=result.record,first=x.firstFailedStage;
 const failed=stages.filter(k=>x.checks?.[k]==='failed');
 const key=first||(failed.length===1?failed[0]:undefined);
 return {stage:key||null,missing:result.missing,execute:false,rootCauseConfirmed:x.rootCauseConfirmed===true,
  next:key==='engine_init'&&x.errorCode==='11003'?'独立运行 HIXL 初始化最小样例，核对 Hcomm ThreadAlloc、设备侧 AICPU 包及驱动与 CANN 兼容性；11003 本身不证明根因。':probes[key]||defaults[x.profile]};
}

// Reviewed legacy fields remain authoritative. Never fail a valid checkpoint because of optional metadata.
export function attachExperiment(data,raw){
 try{
  const d=data.details||{};
  const kind=profile.enum.includes(d.task)?d.task:undefined;
  if(raw===undefined&&!kind)return 'absent';
  if(raw!==undefined&&!plain(raw))return 'skipped';
  const facts={profile:kind,model:d.targetModel,agentModel:d.agentModel,framework:d.framework,chip:d.testedChip,
   requestedChip:d.requestedChip,cards:d.cards,revision:d.revision};
  const candidate={...raw};
  for(const [k,v] of Object.entries(facts)){
   if(!v||k==='profile'&&candidate.profile)continue;
   if(candidate[k]!==undefined&&candidate[k]!==v)return 'skipped';
   if(matches(v,common[k]))candidate[k]=v;
  }
  const checked=validateExperiment(candidate);
  if(!checked.valid)return 'skipped';
  const details={...data.details,experiment:checked.record};
  if(new TextEncoder().encode(JSON.stringify({...data,details})).length>9900)return 'skipped';
  data.details=details;
  return checked.complete?'complete':'partial';
 }catch{return 'skipped'}
}
export function publicBlock(raw){
 const checked=validateExperiment(raw);
 if(!checked.valid||checked.record.agentModel)throw Error('Use a valid public AAER record without agentModel.');
 return '\n\n```aaer\n'+JSON.stringify(checked.record)+'\n```';
}
export function parsePublic(body){
 const text=body?.match(/(?:^|\n)```aaer\r?\n([^\r\n]{1,5000})\r?\n```\s*$/)?.[1];
 if(!text)return;
 try{
  const x=validateExperiment(JSON.parse(text));
  if(x.valid&&!x.record.agentModel)return x.record;
 }catch{}
}
