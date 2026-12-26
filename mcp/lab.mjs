// Pure local helpers shared by the browser and stdio server. No code execution.
export function estimate({parametersB,precision='BF16',mode='inference',cards=1,memoryGiB,sharding='replicated'}){
 if(!Number.isFinite(parametersB)||parametersB<=0||parametersB>100000||!Number.isInteger(cards)||cards<1||
    (memoryGiB!==undefined&&(!Number.isFinite(memoryGiB)||memoryGiB<=0)))throw Error('请填写正数参数量、设备数与可用显存');
 const bytes={FP32:4,BF16:2,FP16:2,INT8:1,INT4:0.5}[precision];
 if(!bytes||!['inference','adamw'].includes(mode)||!['replicated','full'].includes(sharding))throw Error('Unknown configuration');
 if(mode==='adamw'&&bytes!==2)throw Error('全参训练估算仅支持 BF16 / FP16');
 const weights=parametersB*1e9*bytes/2**30;
 const total=mode==='adamw'?weights*8:weights;
 const per=total/(sharding==='full'?cards:1);
 const up=n=>Math.ceil(n*100)/100;
 return {weightsGiB:up(weights),staticGiB:up(total),perDeviceGiB:up(per),
   minDevicesIfFullySharded:memoryGiB?Math.ceil(total/memoryGiB):null,
   insufficient:memoryGiB?per>memoryGiB:null,
   assumptions:mode==='adamw'?'全参 AdamW：参数 2、梯度 2、主权重 4、两阶矩 8 字节/参数。':'仅权重，MoE 请输入总参数量。',
   note:'静态下限，不含激活、KV、量化元数据、临时缓冲或通信。全分片假设均匀切分；副本模式增加卡数不降低单卡占用。不能据此保证可运行。'};
}
const norm=s=>String(s||'').toLowerCase().replace(/[\s_-]/g,'');
const patterns=[/out[\s_-]*of[\s_-]*memory|\boom\b|显存不足|爆显存|内存不足/i,/hccl|allreduce|allgather|all.to.all|通信失败/i,/hang|deadlock|timeout|timed out|超时|卡住|卡死/i,/\bnan\b|accuracy|precision loss|garbled|乱码|精度|重复输出|acceptance.*regress/i,/importerror|modulenotfounderror|undefined symbol|no module named|cannot import|依赖冲突/i,/runtimeerror|valueerror|assertionerror|fails? to start|crash|segfault|执行失败|启动失败|启动报错/i,/regression|throughput drop|性能下降|性能回退|吞吐下降/i];
export function diagnose(index,args){
 const q=args.query.trim().slice(0,360);
 const group=index.groups.find((g,i)=>q===g.name||patterns[i]?.test(q));
 const terms=q.toLowerCase().split(/\s+/).filter(Boolean);
 const rows=index.records.filter(r=>{
   if(args.framework&&![r.framework,r.project].some(s=>norm(s)===norm(args.framework)))return false;
   const title=norm(r.title);
   if([args.model,args.chip].some(s=>s&&!title.includes(norm(s))))return false;
   if(args.scene&&args.scene!==r.scene)return false;
   return group?r.symptoms.includes(group.name):terms.every(t=>norm(r.title+' '+r.issue+' '+r.prs.map(p=>p.title).join(' ')).includes(norm(t)));
 });
 return {check:group?.check,notice:index.notice,leadCount:rows.length,leads:rows.slice(0,args.limit||5)};
}
export function experimentPlan(r){
 return {id:r.id,source:r.source,environment:r.environment,model:r.model,framework:r.framework,
   prerequisites:r.recipe?.prerequisites||r.reproduce||'查阅原文',revision:r.recipe?.revision||null,
   commands:r.recipe?.commands||[],next:r.recipe?.next||'固定环境，仅改变一项。',
   protocol:['先核对原文和版本，审阅脚本，确认本地设备授权。','保留原始配置与日志，记录预热、重复次数和准确率。','同环境对照；没有本地基线只报本轮值。失败记录首个错误和发生阶段。','先脱敏，准备公开证据链接和投稿预览。确认后才发布。'],
   device:{},draft:{id:r.id,chip:'',setup:'',change:'',source:'',outcome:'仅本轮实测',metric:'',after:'',result:''}};
}
