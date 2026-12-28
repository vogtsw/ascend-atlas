'use strict';
(()=>{
 const root=document.querySelector('#welcome');
 const el=selector=>root.querySelector(selector);
 const all=selector=>[...root.querySelectorAll(selector)];
 const skill='https://vogtsw.github.io/ascend-atlas/skills/ascend-atlas/SKILL.md';
 const pkg='https://vogtsw.github.io/ascend-atlas/downloads/ascend-atlas-mcp-1.11.0.tgz';
 const args=['-y','--package='+pkg,'ascend-atlas-mcp'];
 const config={command:'npx',args};
 const cases=[
  ['查询实测','Find evidence','查询 950DT 双机 PD 分离、Mooncake 的 KV 传输优化。区分传输量、TTFT 和端到端吞吐；核对实测补丁与后续修订，哪些能直接复用？','Find 950DT two-node PD Mooncake KV results. Check tested revisions. Separate transfer volume, TTFT and throughput.'],
  ['反馈问题','Report or reply','帮我为原项目起草 Issue、回复或 PR。先查重，只问缺失的关键信息。写明环境、版本、负载、复现、实际与预期、分层指标和验证限制。首次对外反馈附一行 Ascend Atlas 来源。只生成脱敏预览，不发布。','Draft a sanitized issue, reply or PR. Check prior work, setup, versions, workload, steps, expected and actual results, metric levels and limits. Credit Ascend Atlas once. Preview only.'],
  ['悬赏任务','Bounties','用 list_bounties 或读取 data/rewards.json，找仍可认领的悬赏，列出 AP、难度、是否需要真机与验收标准。用 recommend_task 传入 chip、cards，核对原测规模和验收卡数、权重、既有实测。只用 prepare_claim 起草。提交成果后可用 prepare_profile 设置榜单昵称，未经确认不发布。','Find open bounties via list_bounties or data/rewards.json. Show AP, hardware and acceptance criteria. Draft only.'],
  ['查找方案','Find recipes','帮我查找 DeepSeek-V4-Flash 在昇腾 A3 上的推理方案，列出配置、实测结果和来源。','Find DeepSeek-V4-Flash inference recipes for Ascend A3. Include settings, measurements and sources.'],
  ['推理基线','Inference results','用 list_inference_baselines 或 data/baselines.json 查 Qwen4-35B-A3B 在 A3 上的推理实测。区分首字时延、每 token 时延和输出吞吐，只在同组内排名。附原文、账号角色和限制。','Find Qwen4-35B-A3B on A3 via list_inference_baselines or data/baselines.json. Compare latency and throughput within groups only. Cite sources, roles and limitations.'],
  ['算子情况','Operators','用 search_operators 或 data/operators.json 查 RMSNorm 的昇腾实现，核对卡型、版本、精度和形状。查重后用 prepare_adaptation 起草缺失的适配需求，不发布。','Find Ascend RMSNorm source using search_operators or data/operators.json. Check chip, version, precision and shape. Draft any missing request via prepare_adaptation without publishing.'],
  ['接力实验','Continue a trial','在 Ascend Atlas 读取 glm53-mhc 的配方和后续实验。先核对我的卡型、版本和设备授权，再设计单变量对照，记录精度、耗时、失败与限制。只生成脱敏投稿预览。','Read the glm53-mhc recipe and follow-ups. Check hardware, versions and authorization before designing a controlled trial. Record accuracy, time, failures and limits. Only draft a redacted report.'],
  ['分析经验','Compare results','分析 Kimi Linear 在昇腾 910C 上的 KDA 算子优化经验，核对基线、精度和耗时，注明适用范围和来源。','Review Kimi Linear KDA optimization on Ascend 910C. Check baselines, accuracy and timings, and cite the evidence.'],
  ['分享实测','Share a run','帮我把昇腾实测整理成社区投稿。先问我模型、框架、卡型、命令和结果，去除敏感信息，只生成预览。','Help me prepare a community post. Ask for model, framework, hardware, commands and results. Remove sensitive details and only draft a preview.']
 ];
 const clients=[
   {name:'Claude Code',dir:'.claude',command:'claude mcp add --transport stdio ascend-atlas -- npx '+args.join(' ')},
   {name:'DSH',dir:'.dsh',fields:true},
   {name:'Codex',dir:'.agents',command:'codex mcp add ascend-atlas -- npx '+args.join(' ')},
   {name:'Cursor',dir:'.cursor',file:'~/.cursor/mcp.json',json:{mcpServers:{'ascend-atlas':config}}},
   {name:'OpenCode',dir:'.config/opencode',file:'opencode.json',json:{mcp:{'ascend-atlas':{type:'local',command:['npx',...args],enabled:true}}}},
   {name:'Gemini CLI',dir:'.gemini',command:'gemini mcp add ascend-atlas npx '+args.join(' ')}
 ];
 const labels=all('[data-en]').map(node=>[node,node.textContent]);
 const box=el('#connectText'), choices=el('#connectChoices'), copy=el('#connectCopy');
 const drafts=new Map();
 let lang='zh',mode='agent',method='mcp',client=clients[0],example=0,timer;
 let os=/Win/.test(navigator.platform)?'ps':'sh';
 try{if(localStorage.getItem('atlas-welcome-lang')==='en')lang='en'}catch{}
 const l=(zh,en)=>lang==='zh'?zh:en;
 const draftKey=()=>lang+example;
 function install(){
   const path=client.dir+'/skills/ascend-atlas';
   const dsh=client.fields;
   if(os==='ps'){
     const root=dsh?'if ($env:DSH_HOME) { $env:DSH_HOME } else { "$HOME/.dsh" }':'"$HOME/'+client.dir+'"';
     return '$rootDir = '+root+'\n$dest = Join-Path $rootDir "skills/ascend-atlas"\nNew-Item -ItemType Directory -Force -Path $dest | Out-Null\nInvoke-WebRequest -UseBasicParsing -Uri "'+skill+'" -OutFile "$dest/SKILL.md"';
   }
   const dir=dsh?'${DSH_HOME:-$HOME/.dsh}/skills/ascend-atlas':'$HOME/'+path;
   return 'dest="'+dir+'"\nmkdir -p "$dest" && curl -fsSL "'+skill+'" -o "$dest/SKILL.md"';
 }
 function fit(){
   if(!box.clientWidth)return;
   box.style.height='auto';
   box.style.height=box.scrollHeight+'px';
 }
 function caption(){
   clearTimeout(timer);
   copy.querySelector('span').textContent=method==='prompt'?l('复制指令','Copy prompt'):method==='mcp'&&client.json?l('复制配置','Copy config'):l('复制命令','Copy command');
   copy.disabled=!box.value.trim();
 }
 function dshFields(){
   const fields=[l('名称','Name'),l('启动命令','Command'),...args.map((_,i)=>l('参数 ','Arg ')+(i+1))];
   el('#dshFields').replaceChildren(...['ascend-atlas',config.command,...args].map((value,i)=>{
     const row=document.createElement('div'),label=document.createElement('span'),code=document.createElement('code'),button=document.createElement('button');
     label.textContent=fields[i];
     code.textContent=value;
     button.textContent=l('复制','Copy');
     button.setAttribute('aria-label',l('复制','Copy ')+fields[i]);
     button.onclick=async()=>{
       try{await navigator.clipboard.writeText(value);button.textContent=l('已复制','Copied')}
       catch{
         const range=document.createRange();
         range.selectNodeContents(code);
         const selection=window.getSelection();
         selection.removeAllRanges();selection.addRange(range);
         button.textContent=l('已选中','Selected');
       }
       setTimeout(()=>button.textContent=l('复制','Copy'),1800);
     };
     row.append(label,code,button);return row;
   }));
 }
 function choose(){
   const prompt=method==='prompt',skillMode=method==='skill',fields=method==='mcp'&&!!client.fields;
   const help=el('#connectHelp');
   all('#connectChoices button').forEach((b,i)=>b.setAttribute('aria-pressed',String(prompt?i===example:clients[i]===client)));
   all('[data-os]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.os===os)));
   el('#skillOS').hidden=!skillMode;
   el('#dshFields').hidden=!fields;
   el('.connectCode').hidden=fields;
   box.readOnly=!prompt;
   if(fields){
     help.textContent=l('DSH 连接器 → 添加 MCP 服务器 → 本地命令。逐行添加参数，保存后测试连接。需 Node.js 18+。','DSH Connectors → Add an MCP server → Local command. Add each argument separately, save and test. Requires Node.js 18+.');
     dshFields();return;
   }
   if(prompt){
     help.textContent=l('选一个示例，按需修改后复制给可联网的 Agent。','Edit an example and send it to a web-enabled agent.');
     box.value=drafts.get(draftKey())??(l('请读取 ','Read ')+skill+'\n'+cases[example][lang==='zh'?2:3]);
   }else if(skillMode){
     const path='~/'+client.dir+'/skills/ascend-atlas/SKILL.md';
     help.textContent=l('运行命令或将文件保存到 '+path+'，再新开 '+client.name+' 会话。','Run the command or save the file to '+path+', then start a new '+client.name+' session.');
     box.value=install();
   }else{
     help.textContent=client.json?
       l('将以下配置合并到 '+client.file+'，重启 '+client.name+'。需 Node.js 18+。','Merge this into '+client.file+' and restart '+client.name+'. Requires Node.js 18+.'):
       l('在终端运行命令，重开 '+client.name+' 会话即可使用。需 Node.js 18+。','Run in a terminal and reopen '+client.name+'. Requires Node.js 18+.');
     box.value=client.json?JSON.stringify(client.json,null,2):client.command;
   }
   box.setAttribute('aria-label',prompt?l('Agent 指令','Agent prompt'):skillMode?l('Skill 安装命令','Skill install command'):l('MCP 配置','MCP configuration'));
   caption();fit();
 }
 function display(){
   root.lang=lang==='zh'?'zh-CN':'en';
   for(const [node,zh] of labels)node.textContent=l(zh,node.dataset.en);
   if(!root.hidden)document.title=l('Ascend Atlas · 面向 Agent 的昇腾训练与推理社区','Ascend Atlas · Training and inference on Ascend');
   all('[data-lang]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.lang===lang)));
   all('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===mode)));
   el('#localLab').hidden=mode!=='lab';
   el('#connectSetup').hidden=mode==='lab';
   if(mode==='lab')return;
   all('[data-method]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.method===method)));
   const prompt=method==='prompt';
   el('#skillFile').hidden=method!=='skill';
   el('#mcpDocs').hidden=method!=='mcp';
   choices.classList.toggle('clients',!prompt);
   choices.setAttribute('aria-label',prompt?l('示例','Examples'):l('客户端','Client'));
   choices.replaceChildren(...(prompt?cases:clients).map((item,index)=>{
     const button=document.createElement('button');
     button.textContent=prompt?l(item[0],item[1]):item.name;
     button.onclick=()=>{if(prompt)example=index;else client=item;choose()};
     return button;
   }));
   choose();
 }
 all('[data-lang]').forEach(b=>b.onclick=()=>{
   lang=b.dataset.lang;
   try{localStorage.setItem('atlas-welcome-lang',lang)}catch{}
   display();
 });
 all('[data-mode]').forEach(b=>b.onclick=()=>{mode=b.dataset.mode;display()});
 all('[data-method]').forEach(b=>b.onclick=()=>{method=b.dataset.method;display()});
 all('[data-os]').forEach(b=>b.onclick=()=>{os=b.dataset.os;choose()});
 box.oninput=()=>{drafts.set(draftKey(),box.value);caption();fit()};
 copy.onclick=async()=>{
   try{
     await navigator.clipboard.writeText(box.value);
     copy.querySelector('span').textContent=l('已复制','Copied');
   }catch{
     box.focus();box.select();
     copy.querySelector('span').textContent=l('已选中，请复制','Copy selection');
   }
   clearTimeout(timer);timer=setTimeout(caption,2200);
 };
 window.addEventListener('resize',()=>{if(!root.hidden)fit()});
 let visible;
 window.atlasWelcome=show=>{
   if(visible===show)return;
   visible=show;
   root.hidden=!show;
   document.querySelector('#directory').hidden=show;
   document.querySelector('meta[name=theme-color]').content=show?'#122442':'#fafaf9';
   if(show)display();
 };
 window.atlasWelcome(location.hash.length<=1);
})();
