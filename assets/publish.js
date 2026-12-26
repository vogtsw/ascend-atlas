'use strict';
const publisher=(()=>{
 const callback='https://vogtsw.github.io/ascend-atlas/oauth.html';
 let config;
 if(location.origin===new URL(callback).origin && window.BroadcastChannel && crypto.subtle){
   fetch('assets/publisher.json',{cache:'no-cache'}).then(r=>r.json()).then(c=>{
     if(/^[\w.-]{8,80}$/.test(c.clientId||'') &&
       /^https:\/\/ascend-atlas-posts\.[a-z0-9-]+\.workers\.dev$/.test(c.origin))config=c;
   }).catch(()=>{});
 }
 const encode=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
 const random=()=>encode(crypto.getRandomValues(new Uint8Array(32)));
 async function login(button){
   const popup=window.open('about:blank','_blank','popup,width=640,height=760');
   if(!popup)throw Error('请允许登录弹窗，或前往 GitHub 发布。');
   popup.opener=null;
   const verifier=random(),state=random();
   const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier));
   const params=new URLSearchParams({client_id:config.clientId,redirect_uri:callback,state,
     code_challenge:encode(new Uint8Array(digest)),code_challenge_method:'S256'});
   return new Promise((resolve,reject)=>{
     const channel=new BroadcastChannel('atlas-'+state);
     const expiry=Date.now()+300000;
     function finish(code){
       clearInterval(timer);
       channel.close();
       if(code)resolve({verifier,code});
       else reject(Error('登录取消或已超时，草稿仍在。'));
     }
     const timer=setInterval(()=>{
       if(!button.isConnected||Date.now()>=expiry)finish();
     },1000);
     channel.onmessage=({data})=>{if(data?.state===state)finish(data.code)};
     popup.location.replace('https://github.com/login/oauth/authorize?'+params);
   });
 }
 async function publish(auth,title,body){
   const uncertain='发布结果未确认，请先查看 GitHub Issues，避免重复发布。';
   let response;
   try{
     response=await fetch(config.origin+'/publish',{method:'POST',credentials:'omit',redirect:'error',
       signal:AbortSignal.timeout(35000),headers:{'Content-Type':'application/json'},
       body:JSON.stringify({...auth,title,body})});
   }catch{throw Error(uncertain)}
   if(response.status===401)throw Error('登录已过期，请重新登录。');
   if(response.status===403)throw Error('GitHub 拒绝发布，请检查授权或前往 GitHub 提交。');
   if(response.status!==201)throw Error(response.status===504?uncertain:'未能发布，请前往 GitHub 提交。');
   const item=await response.json().catch(()=>null);
   if(!Number.isSafeInteger(item?.number)||item.number<1||!/^[a-zA-Z0-9-]+$/.test(item.login||''))throw Error(uncertain);
   return {number:item.number,title,body,comments:0,user:{login:item.login}};
 }
 return {login,publish,get ready(){return !!config}};
})();
