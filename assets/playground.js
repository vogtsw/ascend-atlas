'use strict';
(()=>{
 const $=s=>document.querySelector(s);
 const field=$('#labQuery'),out=$('#labOutput');
 const text=(zh,en)=>$('#welcome').lang==='en'?en:zh;
 const add=(tag,value,href)=>{
   const node=document.createElement(tag);
   node.textContent=value;
   if(href)node.href=href;
   out.append(node);return node;
 };
 const clean=s=>s.toLowerCase().replace(/deepseek[-_ ]?v4\.0/g,'deepseekv4').replace(/[\s_-]/g,'');
 const read=async name=>{
   const r=await fetch('data/'+name+'.json');
   if(!r.ok)throw Error('offline');
   return r.json();
 };
 let seq=0;
 async function query(){
   const request=++seq, q=field.value.trim();
   out.replaceChildren();
   if(!q)return;
   add('p',text('正在查询…','Searching…'));
   try{
     const [{diagnose},doc,index]=await Promise.all([import('../mcp/lab.mjs?v=29'),read('solutions'),read('diagnostics')]);
     if(seq!==request)return;
     out.replaceChildren();
     const chip=q.match(/(?:910[A-C]\d?(?:-\d)?|950(?:DT|PR)?|A[235]|310P)/i)?.[0].toUpperCase();
     const count=Number(q.match(/(\d+)\s*(?:张|卡|cards?|NPUs?)/i)?.[1]);
     const scene=/推理|inference|serving/i.test(q)?'推理':/训练|training|GRPO|DAPO|SFT/i.test(q)?'训练':null;
     const diag=diagnose(index,{query:q,limit:3,chip,scene});
     const hit=doc.records.filter(r=>r.verification!=='已失效'&&!r.caution&&(!scene||r.scene===scene)&&
       (!chip||r.chips.some(c=>c===chip||chip==='950'&&c.startsWith(chip)))&&
       r.recipe?.signatures?.some(k=>clean(q).includes(clean(k))));
     if(diag.check)add('p',diag.check);
     if(!hit.length&&!diag.check){
       const words=q.replace(/\d+\s*(?:张|卡|cards?|NPUs?)/ig,' ').replace(/DeepSeek\s+V4\.0/ig,'DeepSeek-V4').match(/[a-z0-9][a-z0-9_.-]*/ig)||[];
       const terms=words.filter(w=>w.toUpperCase()!==chip&&!/^(?:i|use|on|for|with|have|training|inference|serving|npu|run|ascend|an|a)$/i.test(w));
       terms.push(...(q.match(/显存|量化|卸载|编图|吞吐|算子|调度|推理优化|训练优化|融合|并行|缓存|精度|投机|预训练/g)||[]));
       const filtered=doc.records.filter(r=>{
         if(/双机|双节点/.test(q)&&r.applicability?.nodes!==2)return false;
         const line=clean([JSON.stringify(r.applicability||{}),r.result,r.model,r.project,r.framework,r.problem,r.category,r.strategies,r.recipe?.task].join(' '));
         return (terms.length||chip||scene)&&(!scene||r.scene===scene)&&(!r.caution||r.applicability?.matchedRerun===false)&&r.verification!=='已失效'&&
           r.evidence!=='文档修订'&&terms.every(t=>clean(t)&&line.includes(clean(t)))&&(!chip||r.chips.some(c=>c===chip||chip==='950'&&c.startsWith(chip)));
       });
       hit.push(...filtered.slice(0,4));
     }
     for(const r of hit.slice(0,4)){
       const needs=r.recipe?.devices||r.recipe?.cards;
       const gap=count&&needs>count;
       const tag=r.caution?text('历史实测 · 需复测','Historical · retest needed'):gap?text('资源需核对','Check resources'):r.evidence||r.verification;
       add('a',tag+' · '+[r.model,r.framework,r.problem].filter(Boolean).join(' · ')+' →','#people?q='+encodeURIComponent(r.id));
       add('small',(r.caution||r.environment)+(gap?text(' 不可直接按所填卡数套用。',' Do not assume this fits your cards.'):''));
     }
     if((diag.check||!hit.length)&&diag.leads.length){
       add('p',text('相关 Issue · 关闭不等于已解决','Related issues · closure does not prove resolution'));
       for(const row of diag.leads){
         const title=row.title+' ↗';
         const link=add('a',title,row.issue);link.target='_blank';link.rel='noopener';
         for(const pr of row.prs.slice(0,2)){
           const ref=add('a','PR · '+pr.stage+' · '+pr.title+' ↗',pr.url);
           ref.target='_blank';ref.rel='noopener';
         }
       }
     }
     if(!hit.length&&!diag.leads.length)add('a',text('未找到精确匹配，查看模型目录 →','No exact matches. Explore models →'),'#models');
     const b=add('button',text('复制给本地 Agent','Copy to your agent'));
     b.onclick=async()=>{
       const task='读取 https://vogtsw.github.io/ascend-atlas/skills/ascend-atlas/SKILL.md 。任务：'+q+
       '。核对原文与环境，不符合的列出差异，区分线索和实测。先给实验计划，未经确认不要运行或发布。';
       try{await navigator.clipboard.writeText(task);b.textContent=text('已复制','Copied')}
       catch{window.prompt('复制',task)}
     };
   }catch{
     if(seq!==request)return;
     out.replaceChildren();add('a',text('数据暂不可用，查看解决方案 →','View solutions →'),'#people');
   }
 }
 $('#labForm').onsubmit=e=>{e.preventDefault();query()};
 field.oninput=()=>{seq++;out.replaceChildren()};
 for(const b of document.querySelectorAll('[data-example]'))b.onclick=()=>{field.value=b.dataset.example;query()};
 $('#labEstimate').onclick=async()=>{
   const request=++seq;
   field.value='';out.replaceChildren();
   let estimate;
   try{({estimate}=await import('../mcp/lab.mjs?v=29'))}catch{add('p','暂时无法加载估算工具');return}
   if(seq!==request)return;
   const f=add('form','');
   f.className='memory';
   f.innerHTML='<label>总参数量 (B)<input type="number" min="0.001" step="any" name="parametersB" value="8" required></label>'+
     '<label>可用显存 (GiB/设备)<input type="number" name="memoryGiB" step="any" min="0.01" required value="64"></label>'+
     '<label>逻辑设备数<input type="number" name="cards" value="1" min="1" required></label>'+
     '<label>场景<select name="mode"><option value="inference">推理</option><option value="adamw">全参 AdamW</option></select></label>'+
     '<label>精度<select name="precision"><option>BF16</option><option>FP16</option><option>INT8</option><option>INT4</option></select></label>'+
     '<label>分布<select name="sharding"><option value="replicated">每卡完整副本</option><option value="full">理想全分片</option></select></label><button>计算下限</button>';
   const result=add('p','');
   f.oninput=()=>result.textContent='';
   f.onsubmit=e=>{
     e.preventDefault();
     const v=Object.fromEntries(new FormData(f));
     for(const k of ['parametersB','memoryGiB','cards'])v[k]=Number(v[k]);
     try{
       const a=estimate(v);
       result.textContent='每设备至少 '+a.perDeviceGiB+' GiB，理想全分片至少 '+a.minDevicesIfFullySharded+' 个设备。'+(a.insufficient?'当前设置显存不足。':'')+a.assumptions+a.note;
     }catch(err){result.textContent=err.message}
   };
   f.requestSubmit();
 };
})();
