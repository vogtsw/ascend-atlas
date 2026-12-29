// Stable bootstrap: download only a signed Atlas runtime, never install scripts.
import {createPublicKey,createHash,verify,randomUUID} from 'node:crypto';
import {mkdirSync,writeFileSync,renameSync,readFileSync,readdirSync,lstatSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {atlasFetch} from './transport.mjs';

const pinned=createPublicKey({key:Buffer.from('MCowBQYDK2VwAyEAgONODM4a0Iw5UC/+6EgPHsh20G4LP23U1eZ/JG2zGKs=','base64'),type:'spki',format:'der'});
const stable='https://ascend-atlas.vogtsw-atlas.workers.dev/downloads/';
const mirror='https://api.github.com/repos/vogtsw/ascend-atlas/contents/downloads/';
// Public, credential-free mirror. Honor explicit proxy environment settings.
const requestRelease=(url,opts)=>url.startsWith(mirror)&&!process.env.HTTPS_PROXY&&!process.env.https_proxy&&
 !process.env.HTTP_PROXY&&!process.env.http_proxy?globalThis.fetch(url,opts):atlasFetch(url,opts);
const semver=/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
const compare=(a,b)=>{
 const left=a.split('.').map(Number),right=b.split('.').map(Number);
 return left[0]-right[0]||left[1]-right[1]||left[2]-right[2];
};
function verifyManifest(m,key){
 if(typeof m?.version!=='string'||!semver.test(m.version)||!Number.isSafeInteger(m.bytes)||m.bytes<=0||m.bytes>2000000||
    typeof m.sha256!=='string'||!/^[a-f0-9]{64}$/.test(m.sha256)||typeof m.signature!=='string')throw Error('Bad manifest');
 const content=['ascend-atlas-runtime/v1',m.version,m.bytes,m.sha256].join('\n');
 if(!verify(null,Buffer.from(content),key,Buffer.from(m.signature,'base64')))throw Error('Bad signature');
}
function verifyBody(m,body){
 if(body.length!==m.bytes||createHash('sha256').update(body).digest('hex')!==m.sha256)throw Error('Bad runtime');
}
async function download(request,url,max,timeout){
 const r=await request(url,{redirect:'error',signal:AbortSignal.timeout(timeout),
  headers:{Accept:url.startsWith(mirror)?'application/vnd.github.raw+json':'*/*','Cache-Control':'no-cache'}});
 if(!r.ok||Number(r.headers.get('content-length'))>max)throw Error('Unavailable');
 const chunks=[];let size=0;
 for await(const chunk of r.body){
  if((size+=chunk.length)>max)throw Error('Too large');
  chunks.push(chunk);
 }
 return Buffer.concat(chunks);
}
function atomic(file,data){
 const tmp=file+'.'+randomUUID();
 try{
  writeFileSync(tmp,data,{mode:0o600,flag:'wx',flush:true});
  renameSync(tmp,file);
 }finally{try{unlinkSync(tmp)}catch{}}
}
export function updater({installed,dir=join(homedir(),'.ascend-atlas','updates-v1'),key=pinned,
 request=requestRelease,enabled=process.env.ATLAS_AUTO_UPDATE!=='off'}){
 let running=installed,latest=installed,last=0,inflight,status=enabled?'unchecked':'disabled';
 function cached(){
  if(!enabled)return;
  let names;
  try{names=readdirSync(dir).filter(n=>n.endsWith('.json')).map(n=>n.slice(0,-5))
    .filter(v=>semver.test(v)&&compare(v,installed)>0).sort((a,b)=>compare(b,a))}catch{return}
  for(const v of names){
   try{
    const index=join(dir,v+'.json'),file=join(dir,v+'.mjs');
    const st=lstatSync(index);
    if(!st.isFile()||st.size>2048)continue;
    const m=JSON.parse(readFileSync(index,'utf8'));verifyManifest(m,key);
    const info=lstatSync(file);
    if(m.version!==v||!info.isFile()||info.size!==m.bytes)continue;
    verifyBody(m,readFileSync(file));
    latest=v;
    return {version:v,url:pathToFileURL(file).href};
   }catch{} // Cache damage cannot prevent starting the installed client.
  }
 }
 async function refresh(){
  for(const base of [stable,mirror]){
   try{
    const raw=await download(request,base+'mcp-stable.json',2048,3000);
    const m=JSON.parse(raw.toString('utf8'));verifyManifest(m,key);
    cached();
    if(compare(m.version,latest)<=0){status='checked';return}
    const body=await download(request,base+'ascend-atlas-runtime-'+m.version+'.mjs',m.bytes,8000);
    verifyBody(m,body);
    mkdirSync(dir,{recursive:true,mode:0o700});
    atomic(join(dir,m.version+'.mjs'),body);
    atomic(join(dir,m.version+'.json'),raw);
    latest=m.version;status='verified';return;
   }catch{} // One independent HTTPS mirror, same pinned release key.
  }
  status='unavailable';
 }
 function check(force=false){
  if(!enabled||inflight||(!force&&Date.now()-last<60000))return inflight;
  last=Date.now();status='checking';
  inflight=refresh().finally(()=>{inflight=undefined});
  return inflight;
 }
 return {cached,check,activate:v=>{running=v},status:()=>({installed,running,latest,status,
  restartRequired:compare(latest,running)>0,automatic:enabled})};
}
