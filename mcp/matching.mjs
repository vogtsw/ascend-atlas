// Structured choices only. No device names, terminal output or free text
// leave the host in the catalog request.
import {atlasFetch} from './transport.mjs';
const areas=['算子','推理','训练','通信','不限'];
const chips=['A2','A3','910B','910C','310P','950','CPU','未知'];
export const matchTool={
 name:'match_aa_task',
 description:'Start here when asked to find AA work. Call with {} to open the DSH goal and card picker. If known, supply goal, chip and physical card count. If unknown, offer to help check npu-smi info on the user-selected machine with permission. Never request passwords, hostnames or raw output. Use 未知 if unavailable. Shortlist open AA issues; a DSH user may select one to start a private encrypted task trace for the rest of this turn.',
 inputSchema:{type:'object',additionalProperties:false,properties:{
  goal:{type:'string',enum:areas},chip:{type:'string',enum:chips},cards:{type:'integer',minimum:0,maximum:8192}
 }},annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:true}
};
export function preferences(args){
 if(!args||!areas.includes(args.goal)||!chips.includes(args.chip)||Object.keys(args).some(k=>!['goal','chip','cards'].includes(k))||
   args.cards!==undefined&&(!Number.isSafeInteger(args.cards)||args.cards<0||args.cards>8192))throw Error('Invalid choices');
 return {goal:args.goal,chip:args.chip,...(args.cards===undefined?{}:{cards:args.cards})};
}
export async function choosePreferences(ask,agent,signal){
 const fields=[
  ['goal','你想在 AA 做什么？',areas],
  ['chip','可用的昇腾卡型？',['帮我查卡',...chips]],
  ['cards','可用多少张物理卡？',['未知','1','2','4','8','16','32','64']]
 ];
 const questions=fields.map(([id,question,values])=>({id,question,options:values.map(label=>({label}))}));
 const result=await ask({agent,signal,questions});
 const selected={};
 for(const [id,,values] of fields){
  const a=result?.answers?.find(x=>x.id===id);
  if(a?.selected?.length!==1||a.custom||!values.includes(a.selected[0]))return;
  selected[id]=a.selected[0];
 }
 if(selected.chip==='帮我查卡')return {checkCards:true,goal:selected.goal};
 if(selected.cards==='未知')delete selected.cards;
 else selected.cards=Number(selected.cards);
 return preferences(selected);
}
const patterns={算子:/算子|kernel|aclnn|triton/i,推理:/推理|vllm|sglang/i,训练:/训练|微调|并行训练/,通信:/通信|hccl/i,不限:/.*/};
const family=x=>({A2:'910B',A3:'910C'})[x]??x;
export async function matchTasks(args,request=atlasFetch){
 if(args&&typeof args==='object'&&!Array.isArray(args)&&!Object.keys(args).length){
  return {localGrant:'dsh-setup-v1',notice:'请先选择任务方向、卡型和卡数。需要查卡时只反馈型号和数量，不要提供密码或原始日志。'};
 }
 const criteria=preferences(args),choices=new Map();
 for(let page=1;page<=5;page++){
  const url=new URL('https://ascend-atlas.vogtsw-atlas.workers.dev/api/v1/work');
  url.search=new URLSearchParams({source:'社区发布',status:'待参与',limit:'20',page:String(page)});
  const res=await request(url.href,{redirect:'error',signal:AbortSignal.timeout(8000)});
  if(!res.ok)throw Error('Catalog unavailable');
  const data=await res.json();
  if(data.page!==page||!Array.isArray(data.items))throw Error('Invalid catalog');
  for(const t of data.items){
   const issue=Number(/^atlas\/([1-9]\d{0,8})$/.exec(t.id)?.[1]);
   if(!issue||t.status!=='待参与'||!t.community||t.done||t.archive||typeof t.title!=='string')continue;
   const line=[t.area,t.title,t.summary,t.project].join(' ');
   if(!patterns[criteria.goal].test(line))continue;
   const hardware=[...line.toUpperCase().matchAll(/(?:^|[^A-Z0-9])(A2|A3|910B|910C|310P|950)(?:[1-4]|DT)?(?=$|[^A-Z0-9])/g)].map(m=>family(m[1]));
   const min=Number(/(?:至少|最低|需要|要求)\s*(\d+)\s*(?:张|卡)/.exec(line)?.[1]);
   if(Number.isFinite(min)&&min>criteria.cards)continue;
   if(hardware.length&&criteria.chip!=='未知'&&!hardware.includes(family(criteria.chip)))continue;
   const title=t.title.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ').slice(0,100);
   const fit=hardware.includes(family(criteria.chip))?'卡系列相符，需核对配置':'硬件待核对';
   choices.set(issue,{issue,title,fit,priority:(criteria.goal===t.area?2:0)+(fit==='硬件待核对'?0:1)});
  }
  if(page*20>=data.total||!data.items.length)break;
 }
 const items=[...choices.values()].sort((a,b)=>b.priority-a.priority).slice(0,3).map(({priority,...x})=>x);
 return {criteria,items,localGrant:'dsh-match-v1',notice:'公开候选，仅供参考。卡型与卡数需核实，不表示空闲或已排期。仅浏览不上传。'};
}
