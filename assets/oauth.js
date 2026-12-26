'use strict';
{
 const query=new URLSearchParams(location.search);
 history.replaceState(null,'',location.pathname);
 const state=query.get('state');
 if(/^[\w-]{43}$/.test(state)){
   const channel=new BroadcastChannel('atlas-'+state);
   channel.postMessage({state,code:query.get('code')});
   channel.close();
   setTimeout(()=>window.close(),300);
 }
}
