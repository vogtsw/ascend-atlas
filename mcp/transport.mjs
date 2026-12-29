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
export const atlasFetch=(url,options)=>fetch(url,{...options,dispatcher});
// Bundled releases bind this interface to the launcher's existing HTTP client.
export function setTransport(fn){if(fn!==atlasFetch)throw Error('Unexpected transport')}
