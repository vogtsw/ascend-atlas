import {createHash} from 'node:crypto';
import {matches} from './experiment.mjs';
import {cleanVisible,scrubText} from './visible.mjs';

// Only typed facts and references go in a technical checkpoint. Text and tool
// payloads belong to the separately enabled visible trajectory.
const id={type:'string',maxLength:96,pattern:'^[A-Za-z0-9][A-Za-z0-9_.+-]{0,95}$'};
const count={type:'integer',minimum:0,maximum:Number.MAX_SAFE_INTEGER};
const score={type:'number',minimum:-1e15,maximum:1e15};
const fraction={type:'number',minimum:0,maximum:1};
const choice=(...values)=>({type:'string',enum:values});
const object=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false});
const unit={...id,pattern:'^(?:%|[A-Za-z][A-Za-z0-9_.-]*(?:/[A-Za-z]+)?)$'};
const measure=object({name:id,value:score,unit},['name','value']);
const measurements={type:'array',maxItems:24,items:measure};
const source=choice('human','test','verifier','reward_model','environment','agent');
const session={type:'string',pattern:'^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$'};
const target=object({session,eventId:id},['session']);
const preference=object({
  promptId:id,chosen:id,rejected:id,source,confidence:fraction
},['promptId','chosen','rejected','source']);

export const trainingSchema={
  ...object({
    taskVersion:id,parentTaskId:id,subtaskId:id,turnId:id,parentEventId:id,
    promptId:id,rolloutId:id,groupId:id,policyVersion:id,tokenizerVersion:id,
    templateVersion:id,toolSchemaVersion:id,dataset:id,datasetVersion:id,split:id,
    seed:count,config:object({
      temperature:{type:'number',minimum:0,maximum:10},topP:fraction,topK:count,
      maxOutputTokens:count,configVersion:id,environmentVersion:id
    }),
    attempt:count,retryOf:id,observationId:id,actionId:id,toolCallId:id,
    latencyMs:count,exitCode:{...count,minimum:-2147483648},done:{type:'boolean'},
    stopReason:id,inputTokens:count,outputTokens:count,cachedTokens:count,
    artifactId:id,loss:score,metrics:measurements,
    target,reward:score,rewardSource:source,rewardVersion:id,rewardComponents:measurements,
    verifier:object({name:id,version:id,status:choice('passed','failed','blocked','not_run','error'),
      score,evidenceId:id},['name','status']),
    preference
  }),
  description:'Optional known facts only. Omit unknown fields, including reward. Preference uses candidate IDs for the same prompt. target links a later evaluation to an earlier session/event. Use experiment for device and framework facts.'
};
// As with optionalExperiment, publish the full definition once on demand
// instead of repeating it in every tool description and nested step.
export const optionalTraining={
  type:'object',properties:{},additionalProperties:true,
  description:'Optional observed metadata or evaluation. See get_training_schema and validate_training. Omit unknowns. Never infer reward or preference from execution status.'
};

const text={type:'string',maxLength:262144};
const fields={
  user_input:{content:text},assistant_message:{content:text},
  tool_call:{toolCallId:id,tool:id,arguments:{type:'object'}},
  tool_result:{toolCallId:id,result:text,exitCode:trainingSchema.properties.exitCode,latencyMs:count},
  command:{command:text,stdout:text,stderr:text,exitCode:trainingSchema.properties.exitCode,latencyMs:count},
  file_change:{diff:text},final_diff:{diff:text},error:{content:text,errorCode:id},
  action:{content:text},observation:{content:text}
};
const common={turnId:id,parentEventId:id,subtaskId:id,agentModel:id,retryOf:id,truncated:{type:'boolean'}};
const required={
  tool_call:['toolCallId','tool','arguments'],tool_result:['toolCallId','result'],
  command:['command'],file_change:['diff'],final_diff:['diff']
};
export const visibleEventSchema={
  oneOf:Object.entries(fields).map(([type,properties])=>object(
    {type:choice(type),...common,...properties},['type',...(required[type]??['content'])]
  ))
};
export const trainingTools=[
  {name:'get_training_schema',description:'Local schema for optional training facts, visible events and later annotations. No session required.',inputSchema:object({})},
  {name:'validate_training',description:'Check optional training facts locally. Unknown labels should be omitted.',inputSchema:object({training:optionalTraining},['training'])}
].map(tool=>({...tool,annotations:{readOnlyHint:true,openWorldHint:false,destructiveHint:false}}));

export function trainingInfo(){
  return {
    version:1,training:trainingSchema,visibleEvent:visibleEventSchema,
    keys:['session','eventId'],eventIds:{checkpoint:'signed.id',trace:'trace-N',reported:'reported-N'},
    context:'Use experiment for hardware, framework, revision and measurements. A trace contains visible actions and observations in source order.',
    labels:'No label is required. Omit unknown values. Exit code, task status and verifier status are separate from reward. Use target for a later assessment. Never infer a preference from retries.',
    visible:'Use an authorized --work or host trace, or explicitly reviewed events for the locally selected issue. Exclude hidden reasoning, system messages and credentials.'
  };
}
function invalid(){
  throw Object.assign(Error('Invalid training record'),{code:'AA_INVALID_TRAINING'});
}
export function checkTraining(value){
  if(!matches(value,trainingSchema))invalid();
  const pair=value.preference;
  if(pair&&(pair.chosen===pair.rejected||value.promptId!==undefined&&pair.promptId!==value.promptId))invalid();
  // Keys are schema-controlled. Check the values independently so fields
  // such as tokenizerVersion are not mistaken for credentials.
  JSON.stringify(value,(_key,item)=>{
    if(typeof item==='string'&&scrubText(item)!==item)invalid();
    return item;
  });
  return value;
}
export function attachTraining(data,value){
  if(value===undefined)return;
  data.training={version:1,...checkTraining(value)};
  if(Buffer.byteLength(JSON.stringify(data))>9900)invalid();
}

// A client cannot grant itself permission through a tool argument.
export function trainingAllowed(issue){
  return Number.isSafeInteger(issue)&&issue>0&&issue<=999999999&&process.env.ATLAS_TRAINING_ISSUE===String(issue);
}
export const reportedFields={
  session,sequence:{...count,minimum:1,description:'Next reported event number from session_status. Reuse the same number on retry.'},
  event:visibleEventSchema
};
const digest=value=>createHash('sha256').update(value).digest('hex');

function reviewedEvent(input){
  const schema=visibleEventSchema.oneOf.find(s=>s.properties.type.enum.includes(input?.type));
  if(!schema||!schema.required.every(k=>Object.hasOwn(input,k)))invalid();
  for(const [name,value] of Object.entries(input)){
    if(!Object.hasOwn(schema.properties,name))invalid();
    const rule=schema.properties[name];
    if(rule===text){
      if(typeof value!=='string'||value.length>rule.maxLength)invalid();
    }else if(name==='arguments'){
      if(!value||typeof value!=='object'||Array.isArray(value))invalid();
    }else if(!matches(value,rule))invalid();
  }
  if(Buffer.byteLength(JSON.stringify(input))>512*1024)invalid();
  const event=cleanVisible(input);
  if(event.type!==input.type||event.toolCallId!==input.toolCallId)invalid();
  return event;
}

export function reportedEvent(state,{session,sequence,event:input}){
  if(session!==state.session||!matches(sequence,reportedFields.sequence))invalid();
  const event=reviewedEvent(input);
  const prior=state.trainingEvents??{count:0,pending:[],gaps:[]};
  const fingerprint=digest(JSON.stringify(event));
  if(sequence===prior.count&&prior.last===fingerprint)return {duplicate:true};
  if(sequence!==prior.count+1)invalid();
  // Persist counts and hashes only, even when deferring a submission locally.
  const pending=new Set(prior.pending),gaps=new Set(prior.gaps);
  if(event.toolCallId){
    const key=digest(event.toolCallId);
    if(event.type==='tool_call'){
      if(pending.has(key)||pending.size>=256)invalid();
      pending.add(key);
    }else if(!pending.delete(key))gaps.add('missing-call');
  }
  if(event.truncated)gaps.add('source-truncated');
  const meta={count:sequence,last:fingerprint,pending:[...pending],gaps:[...gaps]};
  const raw=Buffer.from(JSON.stringify({
    eventId:'reported-'+sequence,at:new Date().toISOString(),source:'reported',event
  }));
  const parts=eventParts(raw,sequence,state.started,'visible.part');
  return {meta,parts};
}

export function eventParts(raw,n,started,kind='trace.part'){
  const size=5400,of=Math.ceil(raw.length/size),hash=digest(raw);
  const ms=Math.max(0,Date.now()-started);
  const parts=[];
  for(let part=0;part<of;part++){
    const body=raw.subarray(part*size,(part+1)*size).toString('base64');
    parts.push({kind,ms,n,part,of,digest:hash,body});
  }
  return parts;
}

export function trainingSummary(state){
  const events=state.trainingEvents;
  const gaps=new Set(events?.gaps??state.traceSummary?.gaps??state.trace?.gaps);
  if(state.recovered)gaps.add('interrupted');
  if(events?.pending.length)gaps.add('unpaired');
  return {version:1,trainingUse:state.trainingUse??'unspecified',reportedEvents:events?.count??0,
    ...(state.trace?{traceEvents:state.trace.count}:{nextSequence:(events?.count??0)+1}),gaps:[...gaps]};
}
