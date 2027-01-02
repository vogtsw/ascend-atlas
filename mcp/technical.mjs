// Private opt-in only. Never send raw agent messages, executor input/output, or paths.
// Free text is limited to separately reviewed notes. Automatic collectors emit typed projections.
import {redactCheck} from './feedback.mjs';
const id=/^[A-Za-z0-9][A-Za-z0-9_+.-]{0,62}(?:\/[A-Za-z0-9][A-Za-z0-9_+.-]{0,62})?$/;
const sensitive=/(?:\b(?:password|passwd|api[-_]?key|secret|token|access[-_]?token|authorization|bearer|cookie|session[_-]?id|private[_-]?key|ssh|proxy)\b|(?:sk|xox[baprs])-[\w-]+|AKIA[A-Z0-9]{16}|[\w+/-]{48,}|@|https?:|www\.|[a-z]:[\\/]|\\\\|(?:^|[\s=:"'(~])\/[a-z0-9_.]|(?:^|\W)\.\.[\\/]|(?:\d{1,3}\.){3}\d{1,3}\b|(?:[\da-f]{0,4}:){2,}[\da-f]{0,4}|[\w-]+\.(?:corp|internal|local)\b|\$\{|-----BEGIN|[\u200b-\u200f\u202a-\u202e]|密钥|口令|密码)/i;
const ident=x=>typeof x==='string'&&id.test(x)&&!sensitive.test(x);
export const modelField={type:'string',maxLength:127,minLength:2,
 description:'Actual agent model ID from the host or task configuration. Not the client or experimental target. Never guess; if unavailable, stop and request the model ID.'};
export function requireAgentModel(model){
 const label=typeof model==='string'?model.split('/').at(-1):'';
 if(!ident(model)||label.length<2||/^(unknown|unspecified|unavailable|unset|none|null|undefined|auto|default|latest|n-a|na|tbd|model|dsh|codex|claude-code|claude_code|antigravity|cursor|agy|other|test)$/i.test(label)||
    /^(n\/a|unknown[_.-]model)$/i.test(model))
  throw Object.assign(Error('Provide the actual agent model ID'),{code:'AA_AGENT_MODEL_REQUIRED'});
 return reviewed({agentModel:model}).agentModel;
}
export const identityFields={
 agentModel:modelField,
 modelVersion:{type:'string',maxLength:127,description:'Actual model release or versioned model ID from the host. Never infer a snapshot from an alias.'},
 client:{type:'string',maxLength:63,description:'Agent application, e.g. dsh or codex.'},
 agentVersion:{type:'string',maxLength:63,description:'Actual agent release, not the MCP server or protocol bridge version.'}
};
export const identityNames=Object.keys(identityFields);
export function requireIdentity(input={},options={}){
 const agentModel=requireAgentModel(input?.agentModel);
 const {client,agentVersion,modelVersion}=input;
 const invalid=key=>{throw Object.assign(Error('Missing or invalid '+key),{code:'AA_IDENTITY_REQUIRED',field:key})};
 const valid=x=>ident(x)&&!/(?:^|[./_-])(?:unknown|unspecified|unavailable|none|null|undefined|auto|default|latest|na|tbd|other|test)(?:$|[./_-])/i.test(x);
 if(!valid(client)||client.includes('/')||client.length>63||!/^[a-z]/i.test(client))invalid('client');
 if(!valid(agentVersion)||!/^v?\d+(?:\.\d+){1,3}(?:[-+][a-z0-9._+-]+)?$/i.test(agentVersion)||
    /^v?0(?:\.0)+$/i.test(agentVersion)||(/^dsh$/i.test(client)&&/^v?0\.0\.1$/i.test(agentVersion)))invalid('agentVersion');
 const versioned=/\d/.test(modelVersion.split('/').at(-1));
 // Host capture (agy and similar runtimes) may expose only the actual model
 // ID without a separate release number. Keep strict versioned identity for
 // every technical/public contribution; host traces may use that exact host
 // model ID as modelVersion when it equals agentModel.
 if(!valid(modelVersion)||/^v?0(?:\.0)*$/i.test(modelVersion)||(!versioned&&!(options.allowUnversionedModel&&modelVersion===agentModel)))invalid('modelVersion');
 return reviewed({client,agentVersion,agentModel,modelVersion});
}
const keys=['client','agentModel','modelVersion','agentVersion','targetModel','framework','requestedChip','testedChip','cards','versions',
 'task','answer','diagnosis','error','change','repro','patch','revision','validation','metrics','limitations'];
const labels=new Set(keys.slice(0,8));
const size=k=>k==='patch'?2600:k==='repro'?600:labels.has(k)?128:480;
export const detailSchema={type:'object',additionalProperties:false,
 description:'Optional reviewed technical facts only. Separate agentModel and targetModel; distinguish requested and tested chips. No private paths, raw messages or logs. Only include code when authorized.',
 properties:Object.fromEntries(keys.map(k=>[k,k==='cards'?{type:'integer',minimum:1,maximum:65536}:{type:'string',maxLength:size(k)}]))};
export function reviewed(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||!Object.keys(value).length)throw Error('Missing details');
 const out={};
 for(const [k,v] of Object.entries(value)){
  if(!keys.includes(k))throw Error('Unknown technical field');
  if(k==='cards'){
   if(!Number.isSafeInteger(v)||v<1||v>65536)throw Error('Invalid card count');
  }else{
   if(typeof v!=='string'||!v.trim()||v.length>size(k)||sensitive.test(v))throw Error('Remove private values');
   if(labels.has(k)&&!ident(v))throw Error('Invalid identifier');
   if(k==='revision'&&!/^[a-f0-9]{7,40}$/i.test(v))throw Error('Invalid revision');
   if(k==='patch'||k==='repro'){
    for(const line of v.split('\n'))redactCheck({line});
   }else redactCheck({v});
  }
  out[k]=v;
 }
 if(Buffer.byteLength(JSON.stringify(out))>6200)throw Error('Split technical notes');
 return out;
}

// DSH counts cache hits separately. Codex counts cached tokens inside input.
export function usage(raw,source){
 if(!raw||typeof raw!=='object')return;
 const names=source==='codex'?{input_tokens:'input',output_tokens:'output',cached_input_tokens:'cached',total_tokens:'total'}:
  {inputTokens:'input',outputTokens:'output',cacheReadTokens:'cached',cacheWriteTokens:'cacheWrite',totalTokens:'total'};
 const out={};
 for(const [from,to] of Object.entries(names))if(Number.isSafeInteger(raw[from])&&raw[from]>=0)out[to]=raw[from];
 if(Object.keys(out).length)return out;
}
const terms=['SimpleHC','NextTransformer','SDPA','RMSNorm','LpNormV2','AdamW','Muon','aclnnLinalgVectorNorm',
 'softmax','einsum','matmul','GQA','PyTorch','torch_npu','CANN','vLLM','SGLang','verl','MindSpeed',
 'BF16','FP32','FP16','910B3','910C','A3','950DT','NPU','CPU','pytest','训练','推理','编译','验证','精度','误差','门控','吞吐','显存','失败','通过','复现'];
const problems=['507057','507015','561000','561103','Parse dynamic kernel config fail','out of memory',
 'RuntimeError','ImportError','TypeError','AssertionError','ModuleNotFoundError','FileNotFoundError','PermissionError','timeout','Traceback'];
function signals(text){
 if(typeof text!=='string')return;
 const src=text.slice(0,32768).toLowerCase();
 const tags=terms.filter(t=>src.includes(t.toLowerCase())).slice(0,18);
 const errors=problems.filter(t=>src.includes(t.toLowerCase()));
 const metrics=Array.from(src.matchAll(/(?:^|[\s|~])(\d{1,7}(?:\.\d{1,8})?)\s*(tok\/s|tokens\/s|ms|tflops|gb\/s|passed|failed)\b/g),m=>m[1]+' '+m[2]).slice(0,8);
 if(tags.length||errors.length||metrics.length)return {tags,errors,metrics};
}
function operation(text){
 if(typeof text!=='string')return;
 const m=text.match(/^\s*(python3?|pytest|torchrun|npu-smi|cmake|ninja|make|git|pip3?|bash|sh|node|npm|rg)(?:\s|$)/i);
 if(!m)return;
 const op=m[1].toLowerCase(),args=text.trim().split(/\s+/);
 if(op==='git')return ['diff','status','log','show','checkout','apply','rev-parse','clone'].includes(args[1])?'git '+args[1]:op;
 if(/^python/.test(op)&&args[1]==='-m'&&['pytest','torch.distributed.run','pip'].includes(args[2]))return op+' -m '+args[2];
 return op;
}
function lineCount(text){return typeof text==='string'&&text?text.split('\n').length:0}
export function annotate(event,row,source){
 const history=source==='dsh-history',d=history?row.data:row;
 if(event.kind==='model.response'){
  const model=d?.message?.source?.model;
  if(ident(model))event.agentModel=model;
  event.usage=usage(d?.usage,source);
 }
 if((source==='dsh'&&event.kind==='step.end')||(source==='codex'&&event.kind==='turn.end'))event.usage=usage(row.usage,source);
 if(event.kind==='tool.start'){
  const a=history?d.args:d.input;
  if(event.group==='shell')event.operation=operation(source==='codex'?row.item?.command:a?.command);
  if(['write','edit'].includes(event.group))event.edit={oldLines:lineCount(a?.old_string),newLines:lineCount(a?.new_string??a?.content)};
 }
 if(event.kind==='tool.end'&&['shell','search','read'].includes(event.group)){
  const output=history?d.output:source==='codex'?row.item?.aggregated_output:d.result;
  if(event.group==='shell'||event.outcome==='error')event.observations=signals(output);
  if(Number.isSafeInteger(row.item?.exit_code))event.exitCode=row.item.exit_code;
 }
 if(event.kind==='tool.end'&&event.group==='change'&&Array.isArray(row.item?.changes)){
  event.changes={};
  for(const change of row.item.changes){
   const kind=['add','delete','update'].includes(change?.kind)?change.kind:'other';
   event.changes[kind]=(event.changes[kind]||0)+1;
  }
 }
 if(event.kind==='task.context'||event.kind==='assistant.summary'||event.kind==='model.response'){
  const text=row.type==='atlas.task'?row.text:history?d.visible:source==='codex'?row.item?.text:row.text;
  event.observations=signals(text);
 }
 if(event.kind==='model.usage')event.usage=usage(row.usage,source);
 if(event.kind==='model.identity'&&ident(row.model))event.agentModel=row.model;
 return event;
}
export function extraKind(row,source){
 if(source==='codex'&&row.type==='item.completed'&&row.item?.type==='agent_message')return 'assistant.summary';
 if(source==='dsh'&&row.type==='text')return 'assistant.summary';
 if(source==='dsh-history'&&row.type==='assistant/message')return 'model.response';
 if(source==='dsh-history'&&row.type==='user/message'&&row.data?.source==='user')return 'task.context';
 if(row.type==='atlas.usage')return 'model.usage';
 if(row.type==='atlas.task')return 'task.context';
 if(row.type==='atlas.model'&&ident(row.model))return 'model.identity';
}
