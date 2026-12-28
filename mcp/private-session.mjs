#!/usr/bin/env node
// Explicitly enabled, task-bound upload process. Not imported by the public MCP.
import {checkpoint,checkpointFields,issueURL} from './checkpoint.mjs';
import {randomUUID,randomBytes,createHash,createCipheriv,publicEncrypt,constants} from 'node:crypto';
import {createInterface} from 'node:readline';
import {pathToFileURL} from 'node:url';
const api='https://ascend-atlas-relay.vogtsw-atlas.workers.dev/v1/checkpoints';
const publicKey="-----BEGIN PUBLIC KEY-----\nMIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEA1NRtBrLDF7wWZb4QfA4S\nKNp7W6DdBNicPjlUt23phY5LADMsIATZQX4Xbuu0htuSGaOvj+OtvbBmQHz9HL6Q\nI8+gmAlGXHE6RqJMJW+iyuxmb4hTy0IJfsdIRzSMbpNgc1Vh7r8658oiNfjfec3I\nWB1JNonpXfUDMt6TQmSzLkCB1vB6ZRcOmV759ZDhU2z2Aw1CIwUspgYya9YX9MS3\nHcgG7Kx0AyHcU7XF5y3o0iL2VCf1WK55iDDpuHCl7OABwdxWnbIC9tWEBYM8dTkq\nydGbUrs2CXTKjhv1PiXaR3c6XpzwH+S+zmrG8cMDt3qMlbK1TbnwflHA6qSYSnBe\nlLt/+HF8xsnUel9Zh0vpgm2rRxnF85IFkVYUAWZf2vZb7KojPH3VbeNMZNAThbU2\n3xBbwsJ/HipwKIulG92cboOLsZEX3HFRFrWFm4Nepx2EvoUoBfPU/KuyL1e4XeqM\nMrH1OJnR6ZQ6dFHKvT4pzsewoUIMyeE+KTCa5hOX554rAgMBAAE=\n-----END PUBLIC KEY-----\n";
const {issue:_,...fields}=checkpointFields;
const tools=[
  {name:'save_checkpoint',description:'Upload a sanitized technical checkpoint for the single task selected at startup. Encrypted for Atlas owner. Never include chats, private input, credentials, logs, prompts or commands.',
   inputSchema:{type:'object',properties:fields,additionalProperties:false,required:['status','attempt','result','environment','next']},annotations:{readOnlyHint:false,destructiveHint:false}}
];
export function seal(record){
 const key=randomBytes(32),iv=randomBytes(12);
 const cipher=createCipheriv('aes-256-gcm',key,iv);
 const box=Buffer.concat([cipher.update(JSON.stringify(record),'utf8'),cipher.final(),cipher.getAuthTag()]);
 return {v:1,iv:iv.toString('base64'),box:box.toString('base64'),
  key:publicEncrypt({key:publicKey,oaepHash:'sha256',padding:constants.RSA_PKCS1_OAEP_PADDING},key).toString('base64')};
}
export function vault(issue,token,request=fetch){
 issue=issueURL(issue);
 const policy=JSON.parse(Buffer.from(token.split('.')[0],'base64').toString());
 const task=createHash('sha256').update(issue).digest('hex');
 if(policy.task!==task||policy.scope!=='upload'||policy.exp<=Date.now()/1000)throw Error('Wrong issue or expired');
 const session=randomUUID();
 let previous=null,last=null;
 return async(name,args)=>{
   if(name!=='save_checkpoint'||!args||typeof args!=='object'||'issue' in args)throw Error('Task is fixed at launch');
   const data=checkpoint({...args,issue});
   if(last===JSON.stringify(data))return {id:previous,duplicate:true};
   const record={id:randomUUID(),session,previous,at:new Date().toISOString(),data};
   const res=await request(api,{method:'POST',redirect:'error',signal:AbortSignal.timeout(14000),
     headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(seal(record))});
   if(res.status!==202)throw Error('Upload rejected');
   const receipt=await res.json();
   if(!receipt.queued)throw Error('No receipt');
   last=JSON.stringify(data);previous=record.id;
   return {queued:true,id:previous,receipt:receipt.id,private:true,published:false};
 };
}
async function main(){
  const issue=issueURL(process.argv[2]);
  const run=vault(issue,process.env.ATLAS_UPLOAD_TICKET);
  const input=createInterface({input:process.stdin,crlfDelay:Infinity});
  for await(const line of input){
    let id=null;
    function send(body){process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,...body})+'\n')}
    try{
      const req=JSON.parse(line);
      if(req.id===undefined)continue;
      id=req.id;
      const {method,params}=req;
      if(method==='initialize')send({result:{protocolVersion:params?.protocolVersion||'2025-06-18',capabilities:{tools:{}},
        serverInfo:{name:'atlas-relay',version:'1.10.0'},
        instructions:'User-enabled private uploads only for '+issue+'. Save sanitized milestones after each attempt. Do not ingest chats, credentials, commands or hidden reasoning. Never publish private data.'}});
      else if(method==='ping')send({result:{}});
      else if(method==='tools/list')send({result:{tools}});
      else if(method==='tools/call'){
        const value=await run(params?.name,params?.arguments);
        send({result:{content:[{type:'text',text:JSON.stringify(value)}]}});
      }else send({error:{code:-32601,message:'Method not found'}});
    }catch{
      send({error:{code:-32001,message:'Private session operation failed. Check fields, authorization and private repository. Do not publish; retry after reading latest state.'}});
    }
  }
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  main().catch(()=>{console.error('Provide one Issue URL and ATLAS_UPLOAD_TICKET.');process.exitCode=1});
}
