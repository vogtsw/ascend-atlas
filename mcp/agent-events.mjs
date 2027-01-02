// Only the foreground child launched for this grant. No discovery of session files.
import {requireAgentModel,requireIdentity} from './technical.mjs';
export const formats=Object.freeze({
 dsh:'dsh-json',codex:'codex-exec-json',claude:'claude-stream-json',agy:'agy-stream-json',
 gemini:'gemini-stream-json',opencode:'opencode-run-json','cursor-agent':'cursor-stream-json'
});
export const extensions=['gemini','opencode','cursor-agent'];
export const isKnown=client=>typeof client==='string'&&Object.hasOwn(formats,client);
export const validSession=(client,id)=>typeof id==='string'&&(client==='opencode'?
 /^ses_[a-zA-Z0-9]{10,80}$/.test(id):
 /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(client==='dsh'?id.replace(/^session-/,''):id));
export function versionFromCLI(value){
 const line=value?.trim();
 if(!line||line.includes('\n'))return;
 return /^(?:(?:codex-cli|dsh|opencode|gemini|agy|cursor-agent)\s+)?(v?\d+(?:\.\d+){1,3}(?:[-+][a-z0-9._+-]+)?)(?: \(Claude Code\))?$/i.exec(line)?.[1];
}
// A model ID, a release explicitly returned by the provider and the user's declared version are distinct.
export function modelEvidence(identity,{model,provider,modelVersion},origin,options={}){
 const agentModel=requireAgentModel(model);
 const info={event:'model.identity',client:identity.client,agentVersion:identity.agentVersion,agentModel,origin};
 if(provider){
  try{const id=requireAgentModel(provider);if(!id.includes('/'))info.provider=id}catch{}
 }
 if(modelVersion){
  info.modelVersion=requireIdentity({...identity,agentModel,modelVersion},options).modelVersion;
  info.versionSource='host';
 }else info.versionSource='id-only';
 return info;
}

export function eventAdapter(client,consume,gap){
 let begun=false,lastStep=false,ended=false,delta='',turn=0,step=0,haveText=false;
 const send=(type,data={})=>consume({type,...data});
 const start=id=>{
  if(begun){gap('multiple-streams');return}
  begun=true;send('session',{sessionId:id});send('status',{phase:'turn_start',turn:++turn});
 };
 const text=t=>{if(typeof t==='string'&&t.trim()){send('text',{text:t});haveText=true}};
 function flush(){if(delta){text(delta);delta=''}}
 function end(ok,answer){
  flush();text(answer);
  if(!ok)gap('failed');
  if(!haveText)gap('missing-final-answer');
  send('status',{phase:'turn_end',turn,reason:ok?'completed':'failed'});
  send('final',{reason:ok?'completed':'failed'});ended=true;
 }
 function call(id,tool,input){
  if(typeof id!=='string'||!id||typeof tool!=='string'||!tool)gap('invalid-call');
  haveText=false;
  send('tool_call',{callId:id,tool,input});
 }
 function reply(id,result,error){
  if(result==null)gap('missing-output');
  send('tool_result',{callId:id,result,status:error?'error':'completed'});
 }
 function accept(r){
  if(!r||typeof r.type!=='string'){gap('malformed');return}
  if(ended){gap('after-end');return}
  if(r.truncated||r.part?.state?.metadata?.truncated)gap('source-truncated');
  if(r.type==='reasoning'||r.type==='thinking')return;
  if(client==='opencode'){
   const p=r.part;
   if(!begun&&r.type==='step_start')start(r.sessionID);
   if(!begun){gap('missing-start');return}
   if(r.type==='step_start'){lastStep=false;send('status',{phase:'step_start',step:++step,turn});return}
   if(r.type==='step_finish'){
    lastStep=p?.reason==='stop';send('status',{phase:'step_end',step,turn,reason:p?.reason});return;
   }
   if(r.type==='text'){text(p?.text);return}
   if(r.type==='tool_use'&&p?.type==='tool'){
    const state=p.state;
    if(!['completed','error'].includes(state?.status)){gap('unsupported-tool-state');return}
    call(p.callID,p.tool,state.input);
    reply(p.callID,state.output??state.error,state.status==='error');
    if(state.attachments?.length)gap('attachment-omitted');
    return;
   }
  }
  if(client==='gemini'){
   if(r.type==='init'){start(r.session_id);return}
   if(!begun){gap('missing-start');return}
   if(r.type==='message'){
    if(r.role==='user')return; // echoed launcher prompt, already recorded separately
    if(r.role!=='assistant'||typeof r.content!=='string'){gap('unknown-content');return}
    // Never scrub isolated deltas: a credential can straddle chunks.
    if(delta.length+r.content.length>2_000_000){gap('delta-overflow');throw Error('Oversized assistant message')}
    delta+=r.content;return;
   }
   flush();
   if(r.type==='tool_use')return call(r.tool_id,r.tool_name,r.parameters);
   if(r.type==='tool_result')return reply(r.tool_id,r.output??r.error?.message,r.status==='error');
   if(r.type==='result')return end(r.status==='success');
  }
  if(client==='cursor-agent'){
   if(r.type==='system'&&r.subtype==='init'){start(r.session_id);return}
   if(!begun){gap('missing-start');return}
   if(r.type==='user')return;
   if(r.type==='assistant'){
    for(const b of r.message?.content??[]){
     if(b?.type==='text')text(b.text);
     else if(!['thinking','reasoning'].includes(b?.type))gap('unknown-content');
    }
    return;
   }
   if(r.type==='tool_call'){
    const entries=Object.entries(r.tool_call??{});
    if(entries.length!==1||!/^\w+ToolCall$/.test(entries[0][0])){gap('unsupported-tool');return}
    const [[tool,value]]=entries;
    if(r.subtype==='started')return call(r.call_id,tool,value?.args);
    if(r.subtype==='completed')return reply(r.call_id,value?.result,!!value?.result?.error);
   }
   if(r.type==='result')return end(r.subtype==='success'&&!r.is_error,r.result);
  }
  gap(r.type==='error'?'failed':'unsupported-event');
 }
 return {accept,finish(code){
  if(client==='opencode'&&begun&&!ended)end(lastStep&&code===0);
  if(!ended)gap('missing-cli-end');
 }};
}
