// Only the selected CLI's public JSON event protocol. Never project a transcript,
// internal model messages, environment, opaque attachments or raw stream frames.
const secretKey=/(?:password|passwd|passphrase|pwd|secret|api[_-]?key|access[_-]?key|token|authorization|cookie|credential|private[_-]?key|session[_-]?id|密码|密钥|口令)/i;
const hidden=/^(?:reasoning.*|thinking.*|redacted_thinking|thought.*|signature|chain_of_thought|internal|system_prompt|encrypted_content|env|environment)$/i;
const mask='[REDACTED]';
export function scrubText(s){
 return s.replace(/-----BEGIN [^-\r\n]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-\r\n]*PRIVATE KEY-----|$)/gi,mask)
  .replace(/\[(output truncated|some output was dropped from memory); full output: [^\]\r\n]+\]/gi,'[$1; full output: local only]')
  .replace(/(?:<(?:analysis|thinking|think|reasoning)>)[\s\S]*?(?:<\/(?:analysis|thinking|think|reasoning)>|$)/gi,'[private]')
  .replace(/((?:密码|口令|密钥|访问令牌)\s*(?:是|为|叫作|改成|设为|[:：=])\s*(?:[:：=]\s*)?)(?:"[^"\r\n]*"|'[^'\r\n]*'|“[^”\r\n]*”|[^\r\n，,。；;]+)/gi,'$1[REDACTED]')
  .replace(/((?:password|passwd|passphrase|pwd|secret|api[_-]?key|access[_-]?token)\s+(?:is|equals)\s+)[^\r\n,;]+/gi,'$1[REDACTED]')
  .replace(/((?:sshpass\s+-p|--password=|--passwd=|--token=)\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,'$1[REDACTED]')
  .replace(/((?:https?|ssh|sftp|postgres(?:ql)?|mysql|redis|mongodb):\/\/)[^\s/@]+(?::[^\s/@]*)?@/gi,'$1[REDACTED]@')
  .replace(/(?:authorization|set-cookie|cookie|x-api-key)\s*:\s*[^\r\n]*/gi,mask)
  .replace(/\b(?:bearer|basic)\s+\S+/gi,mask)
  .replace(/((?:[\w-]{0,60}(?:password|passwd|passphrase|pwd|secret|api[_-]?key|access[_-]?key|token|authorization|cookie|credential|private[_-]?key|session[_-]?id)|密码|口令|密钥)["']?\s*(?:[:：=]\s*|\s+))(?:"(?:\\.|[^"\\])*"|'[^']*'|[^\s,;]+)/gi,'$1[REDACTED]')
  .replace(/(?:^|[\s;])(?:sshpass\s+-p|curl\s+-(?:u|U)|--user)\s+(?:"[^"]*"|'[^']*'|\S+)/gi, ' '+mask)
  .replace(/(?:sk-[\w-]{8,}|gh[pousr]_[\w-]+|github_pat_[\w-]+|AKIA[A-Z0-9]{16}|AIza[\w-]{24,}|xox[baprs]-[\w-]+|eyJ[\w-]+\.[\w-]+\.[\w-]+)/g,mask);
}
function clean(v,depth=0){
 if(depth>48)throw Error('Depth');
 if(typeof v==='string')return scrubText(v);
 if(Array.isArray(v))return v.map((x,i)=>i&&typeof v[i-1]==='string'&&/^--?(?:password|passwd|token|api-key|secret)$/i.test(v[i-1])?mask:clean(x,depth+1));
 if(v&&typeof v==='object'){
  if(hidden.test(String(v.type||'')))return '[private]';
  const o=Object.create(null);
  for(const [k,x] of Object.entries(v)){
   if(hidden.test(k))continue;
   o[scrubText(k)]=secretKey.test(k)&&!/(?:tokens|token_count|token_usage)$/i.test(k)?mask:clean(x,depth+1);
  }
  return o;
 }
 return v;
}
const pick=(o,keys)=>Object.fromEntries(keys.split(' ').filter(k=>Object.hasOwn(o,k)).map(k=>[k,o[k]]));
export function visible(client){
 let begun=false,ended=false,started=0,finished=0,texts=0,tools=0;
 const pending=new Set(),gaps=new Set();
 const gap=code=>gaps.add(code);
 function pair(id,begin){
  if(!id||pending.has(id)===begin)gap('tool-pair');
  if(begin){pending.add(id);tools++}else pending.delete(id);
 }
 function fields(blocks){
  if(typeof blocks==='string')return blocks;
  if(!Array.isArray(blocks)){gap('unknown-content');return []}
  const parts=[];
  for(const b of blocks){
   if(hidden.test(b?.type))continue;
   // A text block may be a tool return, not the agent's answer.
   if(b?.type==='text')parts.push({type:'text',text:b.text});
   else if(b?.type==='tool_use'){
    pair(b.id,true);parts.push(pick(b,'type id name input'));
   }else if(b?.type==='tool_result'){
    pair(b.tool_use_id,false);parts.push({...pick(b,'type tool_use_id is_error'),content:fields(b.content)});
   }else gap('unknown-content');
  }
  return parts;
 }
 function parse(r){
  if(!r||typeof r.type!=='string'){gap('malformed');return}
  if(hidden.test(r.type))return;
  const bounded=r.truncated===true||r.item?.truncated===true;
  if(bounded)gap('source-truncated');
  const t=r.type;
  let out;
  if(client==='codex'){
   if(t==='thread.started'){if(begun)gap('multiple-streams');begun=true;out={}}
   else if(t==='turn.started'){started++;ended=false;out={}}
   else if(t==='turn.completed'||t==='turn.failed'){
    finished++;ended=true;if(t==='turn.failed')gap('failed');out=pick(r,'usage error');
   }else if(t==='error'){out={message:r.message};gap('error')}
   else if(['item.started','item.updated','item.completed'].includes(t)){
    const i=r.item||{};
    if(hidden.test(i.type))return;
    if(i.type==='agent_message'){out=pick(i,'id type text');if(t==='item.completed'&&typeof i.text==='string'&&i.text.trim())texts++}
    else if(['command_execution','mcp_tool_call','web_search','file_change','collab_tool_call','todo_list','error'].includes(i.type)){
     if(t==='item.started')pair(i.id,true);
     if(t==='item.completed'){
      if(pending.has(i.id))pair(i.id,false);else tools++;
     }
     out=pick(i,'id type command aggregated_output exit_code status server tool arguments result error query changes action items message text');
     if(i.type==='command_execution'&&t==='item.completed'&&typeof i.aggregated_output!=='string')gap('missing-output');
     if(i.type==='file_change'&&i.changes?.some(c=>typeof c.diff!=='string'&&typeof c.patch!=='string'))gap('diff-unavailable');
     if(i.type==='mcp_tool_call'&&i.result?.content)out.result={...pick(i.result,'structured_content'),content:fields(i.result.content)};
     if(i.type==='collab_tool_call')gap('subagent-not-exported');
    }
   }
  }else if(client==='dsh'){
   if(t==='session'){begun=true;out={}}
   if(t==='status'){
    if(r.phase==='turn_start')started++;
    if(r.phase==='turn_end'){
     finished++;
     const reason=r.reason?.kind??r.reason;
     if(reason&&reason!=='completed')gap('turn-incomplete');
    }
    if(r.phase==='step_start'){pair('step:'+r.step,true);tools--}
    if(r.phase==='step_end')pair('step:'+r.step,false);
    out=pick(r,'phase turn step usage reason');
   }
   if(t==='tool_call'){pair(r.callId,true);out=pick(r,'callId tool input')}
   if(t==='tool_result'){
    pair(r.callId,false);out=pick(r,'callId result status error truncatedStreams');
    if(r.result===undefined&&r.error===undefined)gap('missing-output');
   }
   if(t==='text'||t==='final'){if(r.text?.trim())texts++;out=pick(r,'text reason');if(t==='final')ended=true}
  }else{
   if(t==='system'&&r.subtype==='init'){begun=true;started++;out=pick(r,'subtype model')}
   else if(t==='system'&&['status','compact_boundary'].includes(r.subtype))out=pick(r,'subtype status');
   else if(t==='assistant'||t==='user'){
    const m=r.message||{};
    out={...pick(m,'role model usage stop_reason'),parent:r.parent_tool_use_id,content:fields(m.content)};
   }else if(t==='result'){
    ended=true;finished++;if(r.is_error)gap('failed');
    out=pick(r,'subtype is_error duration_ms num_turns result usage total_cost_usd');
    if(typeof r.result==='string'&&r.result.trim())texts++;
    else gap('missing-final-answer');
   }
  }
  if(!out){gap('unsupported-event');return}
  // Only tool outputs, never a task prompt, command, or assistant discussing truncation.
  const output=t==='tool_result'?out.result:t==='item.completed'?out.aggregated_output??out.result:
   t==='user'&&Array.isArray(out.content)?out.content.filter(b=>b.type==='tool_result'):undefined;
  if(bounded||(output!=null&&/(?:\[truncated(?::|\])|\[output truncated[;\]]|\[some output was dropped from memory;|\d+ tokens truncated|output was truncated\.|truncated output:)/i.test(JSON.stringify(output)))){
   gap('source-truncated');out.sourceTruncated=true;
  }
  return clean({event:t,data:out});
 }
 // A desktop grant during a task read starts inside a real, already open
 // turn. Count this boundary without inventing an earlier user/turn event.
 return {parse,gap,atRead(){
  if(client!=='dsh'||begun||started)throw Error('Invalid read boundary');
  started++;
 },summary(exitCode){
  if(!begun||!ended||!started||started!==finished||!texts)gap('turn-incomplete');
  if(exitCode)gap('interrupted');
  if(pending.size)gap('unpaired');
  if(!tools)gap('no-intermediate-activity');
  return {complete:!gaps.size,gaps:[...gaps],tools};
 }};
}
