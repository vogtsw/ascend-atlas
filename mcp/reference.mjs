// Same format for browser previews and MCP drafts. No network or publishing.
import {redactCheck,scopeFields,validateMetric} from './feedback.mjs';
export function referenceDraft(input,records){
  redactCheck(input);validateMetric(input);
  const row=input.id&&records.find(r=>r.id===input.id);
  if(input.id&&!row)throw Error('未找到关联方案');
  const v={};
  for(const key of ['framework','model','category','chip','source','setup','metric','unit','value','notes']){
    const raw=String(input[key]??row?.[key]??'').trim();
    if(/[\r\n]|(?:token|password|secret|api[_-]?key)\s*[:=]|gh[pousr]_|github_pat_|-----BEGIN/i.test(raw))throw Error('请移除换行或敏感内容');
    if(raw.length>({framework:70,model:90,chip:40,metric:60,unit:30}[key]||350))throw Error('请缩短字段：'+key);
    v[key]=raw;
  }
  const missing=Object.keys(v).filter(k=>!v[k]&&!['model','notes'].includes(k));
  if(missing.length)return {published:false,missing};
  if(!/^https:\/\/(?:github\.com|gitcode\.com|huggingface\.co|(?:www\.)?modelscope\.cn|arxiv\.org|(?:www\.)?hiascend\.com)\/[\w./%~-]+(?:#[-\w.]+)?$/.test(v.source)||
    /\/(?:\.|\.\.)(?:\/|$)/.test(v.source))throw Error('请填写公开原文 HTTPS 链接，不带查询参数');
  if(!['问题修复','训练优化','推理优化','算子优化'].includes(v.category))throw Error('请选择方向');
  if(!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(v.value)||!Number.isFinite(Number(v.value)))throw Error('参考值应为有限数值，单位请单独填写');
  const title='[方案跟踪] '+[v.model||v.framework,v.metric,'公开基线'].join(' · ');
  const body=Object.entries({来源类型:'公开基线',关联方案:row?.id,方案链接:v.source,方向:v.category,框架:v.framework,模型:v.model,
    卡型:v.chip,测试条件:v.setup,指标:v.metric,参考值:v.value,单位:v.unit,限制:v.notes,...scopeFields(input)}).filter(([,v])=>v!==undefined)
    .map(([k,val])=>'- '+k+'：'+(val||'')).join('\n')+'\n\n公开资料引用，未在本站独立复测。';
  const base='https://github.com/vogtsw/ascend-atlas/issues/new?';
  const link=base+new URLSearchParams({title,body});
  return {published:false,title,body,long:link.length>7500,url:link.length>7500?base+new URLSearchParams({title}):link};
}
