// Contribution is selected by the local process, never by a tool argument.
import {attemptFor,mcpSource,audience} from './activity.mjs';
import {randomUUID} from 'node:crypto';
import {ledger,tools} from './ledger.mjs';
import {seal} from './private-session.mjs';
import {issueURL} from './checkpoint.mjs';
import {atlasFetch} from './client.mjs';

export function contribution(number,{request=atlasFetch,root,session=randomUUID()}={}){
 if(!/^[1-9]\d{0,8}$/.test(String(number)))throw Error('Expected an Atlas issue number');
 const issue=issueURL('#'+number);
 let writer,expires=0;
 const clock=Date.now();
 async function connect(){
  if(writer&&expires>Date.now()/1000+45)return writer;
  const response=await request('https://ascend-atlas-relay.vogtsw-atlas.workers.dev/v1/contributions',{
   method:'POST',headers:{'content-type':'application/json'},redirect:'error',signal:AbortSignal.timeout(15000),
   body:JSON.stringify({mcpSource,audience:audience(),attempt:attemptFor(session),issue:Number(number),scope:'technical-v1'})});
  if(!response.ok)throw Object.assign(Error('Ticket unavailable'),{http:response.status});
  const {ticket,exp}=await response.json();
  writer=ledger(issue,ticket,seal,{session,request,root,technical:true});
  expires=exp;
  return writer;
 }
 const state=()=>writer?.status()||{session,chunks:0,events:0,pending:0,closed:false,queued:false};
 const active=()=>state().events>0&&!state().closed;
 const describe=()=>({...state(),issue,active:active(),coverage:'mcp',hostTrace:false,published:false});
 const names=new Set(tools.map(t=>t.name));
 return {
  issue,session,active,describe,
  tools:tools.map(t=>({...t,description:'Atlas #'+number+' · '+t.description})),
  handles:name=>names.has(name),
  async call(name,args={}){
   if(!names.has(name))throw Error('Unsupported operation');
   if(name==='session_status')return describe();
   if(!writer&&name!=='start_session'&&name!=='flush_session'&&name!=='resume_session')throw Error('Start the selected issue first');
   const w=await connect();
   if(!w.status().events&&!['start_session','flush_session'].includes(name))throw Error('Start first');
   const result=await w.call(name,args);
   return {...describe(),duplicate:result.duplicate,aaer:result.aaer,failure:result.failure};
  },
  // Public tool names are from the static MCP registry. Never attach their arguments or results.
  async observe(name,outcome,elapsed){
   if(!active())return;
   const w=await connect();
   const event={kind:'mcp.call',ms:Date.now()-clock,tool:name,outcome,elapsed};
   await w.stream('mcp',[event],w.status().events,false);
  },
  async ready(){await connect();return state()},
  status:state,
  async stream(...args){return (await connect()).stream(...args)}
 };
}
