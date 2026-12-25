'use strict';
const {projects, models, pulls, date, receipts} = window.ATLAS;
const repo = "https://github.com/vogtsw/ascend-atlas";
const $ = s => document.querySelector(s);
const all = s => [...document.querySelectorAll(s)];
const icons = {
  github:'<path fill="currentColor" stroke="none" d="M12 .7a11.6 11.6 0 0 0-3.7 22.6c.6.1.8-.3.8-.6v-2.2c-3.3.7-4-1.4-4-1.4-.5-1.4-1.3-1.7-1.3-1.7-1.1-.7.1-.7.1-.7 1.2.1 1.9 1.2 1.9 1.2 1 1.8 2.7 1.3 3.4.9.1-.8.4-1.3.8-1.5-2.7-.3-5.4-1.3-5.4-5.9 0-1.3.4-2.4 1.2-3.2-.1-.3-.5-1.6.1-3.2 0 0 1-.3 3.3 1.2a11 11 0 0 1 6 0c2.3-1.5 3.2-1.2 3.2-1.2.7 1.6.3 2.9.2 3.2.8.8 1.2 1.9 1.2 3.2 0 4.6-2.8 5.6-5.4 5.9.4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A11.6 11.6 0 0 0 12 .7Z"/>',
  plus:'M12 5v14M5 12h14', search:'M17 10.5A7 7 0 1 1 3 10.5a7 7 0 1 1 14 0ZM15 16l6 6',
  out:'M5 19 19 5M6 5h13v13', arrow:'M4 12h16m-6-6 6 6-6 6',
  grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  list:'M3 5h2m4 0h12M3 12h2m4 0h12M3 19h2m4 0h12',
  info:'M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0ZM12 11v6M12 7v.2',
  close:'M5 5l14 14M5 19 19 5', chip:'M5 5h14v14H5zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3M9 9h6v6H9z',
  copy:'M8 8h13v13H8zM4 16H3V3h13v1', down:'m6 9 6 6 6-6',
  link:'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2m3 6a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2'
};
function icon(k) {
  return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[k].startsWith('<') ? icons[k]:`<path d="${icons[k]}"/>`}</svg>`;
}
all('[data-i]').forEach(i => i.innerHTML=icon(i.dataset.i));
const esc = x => String(x ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uniq = a => [...new Set(a)];
const normalize = s => String(s).normalize('NFKC').toLowerCase().replace(/[\s._·/@+-]/g,'');
const ext = (url,label,cls='') => `<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)} ${icon('out')}</a>`;
const find = id => projects.find(p=>p.id===id);
const tasks=projects.filter(p=>p.task);
const statusNames={merged:'已合入',draft:'草案',closed:'关闭未合入',open:'评审中'};
const colors={'已适配':'green','上游支持':'green','已合入':'green','有配方':'blue','实验性':'amber','部分适配':'amber','待适配':'red','待验证':'gray','社区方案':'purple','草案':'gray','评审中':'amber','配套工具':'gray','待优化':'blue','已停维':'gray'};
const badge = text => `<span class="badge ${colors[text]||'gray'}">${esc(text)}</span>`;
const chipList = (chips,limit=10) => chips.length ? chips.slice(0,limit).map(c=>`<span class="tag">${esc(c)}</span>`).join('')+(chips.length>limit?`<span class="more" title="${esc(chips.slice(limit).join(' / '))}">+${chips.length-limit}</span>`:'') : '<small>型号未标注</small>';
const marks = {
 vllm:['#08758e','<path fill="#ffb42c" d="M2 7h9l6 11-5 10Z"/><path fill="#0ba9c4" d="M11 4h8l4 8-5 9Z"/><path fill="#096996" d="M24 4h7L18 30h-7Z"/>'],
 verl:['#6651cf','<path fill="#8072ed" d="m1 6 9 1 6 12L28 3l3 1L17 30h-4Z"/><path fill="#3b2ea8" d="m13 30 4-11L30 3l-7 16-6 11Z"/>'],
 sglang:['#3250a2','<path fill="#192947" d="M28 4H10L3 13l5 5h10l-4 4H4v6h15l10-11-5-5H13l2-2h13z"/><path d="M25 4h6v6h-6z" fill="#ff7138"/>'],
 pytorch:['#ed4924','<path d="M16 3 8 11a11 11 0 1 0 16 0" fill="none" stroke="#ee4827" stroke-width="4"/><circle cx="22" cy="5" r="2.6" fill="#ee4827"/>'],
 mindspeed:['#235dd5','<path fill="#2269ea" d="m1 26 9-20h6v12L25 6h6l-4 20h-6l2-10-8 10h-4V16L7 26Z"/>'],
 areal:['#09876d','<path fill="#179778" d="M2 28 13 4h6L8 28Z"/><path fill="#103c37" d="m19 9 11 19h-7l-7-13ZM11 28l3-7 4 7Z"/>'],
 skyrl:['#2675cc','<path fill="#4188f3" d="M2 21 27 3 18 30l-4-9Z"/><path fill="#1f539e" d="m14 21 13-18-17 16Z"/>'],
 triton:['#22272c','<path d="M4 5v9l12 5 12-5V5M16 4v25" fill="none" stroke="#242733" stroke-width="4"/>']
};
function mark(p) {
 const m=marks[p.id];
 const tint=['#265cbb','#5558ad','#25675b','#aa5427','#723c9c'][p.id.length%5];
 return `<span class="mark" aria-hidden="true">${m?`<svg viewBox="0 0 32 32">${m[1]}</svg>`:`<b style="color:${tint};background:${tint}0e">${esc(p.name.replace(/[^A-Za-z0-9]/g,'').slice(0,2))}</b>`}</span>`;
}
const pages={
 projects:['昇腾软件适配图谱','查找训练与推理框架的昇腾支持情况，发现值得一起解决的适配问题。','全部项目'],
 models:['模型适配矩阵','查模型支持与训练脚本，分享你的代码仓库、卡型和实测效果。','全部配置'],
 tasks:['共建任务','从一个可复现的小问题开始。先查现有进度，再到 GitHub 认领或补充证据。','全部任务'],
 people:['上游贡献者','从公开的 Pull Request 找到贡献者和代码变更。这里列出的是上游作者，并非本站成员名单。','全部 PR']
};
function renderStats(){
const stats=[['projects',projects.length,'收录项目'],['models',models.length,'模型配置'],['tasks',tasks.length,'共建任务'],['people',uniq(latest.map(r=>r.by)).length,'上游作者']];
$('#stats').innerHTML=stats.map(([key,n,text])=>`<a href="#${key}"><strong>${n}</strong>${text}</a>`).join('');
}
const has=(obj,k)=>Object.prototype.hasOwnProperty.call(obj,k);
let page='projects', state={}, view='grid';
try{if(localStorage.getItem('atlas-view')==='list')view='list'}catch{}
const params = s=>new URLSearchParams(Object.entries(s).filter(([,v])=>v)).toString();
function route(tab,filters={}) {
 const query=params(filters);return '#'+tab+(query?'?'+query:'');
}
function save(){history.replaceState(null,'',route(page,state))}
function readRoute() {
 const [key,query]=location.hash.slice(1).split('?');
 const previous=page;
 page=has(pages,key)?key:'projects';
 const values=new URLSearchParams(query);
 state=Object.fromEntries(['q','tab','status','chip','id'].map(k=>[k,(values.get(k)||'').slice(0,180)]));
 $('h1').textContent=pages[page][0]; $('#subtitle').textContent=pages[page][1];
 document.title=pages[page][0]+' · 昇图 Ascend Atlas';
 all('nav a').forEach(a=>a.toggleAttribute('aria-current',a.hash==='#'+page));
 $('#q').value=state.q;
 $('#q').placeholder=({projects:'搜索框架、模型、技术关键词或贡献者…',models:'搜索模型或算法，如 Qwen4、DeepSeek、GRPO…',tasks:'搜索项目、适配问题或验收条件…',people:'搜索上游作者、项目或 PR 编号…'})[page];
 renderFilters(); render();
 if(['models','people','tasks'].includes(page)&&!feed().message)syncFeed();
 if(find(state.id)) details(find(state.id)); else closePanel();
 if(page!==previous)window.scrollTo(0,0);
}
function select(k,placeholder,values){
 if(!values.includes(state[k]))state[k]='';
 return `<label class="select"><select aria-label="${placeholder}" data-filter="${k}">${['',...values].map(v=>`<option value="${esc(v)}" ${state[k]===v?'selected':''}>${esc(v||placeholder)}</option>`).join('')}</select>${icon('down')}</label>`;
}
const groups=uniq(projects.map(p=>p.group));
const chips=uniq([...projects,...models].flatMap(p=>p.chips)).sort((a,b)=>a.localeCompare(b,'en',{numeric:true}));
function renderFilters(){
 const list=page==='models'?models:projects;
 const statuses=uniq(list.map(p=>p.status));
 if(page==='models')statuses.unshift('有社区实测');
 $('#filters').innerHTML=(['projects','models'].includes(page)?select('status','全部状态',statuses):select('status','全部领域',groups))+
 (page==='people'?'':select('chip','全部硬件',chips.filter(c=>list.some(p=>p.chips.includes(c)))));
 $('#layout').hidden=!['projects','tasks'].includes(page);
}
function matches(words,...data){const txt=normalize(data.join(' '));return words.every(w=>txt.includes(w))}
let pending=[];
const records=m=>[...receipts,...pending].filter(r=>r.config===m.id&&(!state.chip||r.chip===state.chip));
const modelWords=m=>[m.name,m.route,m.status,m.chips,find(m.project).name,m.id,...records(m).flatMap(r=>[r.by,r.repository,r.hardware,r.result,r.version])];
const projectWords=p=>[p.name,p.alias,p.id,p.summary,p.detail,p.group,p.chips,p.status,p.task?.kind,p.task?.title,p.task?.accept];
const prWords=r=>[r.by,r.title,r.url.split('/').pop(),statusNames[r.stage],find(r.project).name];
const matchChip=item=>!state.chip||item.chips.includes(state.chip);
const byDate=(a,b)=>b.date.localeCompare(a.date);
let latest=[...pulls].sort(byDate);
renderStats();
function results(){
 const w=state.q.trim().split(/\s+/).map(normalize);
 const checkStatus=v=>!state.status||v===state.status;
 if(page==='people')return latest.filter(r=>checkStatus(find(r.project).group)&&matches(w,...prWords(r)));
 if(page==='models')return models.filter(m=>matchChip(m)&&(state.status==='有社区实测'?records(m).length:checkStatus(m.status))&&matches(w,...modelWords(m)));
 if(page==='tasks')return tasks.filter(p=>checkStatus(p.group)&&matchChip(p)&&matches(w,...projectWords(p)));
 return projects.filter(p=>checkStatus(p.status)&&matchChip(p)&&(
   matches(w,...projectWords(p))||
   models.some(m=>m.project===p.id&&matchChip(m)&&matches(w,...modelWords(m)))||
   latest.some(r=>r.project===p.id&&matches(w,...prWords(r)))||
   receipts.some(r=>r.project===p.id&&matches(w,r.by,r.result,r.hardware))));
}
const taskQuery=p=>repo+'/issues?q='+encodeURIComponent('is:issue in:title "Atlas-'+p.id+'"');
const issue=(title,body)=>repo+'/issues/new?'+new URLSearchParams({title,body}).toString();
function claim(p) {
 return issue(`[Atlas-${p.id}] 认领：${p.task.title}`,`项目：${p.name}\n目标：${p.task.title}\n验收：${p.task.accept}\n\n- [ ] 已查阅相关上游工作及本站认领记录\n- 硬件及软件版本：\n- 计划与时间：\n- 希望协作的部分：\n- 相关实现或 PR：`);
}
function projectCard(p){
 const n=pulls.filter(r=>r.project===p.id).length;
 return `<button class="card project" data-project="${p.id}">
 <span class="ctop">${mark(p)}<strong>${esc(p.name)}</strong>${badge(p.status)}</span>
 <span class="desc">${esc(p.summary)}</span>
 <span class="cfoot"><span class="category">${esc(p.group)}</span><span class="tags">${p.chips.length?chipList(p.chips,2):n?`<small>${n} 条上游 PR</small>`:''}</span>${icon('arrow')}</span>
 </button>`;
}
function taskCard(p) {
 return `<article class="card task"><div class="ctop">${mark(p)}<button data-project="${p.id}">${esc(p.name)}</button>${badge(p.task.kind)}</div>
 <h3>${esc(p.task.title)}</h3><p>${esc(p.task.accept)}</p>
 <div class="cfoot"><span data-claims="${p.id}">${ext(taskQuery(p),'查看认领')}</span>${ext(claim(p),'认领任务','accent')}</div></article>`;
}
const feeds={issues:{},prs:{}};
const feed=()=>page==='people'?feeds.prs:feeds.issues;
let openClaims=[];
async function syncFeed(){
 const f=feed();
 if(f.busy)return;
 f.busy=true;f.message='正在读取 GitHub…';renderActivity();
 try{
   let partial=false;
   if(f===feeds.prs){
     const data=await community.progress();
     partial=data.partial;
     const unique=new Map([...pulls,...(partial?latest:[]),...data.rows].map(r=>[r.url,r]));
     latest=[...unique.values()].sort(byDate);
     renderStats();
   }else{
     const issues=await community.issues();
     pending=issues.map(community.report).filter(Boolean);
     openClaims=issues.filter(i=>/^\[Atlas-[a-z0-9-]+\]\s*认领/.test(i.title));
   }
   f.message=(partial?'部分同步':'已同步')+' · '+new Date().toLocaleTimeString('zh-CN');
 }catch{
   f.message='GitHub 暂不可用，保留已有记录';
 }finally{
   f.busy=false;
   if(feed()===f)render();
 }
}
function renderActivity(){
 const el=$('#activity');
 el.hidden=page==='projects';
 if(el.hidden)return;
 const f=feed();
 const info={
  models:['社区实测','选择配置分享仓库和结果。自报待复核，独立复核后收录。',ext(repo+'/issues?q=is%3Aissue+%22模型实测%22+in%3Atitle','全部投稿')],
  people:['上游动态','核对快照中未关闭的 PR，并读取 vLLM-Ascend、verl-ascend-recipe 各最近更新的 20 条 PR。',ext(repo+'/pulls','本站 PR')],
  tasks:['任务认领','查看公开认领和讨论，进展请更新在原 Issue。',ext(repo+'/issues','本站 Issues')]
 }[page];
 el.innerHTML=`<div><strong>${info[0]}</strong> ${info[2]}<p>${info[1]}${page==='people'?'':'读取最近更新的 100 条开放 Issue / PR。'}</p></div>
 <div class="refresh"><small role="status">${esc(f.message)}</small><button class="outline" data-sync ${f.busy?'disabled':''}>刷新进展</button></div>`;
}
function displayClaims(){
 all('[data-claims]').forEach(el=>{
   const list=openClaims.filter(i=>i.title.startsWith('[Atlas-'+el.dataset.claims+']'));
   if(list.length)el.innerHTML=list.map(r=>ext(repo+'/issues/'+r.number,'@'+r.user.login+' #'+r.number)).join(' ');
 });
}
function recordRow(r){
 const host=new URL(r.repository).hostname;
 return `<div class="report">${badge(r.pending?'自报 · 待复核':'已复核')} <strong>${esc(r.hardware)}</strong> · ${ext(r.url,'@'+r.by+(r.pending?' #'+r.issue:' · 报告'))}
 · ${ext(r.repository,'代码仓库 · '+host)}<p>${esc(r.result)}</p>
 <small>${esc(r.version)}</small>${r.command?`<details><summary>复现命令</summary><pre>${esc(r.command)}</pre></details>`:''}</div>`;
}
function modelRows(items){
 return `<div class="matrix"><table><thead><tr><th>模型</th><th>框架</th><th>任务 / 路线</th><th>硬件</th><th>状态</th><th>依据</th><th>社区实测</th></tr></thead>
 <tbody>${items.map(m=>{
   const reports=records(m);
   return `<tr class="config"><td>${esc(m.name)}</td><td><button data-project="${m.project}">${esc(find(m.project).name)}</button></td><td>${esc(m.route)}</td><td>${chipList(m.chips)}</td><td>${badge(m.status)}</td><td>${ext(m.url,m.project==='verl'?'脚本':'文档')}</td>
   <td><button class="accent" data-run="${m.id}" aria-label="分享 ${esc(m.name)} ${esc(m.route)} ${esc(m.chips.join('/'))} 实测">＋ 分享实测</button></td></tr>
   ${reports.length?`<tr class="reports"><td colspan="7">${reports.map(recordRow).join('')}</td></tr>`:''}`;
 }).join('')}</tbody></table></div>`;
}
function prRow(r){
 const id=r.url.split('/').pop();
 return `<article class="pr"><div class="author"><span>${esc(r.by.slice(0,2))}</span>${ext('https://github.com/'+r.by,'@'+r.by)}</div>
 <div class="prtext"><button data-project="${r.project}">${esc(find(r.project).name)}</button> · #${esc(id)} <time>${esc(r.date)}</time>${ext(r.url,r.title)}</div>${badge(statusNames[r.stage])}</article>`;
}
function render(){
 const matchesAll=results();
 const tabKey=p=>({projects:p.group,models:find(p.project)?.name,tasks:p.task?.kind,people:statusNames[p.stage]})[page];
 const categories={projects:groups,models:uniq(models.map(m=>find(m.project).name)),tasks:['待适配','待优化','待验证'],people:Object.values(statusNames)}[page];
 if(!categories.includes(state.tab))state.tab='';
 const items=matchesAll.filter(p=>!state.tab||tabKey(p)===state.tab);
 const filtering=state.q||state.status||state.chip||state.tab;
 $('#tabs').innerHTML=['',...categories].map(t=>`<button aria-pressed="${t===state.tab}" data-tab="${esc(t)}">${esc(t||pages[page][2])} <span>${matchesAll.filter(p=>!t||tabKey(p)===t).length}</span></button>`).join('');
 all('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===view)));
 const note={projects:'按公开资料收录',models:'来源：vLLM-Ascend 与 verl 支持表 · 同一模型可有多条配置',tasks:'本站建议 · 认领前请先查 GitHub 进度，避免重复工作',people:'按公开 PR 记录展示 · '+uniq(items.map(r=>r.by)).length+' 位作者'}[page];
 const mCount=page==='projects'&&state.q.trim()?models.filter(m=>matchChip(m)&&matches(state.q.trim().split(/\s+/).map(normalize),...modelWords(m))).length:0;
 $('#summary').innerHTML=`<div>${filtering?`<span>匹配 <b>${items.length}</b> 项</span><button class="accent" data-reset>清除筛选</button>`:esc(note)}${mCount?`<a class="accent" href="${esc(route('models',{q:state.q,chip:state.chip}))}">查看 ${mCount} 条模型配置 →</a>`:''}</div><span>快照 ${date}</span>`;
 $('#content').className=items.length&&['projects','tasks'].includes(page)?view:'';
 $('#content').innerHTML=!items.length?`<div class="empty"><h3>没有找到匹配记录</h3><p>未收录不代表不支持。试试更少的关键词，或补充一条公开依据。</p><button data-reset class="outline">清除筛选</button> <button class="primary" data-submit="">提交适配</button></div>`:
 page==='models'?modelRows(items):page==='people'?`<div class="prs">${items.map(prRow).join('')}</div>`:
 items.map(page==='tasks'?taskCard:projectCard).join('');
 renderActivity();
 if(page==='tasks')displayClaims();
}
const dialog=$('#drawer');
function openPanel(title,html){
 $('#panel').innerHTML=`<div class="dhead"><h2 id="heading">${esc(title)}</h2><button aria-label="关闭" data-close>${icon('close')}</button></div><div class="dbody">${html}</div>`;
 if(!dialog.open)dialog.showModal();
 dialog.scrollTop=0; $('[data-close]').focus({preventScroll:true});
}
function closePanel(){
 if(dialog.open)dialog.close();
 $('#panel').replaceChildren();
 if(state.id){state.id='';save()}
}
function details(p){
 state.id=p.id;save();
 const modelsFor=models.filter(m=>m.project===p.id);
 const pr=latest.filter(r=>r.project===p.id);
 const tests=receipts.filter(r=>r.project===p.id);
 openPanel(p.name,`<div class="ctop">${mark(p)}${esc(p.group)}${badge(p.status)}</div>
 <p>${esc(p.summary)}</p><div class="tags">${chipList(p.chips)}</div>
 <h3>适配范围</h3><p>${esc(p.detail)}</p>
 <div class="muted">资料快照 ${date} · 硬件按来源原文收录，不代表所有组合均实测。</div>
 <h3>公开依据</h3>${p.links.map(u=>ext(u,decodeURL(u),'source')).join('')}
 ${modelsFor.length?`<a class="goto" href="${route('models',{tab:p.name})}">查看 ${modelsFor.length} 条模型配置 ${icon('arrow')}</a>`:''}
 ${pr.length?`<h3>上游贡献</h3>${pr.map(prRow).join('')}`:''}
 <h3>社区真机复现</h3>${tests.length?tests.map(r=>`<p>${ext(r.url,'@'+r.by)} · ${esc(r.hardware)} · ${esc(r.version)}</p><p>${esc(r.command)}<br>${esc(r.result)}</p>`).join(''):'<p class="muted">暂无本站审核的真机记录。欢迎提交环境、命令与结果。</p>'}
 ${p.task?`<div class="todo">${badge(p.task.kind)}<h3>${esc(p.task.title)}</h3><p>${esc(p.task.accept)}</p><div class="cfoot">${ext(taskQuery(p),'查看认领')}${ext(claim(p),'去 GitHub 认领','accent')}</div></div>`:''}
 <div class="dactions"><button class="primary" data-submit="${p.id}">${icon('plus')} 补充记录</button><button class="outline" data-share>${icon('link')} 复制链接</button></div>`);
}
function decodeURL(u){try{return decodeURI(u.replace('https://',''))}catch{return u}}
function guide(){
 const status=[
 ['已适配','有明确的上游适配、插件或已合入的实现。只适用于详情标明的场景。'],
 ['有配方','公开了具体模型与硬件的配置或启动脚本，未必覆盖所有训练方式。'],
 ['部分适配','只覆盖部分后端、版本或功能；也可能是尚未合入的适配工作。'],
 ['社区方案','有第三方实现或移植尝试，不保证上游主线可用。'],
 ['配套工具','用于开发、环境或评测，不代表在 NPU 上训练或推理。'],
 ['待验证','暂缺足够证据。请先核实已有工作，再决定是否需要移植。']];
 openPanel('收录标准',`<p>昇图记录的是具体软件和模型在昇腾上的公开证据。快照日期：${date}。上游链接可能随版本变化。</p>${status.map(([s,t])=>`<div class="definition">${badge(s)}<p>${t}</p></div>`).join('')}
 <h3>模型矩阵</h3><p>来源：${ext(find('vllm').links.find(l=>l.includes('supported_models')),'vLLM-Ascend')} 与 ${ext(find('verl').links.find(l=>l.includes('model_and_algorithm')),'verl')}。按原表区分实验性、已停维、支持及配方。筛选硬件只匹配来源明确标注的型号，不推断型号之间的对应关系。</p>
 <h3>真机复现标准</h3><p>需公开代码版本、芯片型号及数量、驱动与 CANN 版本、复现命令、输入规格和可核验结果。性能优化需同条件基线与正确性对照。模拟、预测与真机数据分开。</p>
 <h3>如何共建</h3><p>在模型矩阵选择“分享实测”，填写公开仓库和结果，到 GitHub 确认发布。可在共建任务中查看进度和发起认领。自报需独立复核后才计入真机复现。</p>
 <p>有问题或建议？请联系 <a class="accent" href="mailto:947254956@qq.com">947254956@qq.com</a></p>${ext(repo+'/blob/main/CONTRIBUTING.md','查看完整贡献指南','goto')}`);
}
function preview(title,body){
 const link=issue(title,body);
 const long=link.length>7500;
 $('#preview').innerHTML=`<h3>投稿预览</h3><pre>${esc(title+'\n\n'+body)}</pre>
 <p>${long?'内容较长，请复制正文并粘贴到 GitHub。':''}在 GitHub 确认发布后才会公开。</p>
 <div class="dactions">${ext(long?issue(title,''):link,'前往 GitHub','primary')}<button class="outline" data-copy>复制正文</button></div>`;
 $('#preview').scrollIntoView({block:'end'});
}
function runForm(m){
 openPanel('分享模型实测',`<h3>${esc(m.name)}</h3>
 <p>${esc(find(m.project).name)} · ${esc(m.route)} · ${ext(m.url,'配置依据')}</p>
 <form id="entry">
 <label>公开代码仓库或脚本链接<input name="repository" type="url" required maxlength="350" placeholder="https://github.com/你的帐号/仓库"></label>
 <div class="pair"><label>卡型<select name="chip">${m.chips.map(c=>`<option ${c===state.chip?'selected':''}>${esc(c)}</option>`).join('')}</select></label>
 <label>卡数<input name="count" type="number" min="1" max="99999" required placeholder="例如 8"></label></div>
 <label>软硬件版本<input name="version" maxlength="160" required placeholder="显存、驱动、CANN、框架版本和 commit"></label>
 <label>复现条件与命令<textarea name="command" required maxlength="500" rows="3" placeholder="精度、并行方式、输入长度、并发及最小运行命令"></textarea></label>
 <label>实测结果<textarea name="result" required maxlength="500" rows="3" placeholder="吞吐量（tokens/s）、峰值显存、精度、同条件基线，或失败位置"></textarea></label>
 <label>优化方向与证据（选填）<textarea name="notes" maxlength="350" rows="2" placeholder="希望一起优化什么？可附公开报告或脱敏日志链接"></textarea></label>
 <small>请移除凭据和内网信息。发布时保留标题中的配置编号和正文字段，以便网站识别。</small>
 <button class="primary">生成投稿预览 ${icon('arrow')}</button></form><div id="preview"></div>`);
 const form=$('#entry');
 form.oninput=e=>{e.target.setCustomValidity('');$('#preview').replaceChildren()};
 form.onsubmit=e=>{
   e.preventDefault();
   const data=Object.fromEntries(new FormData(form));
   for(const key of Object.keys(data)){
     data[key]=data[key].trim();
     const field=form.elements[key];
     if(field.required&&!data[key])field.setCustomValidity('请填写内容');
     if(key==='repository'&&!community.repository(data[key]))field.setCustomValidity('请填写公开的 HTTPS 仓库或脚本地址，包含组织和仓库名');
   }
   if(!form.reportValidity())return;
   const {title,body}=community.draft(m,data);
   preview(title,body);
 };
}
function submitForm(p){
 openPanel('提交适配',`<p>新增项目、纠正旧记录，或分享真机实测。填完后可预览并在 GitHub 确认提交。</p>
 <form id="entry">
 <label>项目名称<input required maxlength="70" name="project" value="${esc(p?.name)}" placeholder="例：vLLM-Ascend"></label>
 <label>记录类型<select name="type"><option>适配线索</option><option>真机复现</option><option>性能优化</option><option>纠错或补充</option></select></label>
 <label>公开代码、PR 或文档链接<input type="url" required pattern="https://.+" maxlength="280" name="url" placeholder="https://github.com/…"></label>
 <label>硬件与软件版本<input name="env" maxlength="150" placeholder="芯片 × 卡数、驱动、CANN、框架版本、commit"></label>
 <label>复现命令和输入条件<textarea name="run" maxlength="350" rows="3" placeholder="模型、精度、并行方式、序列长度、并发及启动命令"></textarea></label>
 <label>结论或待解决的问题<textarea required name="result" maxlength="380" rows="3" placeholder="优化请附同条件基线、优化后结果和精度对照"></textarea></label>
 <small>请勿填写密钥、内网地址或未公开的日志。本站不保留表单数据。</small>
 <button class="primary">生成投稿预览 ${icon('arrow')}</button></form><div id="preview"></div>`);
 const form=$('#entry');
 form.oninput=()=>{
   const needed=['真机复现','性能优化'].includes(form.elements.type.value);
   form.elements.env.required=needed;form.elements.run.required=needed;
   $('#preview').innerHTML='';
 };
 form.onsubmit=e=>{
   e.preventDefault();
   const data=Object.fromEntries(new FormData(form));
   const title='['+data.type+'] '+data.project;
   const body=`- 项目：${data.project}\n- 证据：${data.url}\n- 环境：${data.env||'待核实'}\n\n### 复现条件\n${data.run||'待补充'}\n\n### 结果与限制\n${data.result}`;
   preview(title,body);
 };
}
async function copy(b,text){
 try{await navigator.clipboard.writeText(text);b.textContent='已复制'}
 catch{window.prompt('手动复制',text)}
}
document.addEventListener('click',e=>{
 const b=e.target.closest('button');
 if(!b)return;
 const d=b.dataset;
 if(has(d,'project'))details(find(d.project));
 if(has(d,'submit'))submitForm(find(d.submit));
 if(has(d,'run'))runForm(models.find(m=>m.id===d.run));
 if(has(d,'sync'))syncFeed();
 if(has(d,'copy'))copy(b,$('#preview pre').textContent.split('\n\n').slice(1).join('\n\n'));
 if(has(d,'share'))copy(b,location.href);
 if(has(d,'close'))closePanel();
 if(has(d,'view')){view=d.view;try{localStorage.setItem('atlas-view',view)}catch{}render()}
 if(has(d,'tab')){state.tab=d.tab;save();render()}
 if(has(d,'reset')){state={q:'',tab:'',chip:'',status:''};$('#q').value='';save();renderFilters();render()}
});
$('#filters').onchange=e=>{state[e.target.dataset.filter]=e.target.value;save();render()};
$('#q').oninput=e=>{state.q=e.target.value;save();render()};
$('#guide').onclick=guide;
$('#top').onclick=()=>window.scrollTo(0,0);
dialog.oncancel=e=>{e.preventDefault();closePanel()};
dialog.onclick=e=>{if(e.target===dialog&&e.clientX<dialog.getBoundingClientRect().left)closePanel()};
document.addEventListener('keydown',e=>{
 if(!dialog.open&&e.key==='/'&&!e.ctrlKey&&!e.metaKey&&document.activeElement!==$('#q')){e.preventDefault();$('#q').focus()}
});
window.addEventListener('hashchange',readRoute);
readRoute();
