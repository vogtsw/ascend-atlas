const origin='https://vogtsw.github.io';
const callback=origin+'/ascend-atlas/oauth.html';
const target='https://api.github.com/repos/vogtsw/ascend-atlas/issues';
const headers={
  'Access-Control-Allow-Origin':origin,
  'Access-Control-Allow-Methods':'POST, OPTIONS',
  'Access-Control-Allow-Headers':'Content-Type',
  'Cache-Control':'no-store',
  'X-Content-Type-Options':'nosniff'
};
const reply=(status,data={})=>Response.json(data,{status,headers});
const titlePattern=/^\[(?:(?:社区提问|社区任务|模型实测):[a-z0-9-]{1,80}|论文投稿|论文更正|适配线索|真机复现|性能优化|纠错或补充)\] \S/;

export default {
  async fetch(request,env){
    const url=new URL(request.url);
    if(url.pathname!=='/publish')return reply(404);
    if(request.headers.get('Origin')!==origin)return reply(403);
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
    if(request.method!=='POST')return reply(405);
    if(!env.CLIENT_ID||!env.CLIENT_SECRET)return reply(503);
    if(request.headers.get('content-type')!=='application/json')return reply(415);
    const size=Number(request.headers.get('content-length'));
    if(!size || size>32768)return reply(413);
    const data=await request.json().catch(()=>null);
    const {code,verifier,title,body}=data||{};
    if(typeof code!=='string'||!/^[\w-]{8,256}$/.test(code)||
       typeof verifier!=='string'||!/^[\w-]{43}$/.test(verifier)||
       typeof title!=='string'||title.length>256||/[\r\n]/.test(title)||!titlePattern.test(title)||
       typeof body!=='string'||body.length>6000||!body.startsWith('- '))return reply(400);
    // Each preview uses a fresh one-time authorization code. Never cache or log credentials.
    let publishing=false;
    try{
      const exchange=await fetch('https://github.com/login/oauth/access_token',{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
        headers:{Accept:'application/json','Content-Type':'application/json'},
        body:JSON.stringify({client_id:env.CLIENT_ID,client_secret:env.CLIENT_SECRET,
          code,code_verifier:verifier,redirect_uri:callback})
      });
      if(!exchange.ok)return reply(502);
      const token=(await exchange.json()).access_token;
      if(!token)return reply(401);
      publishing=true;
      const result=await fetch(target,{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
        headers:{Authorization:'Bearer '+token,'User-Agent':'Ascend-Atlas',
          Accept:'application/vnd.github+json','Content-Type':'application/json'},
        body:JSON.stringify({title,body})
      });
      if(result.status!==201)return reply(result.status>=500?504:result.status===422?422:403);
      const item=await result.json();
      return reply(201,{number:item.number,login:item.user.login});
    }catch{return reply(publishing?504:502)}
  }
};
