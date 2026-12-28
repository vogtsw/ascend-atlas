'use strict';
// Live data is kept in memory. Never treat a public Issue as a reviewed receipt.
const community = (() => {
  const catalog = typeof window==='undefined' ? require('../data/atlas.json') : window.ATLAS;
  const {projects,models,receipts,pulls}=catalog;
  const find=id=>projects.find(p=>p.id===id);
  const atlas = 'vogtsw/ascend-atlas';
  const kinds=['适配需求','优化需求','复现需求'];
  const areas=['预训练','后训练','推理','算子','Agent','训练环境','其他'];
  const areaByGroup={'Agent RL':'Agent','推理服务':'推理','训练微调':'训练环境','算子开发':'算子','环境与调度':'训练环境'};
  const areaFor=id=>areaByGroup[find(id)?.group]||'其他';
  function stage(item){
    const labels=(item.labels||[]).map(l=>l.name||l);
    if(labels.includes('已完成'))return '已完成';
    if(item.assignees?.length||labels.includes('进行中')||/^\[Atlas-[a-z0-9-]+\]\s*认领/.test(item.title))return '进行中';
    return '待认领';
  }
  function visible(item){
    if(item.pull_request||!valid(item))return false;
    if(item.title.startsWith('[社区提问:')&&resolved(item))return true;
    return item.state!=='closed'||(stage(item)==='已完成'&&/^\[(?:适配需求|复现需求|优化需求|社区任务|Atlas-)/.test(item.title));
  }
  function resolved(item){
    return (item.labels||[]).some(l=>['已解决','已完成'].includes(l.name||l));
  }
  const feedPath='repos/'+atlas+'/issues?state=all&sort=updated&direction=desc&per_page=100';
  // A public, random receipt distinguishes two posts with the same title.
  // GitHub renders the rest of the Markdown without showing the marker.
  function draftLink(title,body){
    const receipt=crypto.randomUUID();
    const text=body+'\n\n<!-- atlas-post:'+receipt+' -->';
    const url='https://github.com/'+atlas+'/issues/new?';
    const link=url+new URLSearchParams({title,body:text});
    const long=link.length>7500;
    return {receipt,text,long,link:long?url+new URLSearchParams({title}):link};
  }
  function parsePost(item){
    const body=item.body||'';
    const marker=/\r?\n\r?\n<!-- atlas-post:([a-f0-9-]{36}) -->\s*$/.exec(body);
    return marker?{...item,receipt:marker[1],body:body.slice(0,marker.index)}:item;
  }
  const sources = {'vllm-project/vllm-ascend':'vllm', 'verl-project/verl-ascend-recipe':'verl'};
  async function get(path) {
    const res = await fetch('https://api.github.com/' + path, {
      credentials:'omit', signal:AbortSignal.timeout(10000)
    });
    if (!res.ok) throw Error('GitHub ' + res.status);
    return res.json();
  }
  function valid(item) {
    return Number.isSafeInteger(item.number) && item.number > 0 &&
      /^[a-zA-Z0-9-]+$/.test(item.user?.login || '') && item.user.type !== 'Bot';
  }
  function repository(link) {
    try {
      const u = new URL(link);
      return u.protocol === 'https:' && !u.username && !u.password &&
        !/[\s\\<>"]/.test(link) && u.pathname.split('/').filter(Boolean).length >= 2;
    } catch { return false; }
  }
  function taskSource(link) {
    if (!repository(link)) return;
    const {host,pathname}=new URL(link);
    if (host==='github.com') return 'GitHub';
    if (host==='gitcode.com') return 'GitCode';
    if (['modelscope.cn','www.modelscope.cn'].includes(host) &&
        /^\/(models|datasets|studios)\/[\w.-]+\/[\w.-]+\/feedback\/issueDetail\/[1-9]\d*\/?$/.test(pathname)) return '魔搭 ModelScope';
    if (host==='huggingface.co' && /^\/[\w.-]+\/[\w.-]+(?:\/discussions\/[1-9]\d*)?\/?$/.test(pathname)) return 'Hugging Face';
  }
  function field(body,key) {
    return body.split('\n').find(line=>line.startsWith('- '+key+'：'))?.slice(key.length+3).trim();
  }
  function task(item) {
    if (!visible(item)) return;
    const match=/^\[(社区任务|社区提问|适配需求|复现需求|优化需求):([a-z0-9-]+)\]\s*(.+)$/.exec(item.title);
    if (!match) return;
    const [,prefix,id,title]=match, body=(item.body||'').replace(/\r/g,'');
    const header=body.split('\n### 问题与目标\n')[0];
    const kind=prefix==='社区任务'?'待分类需求':prefix;
    const area=field(header,'领域');
    const project=find(id), name=project?.name||field(header,'框架');
    const link=field(header,'链接'), chip=field(header,'卡型');
    const description=body.split('\n### 问题与目标\n')[1]?.trim();
    if ((!project && id!=='other') || !name || !description || (link && !taskSource(link))) return;
    const question=kind==='社区提问';
    const source=!question&&link&&field(header,'来源')==='开源项目需求'?'开源项目需求':'社区发布';
    return {id,name:name.slice(0,70),group:project?.group||'其他',chips:chip?[chip.slice(0,40)]:[],
      area:areas.includes(area)?area:areaFor(id),source,stage:question?(resolved(item)?'已解决':''):stage(item),
      issue:item.number, by:item.user.login, link, comments:Number.isSafeInteger(item.comments)?item.comments:0, task:{kind,title:title.slice(0,120),accept:description.slice(0,350)}};
  }
  // Canonical IDs make an arXiv PDF and its versioned abstract one submission.
  function paperURL(link){
    if(typeof link!=='string'||link.length>400||/[\s\\<>"]/.test(link))return;
    let u;
    try{u=new URL(link)}catch{return}
    if(u.protocol!=='https:'||u.username||u.password||u.port)return;
    if(['arxiv.org','www.arxiv.org'].includes(u.hostname)){
      const match=/^\/(?:abs|pdf|html)\/(\d{4}\.\d{4,5})(?:v\d+)?(?:\.pdf)?\/?$/.exec(u.pathname);
      if(match)return 'https://arxiv.org/abs/'+match[1];
    }
    if(u.hostname==='openreview.net'&&['/forum','/pdf'].includes(u.pathname)&&/^[\w-]+$/.test(u.searchParams.get('id')||''))
      return 'https://openreview.net/forum?id='+u.searchParams.get('id');
    if(u.hostname==='doi.org'&&/^\/10\.\d{4,9}\/.+/.test(u.pathname))return 'https://doi.org'+u.pathname.toLowerCase();
  }
  function checkPaper({title,date,url,tags}){
    url=paperURL(url);
    if(!url)throw Error('请填写 arXiv、OpenReview 或 DOI 的 HTTPS 原文链接');
    if(!title||title.length>300||/[\r\n]/.test(title))throw Error('请填写论文标题');
    const time=Date.parse(date);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(time)||new Date(time).toISOString().slice(0,10)!==date||date>new Date(Date.now()+8*3600000).toISOString().slice(0,10))
      throw Error('请选择有效的首次公开日期');
    if(!Array.isArray(tags)||!tags.length||!tags.every(t=>catalog.paperTags.includes(t)))throw Error('请至少选择一个研究方向');
    return {title,date,url,tags:[...new Set(tags)]};
  }
  function paper(item){
    if(!valid(item)||item.pull_request||!item.title?.startsWith('[论文投稿] '))return;
    const body=(item.body||'').replace(/\r/g,'');
    try{
      const row=checkPaper({title:field(body,'标题'),date:field(body,'首次公开'),url:field(body,'原文'),tags:field(body,'方向')?.split(' / ')});
      return {...row,issue:item.number};
    }catch{return}
  }
  function submission(input) {
    const text=(key,max,required=true,multi=false)=>{
      const value=String(input[key]??'').trim();
      if ((required&&!value) || value.length>max || (!multi&&/[\r\n]/.test(value))) throw Error('请检查字段：'+key);
      return value;
    };
    if(input.type==='paper'){
      const r=checkPaper({title:text('title',300),url:text('url',400),date:text('date',10),tags:input.tags});
      const old=text('original',400,false);
      if(old&&!catalog.papers.some(p=>p.url===old))throw Error('请选择需要更正的原记录');
      if(!old&&catalog.papers.some(p=>p.url===r.url))throw Error('该论文已收录，请选择更正已有论文');
      const lines=['- 标题：'+r.title,'- 首次公开：'+r.date,'- 原文：'+r.url,'- 方向：'+r.tags.join(' / ')];
      if(old)lines.push('- 原记录：'+old);
      return {title:(old?'[论文更正] ':'[论文投稿] ')+r.title.slice(0,160),body:lines.join('\n')};
    }
    if(input.type==='task'||input.type==='question'){
      const id=text('project',80), p=find(id);
      if (!p && id!=='other') throw Error('请检查框架编号');
      const name=p?.name||text('framework',70);
      const link=text('link',350,false);
      if(link&&!taskSource(link))throw Error('请使用 GitHub、GitCode、Hugging Face 模型卡或讨论或魔搭社区讨论详情的 HTTPS 链接');
      const question=input.type==='question',kind=question?'社区提问':input.kind;
      if(!question&&!kinds.includes(kind))throw Error('请选择适配需求、优化需求或复现需求');
      const area=input.area||areaFor(id);
      if(!areas.includes(area))throw Error('请选择领域');
      const source=question?'社区发布':input.source||'社区发布';
      if(!['社区发布','开源项目需求'].includes(source))throw Error('请选择需求来源');
      if(source==='开源项目需求'&&!link)throw Error('请附开源项目的原始需求链接');
      return {title:'['+kind+':'+id+'] '+text('title',100),
        body:['- 框架：'+name,'- 卡型：'+text('chip',40,false),'- 链接：'+link,'- 领域：'+area,'- 来源：'+source,'','### 问题与目标',text('description',1200,true,true)].join('\n')};
    }
    if (input.type!=='run') throw Error('type 应为 run、task、question 或 paper');
    let model=models.find(m=>m.id===input.config);
    if(input.config==='new'){
      const project=find(input.project);
      if(!project||!['推理服务','训练微调','Agent RL'].includes(project.group))throw Error('请选择训练或推理框架');
      model={id:'new',project:project.id,name:text('name',90),route:text('route',90)};
    }
    if(!model)throw Error('请检查配置编号 config');
    const data={chip:text('chip',40),count:text('count',5),repository:text('repository',350),
      version:text('version',160),command:text('command',500,true,true),result:text('result',500,true,true),notes:text('notes',350,false,true)};
    if(!repository(data.repository)||!/^[1-9]\d{0,4}$/.test(data.count))throw Error('请检查 HTTPS 仓库链接和卡数');
    return draft(model,data);
  }
  function draft(model, data) {
    const title = '[模型实测:' + model.id + '] ' + model.name + ' · ' + data.chip + ' × ' + data.count;
    const body = [
      '- 模型：' + model.name,
      '- 框架：' + find(model.project).name,
      '- 路线：' + model.route,
      model.url?'- 配置依据：' + model.url:'- 框架编号：' + model.project,
      '- 代码仓库：' + data.repository,
      '- 卡型：' + data.chip,
      '- 卡数：' + data.count,
      '- 版本：' + data.version,
      '', '### 复现条件与命令', data.command,
      '', '### 实测结果', data.result,
      '', '### 优化方向与证据', data.notes || '暂无'
    ].join('\n');
    return {title,body};
  }
  function report(item) {
    if (item.pull_request || !valid(item) || receipts.some(r=>r.issue===item.number)) return;
    const config = /^\[模型实测:([a-z0-9-]+)\]/.exec(item.title)?.[1];
    let model = models.find(m=>m.id===config);
    if (!model && config!=='new') return;
    const body = (item.body || '').replace(/\r/g,'');
    const field = key => body.split('\n').find(line=>line.startsWith('- '+key+'：'))?.slice(key.length+3).trim();
    const chip = field('卡型'), count = field('卡数'), code = field('代码仓库');
    if(config==='new'){
      const project=find(field('框架编号')),name=field('模型'),route=field('路线');
      if(!project||!['推理服务','训练微调','Agent RL'].includes(project.group)||!name||!route||name.length>90||route.length>90)return;
      model={id:'report-'+item.number,project:project.id,name,route,chips:[],url:code,status:'社区自报'};
    }
    const result = body.split('\n### 实测结果\n')[1]?.split('\n### ')[0].trim();
    if (!chip || chip.length>40 || !/^[1-9]\d{0,4}$/.test(count) ||
        !repository(code) || !result || !field('版本')) return;
    return {config:model.id, proposal:config==='new'?model:null, project:model.project, by:item.user.login, chip, hardware:chip+' × '+count,
      repository:code, version:field('版本').slice(0,160), result:result.slice(0,500),
      url:'https://github.com/'+atlas+'/issues/'+item.number, issue:item.number, pending:true};
  }
  async function issues() {
    try{
      const items=await get(feedPath);
      return {items:items.filter(visible).map(parsePost)};
    }catch{
      const response=await fetch('data/community.json',{cache:'no-cache',signal:AbortSignal.timeout(8000)});
      if(!response.ok)throw Error('snapshot unavailable');
      const {items,updated}=await response.json();
      if(!updated || !Array.isArray(items))throw Error('snapshot not ready');
      return {items:items.filter(valid).map(parsePost),updated};
    }
  }
  function pull(item, slug, project) {
    if (!valid(item) || !item.title || !item.updated_at) return;
    const merged = item.merged_at || item.pull_request?.merged_at;
    return {project, by:item.user.login, title:item.title, date:item.updated_at.slice(0,10),
      stage:merged?'merged':item.state==='closed'?'closed':item.draft?'draft':'open',
      url:'https://github.com/'+slug+'/pull/'+item.number};
  }
  async function progress() {
    const queries = Object.entries(sources).map(async ([slug,project])=>{
      const data = await get('search/issues?q=is:pr+repo:'+slug+'&sort=updated&order=desc&per_page=20');
      return data.items.map(item=>pull(item,slug,project)).filter(Boolean);
    });
    // Individual lookups take precedence over the search index, even for older PRs.
    for (const r of pulls.filter(p=>['open','draft'].includes(p.stage))) {
      const [,slug,id] = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)$/.exec(r.url);
      queries.push(get('repos/'+slug+'/pulls/'+id).then(item=>[pull(item,slug,r.project)].filter(Boolean)));
    }
    const answers = await Promise.allSettled(queries);
    const rows = answers.flatMap(a=>a.status==='fulfilled'?a.value:[]);
    if (!rows.length) throw Error('No updates');
    return {rows, partial:answers.some(a=>a.status==='rejected')};
  }
  return {issues, report, repository, submission, task, taskSource, paper, progress, draftLink, parsePost,
    kinds,areas,areaFor,stage,visible,feedPath};
})();
if(typeof module!=='undefined')module.exports=community;
