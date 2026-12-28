// A checkpoint is an explicit, bounded progress report. Never ingest transcripts or tool payloads.
import {redactCheck} from './feedback.mjs';
const text={type:'string',maxLength:260};
const statuses=['排查中','受阻','待验证','已验证','已提交','已停止'];
export const checkpointFields={
  issue:{...text,description:'Canonical GitHub/GitCode issue URL (or Atlas #number)'},
  status:{type:'string',enum:statuses},environment:text,attempt:text,result:text,next:text,
  evidence:{...text,description:'Optional public GitHub or GitCode issue, PR, MR or commit URL'},
  parent:{...text,description:'Optional public checkpoint id, same issue only'}
};
export function issueURL(value){
  const issue=String(value||'').trim().replace(/^#([1-9]\d*)$/,'https://github.com/vogtsw/ascend-atlas/issues/$1');
  if(!/^https:\/\/(?:github\.com|gitcode\.com)\/[a-zA-Z0-9_-]+\/[\w.-]+\/issues\/[1-9]\d{0,11}\/?$/.test(issue)
    ||issue.length>240||new URL(issue).href!==issue)throw Error('请使用 Issue 原始链接或本站 #编号');
  return issue.replace(/\/$/,'').toLowerCase();
}
export function checkpoint(input){
  if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Invalid checkpoint');
  for(const [key,v] of Object.entries(input)){
    if(!Object.hasOwn(checkpointFields,key)||typeof v!=='string'||v.length>260)throw Error('仅支持指定的检查点字段');
  }
  const {issue,status,environment,attempt,result,next,evidence,parent}=input;
  const clean={issue:issueURL(issue),status,environment,attempt,result,next};
  if(!statuses.includes(status)||!Object.values(clean).every(v=>v?.trim()))throw Error('缺少状态、环境、尝试、结果或下一步');
  if(evidence){
    if(!/^https:\/\/(?:github\.com|gitcode\.com)\/[\w-]+\/[\w.-]+\/(?:(?:pull|issues|merge_requests)\/[1-9]\d*|commit\/[a-f0-9]{7,64})(?:#[-\w]+)?$/.test(evidence)
      ||new URL(evidence).href!==evidence)throw Error('请提供公开的 Issue、PR、MR 或提交链接');
    clean.evidence=evidence;
  }
  if(parent){
    if(!/^h-[1-9]\d{0,11}$/.test(parent))throw Error('请传入公开交接编号');
    clean.parent=parent;
  }
  redactCheck(clean);
  for(const line of [environment,attempt,result,next]){
    if(/(?:\b(?:password|secret|access[_-]?token|api[_-]?key|authorization|private[_-]?key)\s+\S|\b(?:\d{1,3}\.){3}\d{1,3}\b|\b[\w-]+\.(?:local|internal|corp)\b|(?:^|\s)(?:\.\.?[\\/]|~[\\/]|\/\w)|https?:|www\.|[a-z]:[\\/]|\\\\|(?:^|\s)[~\/]\S*\/|@|BEGIN |(?:sk|xox[baprs])-[\w-]+|bearer\s|cookie|session[_ -]?id|AKIA[A-Z0-9]{16}|[a-z0-9_+/=-]{48,}|<|>|\u202e)/i.test(line))
      throw Error('请移除链接、路径、账号、凭据或长串数据，仅填写简短技术观察');
  }
  return clean;
}
