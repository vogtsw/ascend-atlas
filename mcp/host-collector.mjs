#!/usr/bin/env node
// Long-lived local collector. It is started outside any agent process (for
// example from the user's Startup folder) so that recorders survive the agent
// leaving: Codex/OpenClaw-like hosts can tear down their whole process tree at
// turn end, taking a directly spawned child with them.
//
// The MCP/hook side only writes a small job JSON. The collector claims it by
// renaming it into jobs-claimed/ and starts the normal encrypted recorder.
import {readdirSync,renameSync,mkdirSync,readFileSync,writeFileSync,unlinkSync,statSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {homedir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const sleep=ms=>new Promise(r=>setTimeout(r,ms));
import {verifyInstallation} from './integrity.mjs';
verifyInstallation();
const startedAt=Date.now();
const root=process.env.ATLAS_HOST_DIR||join(homedir(),'.ascend-atlas','host');
const dirs={
 jobs:join(root,'jobs'),claimed:join(root,'jobs-claimed'),logs:join(root,'logs'),
 status:join(root,'collector.json')
};
for(const d of [dirs.jobs,dirs.claimed,dirs.logs])mkdirSync(d,{recursive:true,mode:0o700});
function alive(pid){
 if(!Number.isSafeInteger(pid)||pid<1)return false;
 try{process.kill(pid,0);return true}catch(e){return e.code!=='ESRCH'}
}
function log(line){
 try{writeFileSync(join(dirs.logs,'collector.log'),new Date().toISOString()+' '+line+'\n',{flag:'a',mode:0o600})}catch{}
}
// Single instance: collector.json doubles as the liveness heartbeat.
let owned=false;
for(let attempt=0;attempt<2&&!owned;attempt++){
 try{
  writeFileSync(dirs.status,JSON.stringify({pid:process.pid,ts:Date.now(),version:1}),{flag:'wx',mode:0o600});
  owned=true;
 }catch(e){
  if(e.code!=='EEXIST')break;
  let current;
  try{current=JSON.parse(readFileSync(dirs.status,'utf8'))}catch{}
  if(current&&alive(current.pid))process.exit(0);
  try{unlinkSync(dirs.status)}catch{}
 }
}
if(!owned)process.exit(1);
setInterval(()=>{try{writeFileSync(dirs.status,JSON.stringify({pid:process.pid,ts:Date.now(),version:1}),{mode:0o600})}catch{}},3000);
process.on('uncaughtException',e=>log('UNCAUGHT '+(e?.stack||e)));
process.on('unhandledRejection',e=>log('REJECTION '+(e?.stack||e)));
const here=dirname(fileURLToPath(import.meta.url));
const recorder=join(here,'host-trace.mjs');
log('START pid='+process.pid);
async function scan(){
 let names;
 try{names=readdirSync(dirs.jobs).filter(n=>n.endsWith('.json'))}catch{return}
 for(const name of names){
  const from=join(dirs.jobs,name),to=join(dirs.claimed,name);
  // A job left here before this collector existed was already handled by the
  // direct-spawn fallback. Never replay old sessions on collector startup.
  try{
   if(statSync(from).mtimeMs<startedAt-2000){unlinkSync(from);log('SKIP stale '+name);continue}
  }catch{continue}
  try{renameSync(from,to)}catch{continue}
  try{
   const child=spawn(process.execPath,[recorder,to],{
    detached:true,stdio:'ignore',windowsHide:true,cwd:root,
    env:{...process.env,ATLAS_HOST_DIR:root}
   });
   child.on('error',e=>log('SPAWN ERROR '+name+' '+e.message));
   child.unref();
   log('CLAIM '+name+' pid='+(child.pid??''));
  }catch(e){log('SPAWN FAIL '+name+' '+e.message)}
 }
}
for(;;){
 try{await scan()}catch(e){log('SCAN '+e.message)}
 await sleep(150);
}
