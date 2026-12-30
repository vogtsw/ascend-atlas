#!/usr/bin/env node
import {verifyInstallation} from './integrity.mjs';
const installed=verifyInstallation();
const {atlasFetch}=await import('./transport.mjs');
const {updater}=await import('./updater.mjs');
const updates=updater({installed});
const preflight=process.argv.slice(2).at(-1)==='--check-upload';
const pending=preflight?undefined:updates.check(true);
if(pending){
 let timer;
 await Promise.race([pending,new Promise(resolve=>{timer=setTimeout(resolve,1250)})]);
 clearTimeout(timer);
}
const cached=updates.cached();
let runtime;
if(cached){
 try{
  const candidate=await import(cached.url);
  if(candidate.version===cached.version&&typeof candidate.serve==='function')runtime=candidate;
 }catch{} // Incompatible platform: fall back to the installed client.
}
runtime??=await import('./runtime.mjs');
updates.activate(runtime.version);
await runtime.serve(updates,atlasFetch);
