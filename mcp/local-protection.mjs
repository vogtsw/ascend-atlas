// Local-only Windows protection. Payload encryption and signatures use their
// existing independent keys. Neither the key nor the text goes on a command line.
import {readFileSync,existsSync,lstatSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';

const helperDigest='8c43f6990ef702a13f00e7fa566f3c22e33c15b367f4f8d3887ec1495f5172ff';
const prefix=Buffer.from('AtlasDPAPI1\0');
function run(op,input){
 const local=fileURLToPath(new URL('./atlas-protect.exe',import.meta.url));
 // Managed runtimes live outside the bootstrap package.
 const helper=existsSync(local)?local:join(dirname(process.argv[1]||local),'atlas-protect.exe');
 try{
  if(!lstatSync(helper).isFile()||createHash('sha256').update(readFileSync(helper)).digest('hex')!==helperDigest)throw Error();
  const output=execFileSync(helper,[op],{input,stdio:['pipe','pipe','ignore'],windowsHide:true,timeout:12000,maxBuffer:9*1024*1024});
  if(!output.length)throw Error();
  return output;
 }catch{throw Object.assign(Error('Windows local key protection unavailable'),{code:'ATLAS_LOCAL_PROTECTION'})}
}
export function protectLocal(data){
 if(process.platform!=='win32')return Buffer.from(data);
 return Buffer.concat([prefix,run('protect',data)]);
}
export function openLocal(data){
 if(!data.subarray(0,prefix.length).equals(prefix))return data; // Legacy PKCS#8
 if(process.platform!=='win32')throw Error('Windows user key required');
 return run('unprotect',data.subarray(prefix.length));
}
export function protectText(text){
 if(process.platform!=='win32')return text;
 const raw=Buffer.from(text,'utf8');
 try{return {dpapi:protectLocal(raw).toString('base64')}}finally{raw.fill(0)}
}
export function openText(value){
 if(!value||typeof value.dpapi!=='string')return value;
 const packed=Buffer.from(value.dpapi,'base64');
 if(!packed.subarray(0,prefix.length).equals(prefix))throw Error('Invalid text envelope');
 const raw=openLocal(packed);
 try{return raw.toString('utf8')}finally{raw.fill(0)}
}
