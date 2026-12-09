const ASSETS = /* ASSETS */ {};
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin',
  'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"};
const json=(status,value)=>new Response(JSON.stringify(value),{status,headers:{...headers,'Content-Type':'application/json; charset=utf-8'}});
function offline(api=false){
  if(api)return json(503,{error:'朋友的电脑服务暂时离线，记录仍会保留，请稍后再试。'});
  return new Response('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>我的一个许飞朋友</title><body style="background:#f7f5ef;color:#365b49;font-family:system-ui;line-height:2"><main style="max-width:420px;margin:12vh auto;padding:28px"><div style="font-family:serif;font-size:40px">飞</div><h1 style="font-size:25px;font-weight:400">稍等一会儿，再接着聊</h1><p>朋友的电脑服务暂时离线，记录仍会保留。稍后重新打开这个地址就好，不需要换链接。</p><a href="" style="color:#365b49">重新打开</a></main></body></html>',{status:503,headers:{...headers,'Content-Type':'text/html; charset=utf-8','Retry-After':'15'}});
}
const validOrigin=value=>typeof value==='string'&&/^https:\/\/[a-z0-9-]+(?:\.app)?\.(?:lhr\.life|localhost\.run)$/.test(value);
async function authorized(request,secret){
  if(!secret)return false;const actual=request.headers.get('authorization')||'';
  const digest=async value=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)));
  const [a,b]=await Promise.all([digest(actual),digest('Bearer '+secret)]);let difference=0;for(let i=0;i<a.length;i++)difference|=a[i]^b[i];return difference===0;
}
export function createEntry({fetcher=fetch,now=Date.now,assets=ASSETS}={}){
  return async(request,env)=>{
    const url=new URL(request.url),p=url.pathname,api=p.startsWith('/api/');
    try{
      if(p==='/_bridge/route'){
        if(request.method!=='POST'||!await authorized(request,env.BRIDGE_KEY))return json(403,{error:'Forbidden'});
        if(!env.ROUTES)return json(503,{error:'Route storage unavailable'});
        if(Number(request.headers.get('content-length')||0)>4096)return json(413,{error:'Too large'});
        const body=await request.json();
        if(!validOrigin(body.origin)||!Number.isFinite(body.at)||Math.abs(now()-body.at)>60000)return json(400,{error:'Invalid route'});
        const prior=await env.ROUTES.get('live-route.json');const saved=prior?await prior.json():null;
        if(saved&&saved.client_at>body.at)return json(409,{error:'Stale route'});
        await env.ROUTES.put('live-route.json',JSON.stringify({origin:body.origin,client_at:body.at,expires:now()+180000}));
        return json(200,{ok:true});
      }
      if(p==='/_entry/health')return json(200,{service:'xufei-friend-entry',status:'ok'});
      const mutating=!['GET','HEAD'].includes(request.method),origin=request.headers.get('origin');
      if((origin&&origin!==url.origin)||(mutating&&origin!==url.origin))return json(403,{error:'请求来源不允许，请从内测页面发起操作。'});
      if(mutating&&request.headers.get('sec-fetch-site')==='cross-site')return json(403,{error:'请求来源不允许。'});
      if(request.method==='GET'&&assets[p]){
        const binary=atob(assets[p].data),bytes=new Uint8Array(binary.length);for(let i=0;i<bytes.length;i++)bytes[i]=binary.charCodeAt(i);
        return new Response(bytes,{headers:{...headers,'Content-Type':assets[p].type}});
      }
      // Public frontend files contain no records or credentials. Personalized
      // requests and admission still use the existing authorization gateway.
      const allowed=p==='/'||p==='/privacy'||p==='/favicon.ico'||/^\/invite\/[a-f0-9]{64}$/.test(p)||p==='/materials/article'||p==='/materials/original.jpg'
        ||/^\/api\/auth\/(me|register|login|logout|password|recovery-code|recover|delete)$/.test(p)||p==='/api/model-config'||p==='/api/data/export'||p==='/api/health'||p==='/api/bootstrap'||p==='/api/conversations'||p==='/api/chat'||p==='/api/import-legacy'||p==='/api/memory-settings'
        ||/^\/api\/conversations\/[a-f0-9-]+\/messages$/.test(p)||/^\/api\/generations\/[a-f0-9-]+\/stop$/.test(p)||/^\/api\/memories(?:\/[a-f0-9-]+(?:\/source)?)?$/.test(p);
      if(!allowed)return json(404,{error:'页面不存在'});
      if(!env.ROUTES)return offline(api);
      const stored=await env.ROUTES.get('live-route.json'),route=stored?await stored.json():null;
      if(!route||!validOrigin(route.origin)||route.expires<=now())return offline(api);
      const outgoing=new Headers({'Accept-Encoding':'identity'});
      for(const name of ['cookie','content-type','sec-fetch-site','user-agent']){const value=request.headers.get(name);if(value)outgoing.set(name,value);}
      if(origin||mutating)outgoing.set('Origin',route.origin);
      const response=await fetcher(route.origin+p+url.search,{method:request.method,headers:outgoing,body:mutating?request.body:undefined,redirect:'manual',signal:AbortSignal.timeout(100000),...(mutating?{duplex:'half'}:{})});
      const type=response.headers.get('content-type')||'';
      if(response.status>=500||(!type&&!response.headers.get('location')))return offline(api);
      if(api&&!type.includes('application/json')&&!type.includes('text/event-stream'))return offline(true);
      const safe=new Headers(headers);
      for(const name of ['content-type','location','x-accel-buffering']){const value=response.headers.get(name);if(value)safe.set(name,value);}
      const setCookies=typeof response.headers.getSetCookie==='function'?response.headers.getSetCookie():response.headers.getAll('Set-Cookie');
      for(const value of setCookies)safe.append('Set-Cookie',value);
      const location=safe.get('location');if(location&&!location.startsWith('/'))return offline(api);
      return new Response(response.body,{status:response.status,headers:safe});
    }catch{return offline(api);}
  };
}
export default {fetch:createEntry()};
