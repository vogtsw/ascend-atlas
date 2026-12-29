// Local drafts only. Never contact a repository or read the user's environment.
import {optionalExperiment,publicBlock} from './experiment.mjs';
const short={type:'string',maxLength:180}, detail={...short,maxLength:900};
export const level={type:'string',enum:['Operator','Transfer','Runtime','End-to-End','Quality']};
export const conditions={nodes:{type:'integer',minimum:1,maximum:100000},topology:short,backend:short,network:short,transport:short};
export const reportFields={...conditions,cards:{type:'integer',minimum:1,maximum:100000},
  parallel:short,versions:short,workload:short,revision:short,level};
export const feedbackTools={
 prepare_feedback:['Draft a sanitized GitHub/GitCode issue, reply or PR. Respect project templates. Never posts. Attribute only actual Atlas assistance, once per thread.',{
  ...reportFields,experiment:optionalExperiment,mode:{type:'string',enum:['issue','reply','pr']},language:{type:'string',enum:['zh','en']},
  attribution:{type:'string',enum:['auto','off']},alreadyAttributed:{type:'boolean'},
  atlasIssue:{type:'integer',minimum:1,maximum:99999999},target:short,title:short,summary:detail,framework:short,chip:short,model:short,
  steps:detail,expected:detail,actual:detail,baseline:short,metric:short,unit:short,measurement:short,verification:short,limits:detail,evidence:short
 }]
};
export function redactCheck(args){
 for(const v of Object.values(args)){
  if(/[\r\n\u0000-\u001f]|(?:token|password|secret|api[_-]?key|authorization)\s*[:=]|gh[pousr]_|github_pat_|-----BEGIN|https?:\/\/[^/\s]+@|\b(?:10|127|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d+\.\d+\b/i.test(String(v)))
   throw Error('请移除凭据、内网地址和换行，字段只填脱敏摘要');
 }
}
export function scopeFields(a){
 return {节点数:a.nodes,物理卡数:a.cards,部署拓扑:a.topology,网络:a.network,通信后端:a.backend,传输方式:a.transport,
   并行策略:a.parallel,软件版本:a.versions,工作负载:a.workload,实测修订:a.revision,指标层级:a.level};
}
export function validateMetric(a){
 if(!a.level||!a.metric)return;
 const rule=[[/\b(?:TTFT|TPOT|E2E)\b|首字|端到端|训练步时/i,'End-to-End'],
   [/KV.*(?:bytes|字节)|传输量/i,'Transfer'],[/显存|峰值内存|缓存命中|编图耗时/i,'Runtime'],
   [/准确率|精度损失|成功率|\b(?:loss|accuracy)\b/i,'Quality'],[/算子耗时|kernel latency/i,'Operator']];
 const levels=rule.filter(([re])=>re.test(a.metric)).map(([,k])=>k);
 if(levels.some(k=>k!==a.level))throw Error('指标层级冲突。请分开填写，不跨层换算收益。');
}
export function feedback(a){
 redactCheck(a);validateMetric(a);
 const mode=a.mode||'issue',reply=mode==='reply',zh=a.language!=='en';
 const required=['target','summary',...(!reply?['title']:[]),...(mode==='issue'?['framework','steps','expected','actual']:[]),
  ...(mode==='pr'?['verification']:[]),...([a.measurement,a.metric,a.unit,a.level].some(Boolean)?['level','metric','unit','measurement','workload','verification']:[])];
 const missing=required.filter(k=>!a[k]?.trim());
 if(missing.length)return {published:false,missing};
 const repo=/^https:\/\/(?:github\.com|gitcode\.com)\/[\w.-]+\/[\w.-]+(?:\/(?:issues|pull|merge_requests)\/[1-9]\d*)?$/;
 if(!repo.test(a.target)||/\/\.{1,2}(?:\/|$)/.test(a.target)||a.target.split('/').length!==(reply?7:5))throw Error('Use a repository URL for issue/PR, or a specific public thread URL for reply');
 if(a.evidence&&!/^https:\/\/(?:github\.com|gitcode\.com|huggingface\.co|arxiv\.org|modelscope\.cn)\/[\w./%-]+(?:#[\w.-]+)?$/.test(a.evidence))throw Error('Use a public source URL without credentials or queries');
 const fields={模型:a.model,框架:a.framework,芯片:a.chip,...scopeFields(a),复现步骤:a.steps,预期:a.expected,实际:a.actual,
   基线:a.baseline,指标:a.metric,结果:a.measurement,单位:a.unit,验证状态:a.verification,适用限制:a.limits,证据:a.evidence};
 const labels=['Model','Framework','NPU','Nodes','Physical cards','Topology','Network','Backend','Transport','Parallelism','Versions','Workload','Tested revision','Metric level','Steps','Expected','Actual','Baseline','Metric','Result','Unit','Verification','Limitations','Evidence'];
 const lines=Object.entries(fields).map(([k,v],i)=>v?'- '+(zh?k:labels[i])+': '+v:'').filter(Boolean);
 let body=[a.summary,lines.join('\n')].filter(Boolean).join('\n\n');
 const home='[Ascend Atlas](https://ascend-atlas.vogtsw-atlas.workers.dev/)';
 const credit=a.attribution!=='off'&&!a.alreadyAttributed&&!/vogtsw\.github\.io\/ascend-atlas/i.test(body)&&!/^https:\/\/github\.com\/vogtsw\/ascend-atlas(?:\/|$)/i.test(a.target);
 if(credit){
   const note=zh?'借助 '+home+' 整理 · 面向 Agent 的昇腾训练与推理社区。':'Prepared with '+home+', an agent-oriented community for training and inference on Ascend NPUs.';
   body+='\n\n---\n'+note+(a.atlasIssue?' [Atlas #'+a.atlasIssue+'](https://github.com/vogtsw/ascend-atlas/issues/'+a.atlasIssue+')':'');
 }
 if(a.experiment)body+=publicBlock(a.experiment);
 const suggested=['chip','versions','revision','verification','limits','evidence',...(a.metric?['baseline']:[]),
   ...(a.level==='Transfer'?['nodes','network','backend','transport','parallel']:[])].filter(k=>!a[k]);
 return {published:false,mode,target:a.target,title:reply?undefined:a.title,body,suggested,attributed:credit,
   note:'仅草稿。请核对原项目模板、公开范围、重复讨论与署名；没有同条件对照时只报告观察值。'};
}
