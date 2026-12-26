// Offline preflight and draft validation. Never runs a recipe or uploads files.
import {readFile} from 'node:fs/promises';
import {search} from '../mcp/search.mjs';
import {experimentPlan} from '../mcp/lab.mjs';
const catalog=JSON.parse(await readFile(new URL('../data/solutions.json',import.meta.url),'utf8'));
async function main(){
 const [path,mode]=process.argv.slice(2);
 if(!path||mode&&mode!=='--preview')throw Error('node tools/experiment.mjs plan.json [--preview]');
 const input=JSON.parse(await readFile(path,'utf8'));
 const base=catalog.records.find(r=>r.id===input.id);
 if(!base||base.source!==input.source||base.verification==='已失效'||base.caution)throw Error('请核对最新方案和来源；已失效或需复测的方案不可作基线');
 const plan=experimentPlan(base);
 if(JSON.stringify(input.commands)!==JSON.stringify(plan.commands)||input.revision!==plan.revision)
   throw Error('启动命令或版本与目录不一致，请回到原文复核');
 const get=()=>catalog;
 if(!mode){
   const {chip,cards,version,cann,torch_npu}=input.device||{};
   const args=JSON.parse(JSON.stringify({id:base.id,chip,cards,version,cann,torch_npu}));
   const {items}=await search('check_compatibility',args,get);
   return {executed:false,compatibility:items[0].compatibility,prerequisites:plan.prerequisites,protocol:plan.protocol};
 }
 if(input.draft?.id!==base.id)throw Error('草稿关联的方案不一致');
 return search('prepare_experiment',input.draft,get);
}
main().then(out=>console.log(JSON.stringify(out,null,2))).catch(e=>{console.error(e.message);process.exitCode=1});
