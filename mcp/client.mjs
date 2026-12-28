import {search as local} from './search.mjs';
export {tools} from './search.mjs';
const base='https://ascend-atlas.vogtsw-atlas.workers.dev';
import {EnvHttpProxyAgent,fetch} from 'undici';
import {execFileSync} from 'node:child_process';
function systemProxy(){
 if(process.platform!=='win32'||process.env.HTTPS_PROXY||process.env.https_proxy||process.env.HTTP_PROXY||process.env.http_proxy)return;
 try{
  const ps=process.env.SystemRoot+'/System32/WindowsPowerShell/v1.0/powershell.exe';
  const value=execFileSync(ps,['-NoProfile','-NonInteractive','-Command',"[System.Net.WebRequest]::GetSystemWebProxy().GetProxy([uri]'"+base+"').AbsoluteUri"],{stdio:['ignore','pipe','ignore'],encoding:'utf8',windowsHide:true,timeout:3500}).trim();
  const proxy=new URL(value);
  if(proxy.origin!==base&&['http:','https:'].includes(proxy.protocol))return proxy.href;
 }catch{}
}
const dispatcher=new EnvHttpProxyAgent({httpsProxy:systemProxy()});
async function remote(name,args){
 const res=await fetch(base+'/api/v1/tools',{dispatcher,method:'POST',redirect:'error',headers:{'content-type':'application/json'},body:JSON.stringify({name,args}),signal:AbortSignal.timeout(25000)});
 if(!res.ok)throw Error(res.status===429?'查询过快，请稍后重试':'查询失败，请核对参数 ('+res.status+')');
 return res.json()
}
export async function search(name,args={}){
 if(!name.startsWith('prepare_')&&name!=='estimate_resources')return remote(name,args);
 // Only look up a record ID, never forward draft text.
 const get=async k=>{
  if(k==='solutions')return {records:args.id?(await remote('get_recipe',{id:args.id})).items:[]};
  if(k==='rewards')return {tasks:(await remote('list_bounties',{id:args.id})).items};
  if(k==='handoffs')return {records:(await remote('get_handoff',{issue:args.issue})).items};
  throw Error('Unsupported source')
 };
 const out=await local(name,args,get);
 if(out?.published===false&&name!=='prepare_feedback'){
   delete out.url;
   out.community=base+'/#tasks';
   out.notice='This is a local preview. Review, redact and confirm before submitting on the site.';
 }
 return out
}
