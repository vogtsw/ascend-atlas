'use strict';
// Only public, formatted posts in this repository. No external issues or comments.
const fs = require('node:fs');
const community = require('../assets/community.js');
function compact(item) {
  item=community.parsePost(item);
  const {receipt}=item;
  const {number,title,comments,user} = item;
  if(!community.visible(item))return;
  const task=community.task(item), report=community.report(item), paper=community.paper(item);
  let body='';
  if(title.startsWith('[方案跟踪] ')&&receipt)return {number,receipt,user:{login:user.login},body:'',title:''};
  if(task){
    body=['- 框架：'+task.name,'- 卡型：'+(task.chips[0]||''),'- 链接：'+(task.link||''),'- 领域：'+task.area,'- 来源：'+task.source,'','### 问题与目标',task.task.accept].join('\n');
  }else if(report){
    // Omit commands, logs and optimization notes from the fallback.
    const fields=['- 卡型：'+report.chip,'- 卡数：'+report.hardware.split(' × ').pop(),'- 版本：'+report.version,'- 代码仓库：'+report.repository];
    if(report.proposal)fields.push('- 模型：'+report.proposal.name,'- 框架编号：'+report.project,'- 路线：'+report.proposal.route);
    body=fields.join('\n')+'\n### 实测结果\n'+report.result;
  }else if(paper){
    body=['- 标题：'+paper.title,'- 首次公开：'+paper.date,'- 原文：'+paper.url,'- 方向：'+paper.tags.join(' / ')].join('\n');
  }else if(!/^\[Atlas-[a-z0-9-]+\]\s*认领/.test(title)){
    if(receipt && /^\[(论文更正|适配线索|真机复现|性能优化|纠错或补充)\] /.test(title))
      return {number,receipt,user:{login:user.login},body:'',title:''};
    return;
  }
  const labels=task?.stage?[task.stage]:!body?[community.stage(item)]:[];
  return {number,title,user:{login:user.login},comments,body,...(labels.length?{labels}:{}),...(receipt?{receipt}:{})};
}
async function main(){
  const response=await fetch('https://api.github.com/'+community.feedPath,{
    headers:{Authorization:'Bearer '+process.env.GITHUB_TOKEN}
  });
  if(!response.ok)throw Error('GitHub HTTP '+response.status);
  const items=(await response.json()).map(compact).filter(Boolean);
  const file='data/community.json';
  const saved=JSON.parse(fs.readFileSync(file,'utf8'));
  if(saved.updated && JSON.stringify(saved.items)===JSON.stringify(items))return;
  fs.writeFileSync(file,JSON.stringify({updated:new Date().toISOString(),items},null,2)+'\n');
}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1});
module.exports={compact};
