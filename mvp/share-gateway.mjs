import http from 'node:http';
import {createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import {createGzip} from 'node:zlib';

const day=now=>new Date(now).toISOString().slice(0,10);
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const cookies=req=>Object.fromEntries((req.headers.cookie||'').split(';').map(item=>item.trim().split('=')));
const baseHeaders={'Cache-Control':'no-store','Referrer-Policy':'same-origin','X-Content-Type-Options':'nosniff',
  'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"};
const json=(res,status,value)=>{res.writeHead(status,{...baseHeaders,'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value));};
function page(res,status,title,content){
  res.writeHead(status,{...baseHeaders,'Content-Type':'text/html; charset=utf-8'});
  res.end(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · 我的一个许飞朋友</title><body style="margin:0;background:#f7f5ef;color:#365b49;font-family:system-ui;line-height:1.9"><main style="max-width:420px;margin:10vh auto;padding:28px"><div style="font-family:serif;font-size:40px">飞</div><h1 style="font-family:serif;font-size:26px;font-weight:400">${title}</h1>${content}</main></body></html>`);
}
export function newShareState(now=Date.now()){
  return {version:1,secret:randomBytes(32).toString('hex'),invite:randomBytes(32).toString('hex'),inviteExpires:now+7*86400000,guests:{},usage:{day:day(now),used:0}};
}
export function validateShareState(state){
  if(state?.version!==1||!['secret','invite'].every(k=>/^[a-f0-9]{64}$/.test(state[k]||''))||!Number.isFinite(state.inviteExpires)||!state.guests||!state.usage)throw new Error('分享配置损坏，请保留原文件并检查，未开放外网入口。');
}
// The only published service. Neither caller cookies nor forwarded headers become
// local application credentials. Each signed guest maps to its own backend token.
export function createShareGateway({state,origin,upstream='http://127.0.0.1:4174',persist=async()=>{},clock=Date.now,observe=()=>{},limits={guests:20,perGuest:30,total:200}}){
  validateShareState(state);
  const target=new URL(upstream),sign=id=>createHmac('sha256',state.secret).update('guest:'+id).digest('hex');
  const backendToken=id=>createHmac('sha256',state.secret).update('backend:'+id).digest('hex');
  let writes=Promise.resolve();
  const save=()=>{writes=writes.catch(()=>{}).then(()=>persist(state));return writes;};
  const authenticate=req=>{
    const value=cookies(req)['__Host-friend_guest'];
    const match=typeof value==='string'&&value.match(/^([a-f0-9]{32})\.([a-f0-9]{64})$/);
    return match&&equal(match[2],sign(match[1]))&&state.guests[match[1]]?.expires>clock()?match[1]:null;
  };
  const routeAllowed=(method,p)=>{
    if(p==='/api/model-config'&&['GET','PUT','DELETE'].includes(method))return true;
    if(method==='GET'&&(p==='/'||p==='/privacy'||p==='/favicon.ico'||p==='/materials/article'||p==='/materials/original.jpg'||/^\/assets\/[a-zA-Z0-9_-]+\.(js|css)$/.test(p)))return true;
    if(method==='GET'&&['/api/health','/api/bootstrap','/api/memories'].includes(p))return true;
    if(method==='GET'&&p==='/api/auth/me')return true;
    if(method==='POST'&&/^\/api\/auth\/(register|login|logout|password|recovery-code|recover|delete)$/.test(p))return true;
    if(method==='GET'&&p==='/api/data/export')return true;
    if(method==='POST'&&['/api/conversations','/api/chat','/api/memories','/api/import-legacy'].includes(p))return true;
    if(method==='PATCH'&&p==='/api/memory-settings')return true;
    if(method==='GET'&&/^\/api\/conversations\/[a-f0-9-]+\/messages$/i.test(p))return true;
    if(method==='GET'&&/^\/api\/messages\/[a-f0-9-]+$/i.test(p))return true;
    if(method==='POST'&&/^\/api\/generations\/[a-f0-9-]+\/stop$/i.test(p))return true;
    return /^\/api\/memories\/[a-f0-9-]+(\/source)?$/i.test(p)&&((method==='GET'&&p.endsWith('/source'))||(['PATCH','DELETE'].includes(method)&&!p.endsWith('/source')));
  };
  return http.createServer(async(req,res)=>{
    const started=clock(),p=(req.url||'/').split('?')[0];
    const route=p.startsWith('/invite/')?'invite':p.startsWith('/assets/')?'asset':p==='/'?'home':p==='/api/bootstrap'?'bootstrap':p==='/api/health'?'health':p==='/api/conversations'?'conversations':p==='/api/chat'?'chat':p.startsWith('/api/memories')?'memories':p.includes('/messages')?'messages':'other';
    const ua=req.headers['user-agent']||'',browser=/Safari/.test(ua)&&!/Chrome|Chromium|CriOS|Edg|FxiOS/.test(ua)?'Safari':/Chrome|Chromium|CriOS/.test(ua)?'Chrome':'other';
    res.once('finish',()=>{try{observe({at:new Date(clock()).toISOString(),method:req.method,route,browser,status:res.statusCode,ms:clock()-started,encoding:res.getHeader('Content-Encoding')||null});}catch{}});
    try{
      const publicOrigin=origin();if(!publicOrigin)return json(res,503,{error:'分享入口正在准备，请稍后再试。'});
      const host=new URL(publicOrigin).host;
      if(req.headers.host!==host)return json(res,403,{error:'请求地址不允许'});
      const mutating=!['GET','HEAD'].includes(req.method);
      // Browsers must provide an actual same-origin Origin on mutations. Never
      // trust X-Forwarded-* supplied by a visitor as an authorization signal.
      if((req.headers.origin&&req.headers.origin!==publicOrigin)||(mutating&&req.headers.origin!==publicOrigin))return json(res,403,{error:'请求来源不允许，请在浏览器中重新打开邀请链接。'});
      if(req.headers['sec-fetch-site']==='cross-site'&&mutating)return json(res,403,{error:'请从内测页面发起操作。'});
      const url=new URL(req.url,publicOrigin);
      if(req.method==='GET'&&url.pathname==='/_share/live')return json(res,200,{service:'xufei-friend-share',status:'ok'});
      if(!Number.isFinite(Number(req.headers['content-length']||0))||Number(req.headers['content-length']||0)>2000000)return json(res,413,{error:'请求内容太长。'});
      let guest=authenticate(req);
      const invitation=url.pathname.match(/^\/invite\/([a-f0-9]{64})$/);
      if(invitation&&['GET','POST'].includes(req.method)){
        if(!equal(invitation[1],state.invite)||state.inviteExpires<=clock())return page(res,403,'邀请已失效','<p>请向邀请你的朋友索取新的内测链接。</p>');
        if(req.method==='GET')return page(res,200,'我的一个许飞朋友',`<p>一个可以慢慢说话的 AI 朋友。</p><p>这是小范围内测。你的聊天和记忆会独立保存，不与其他访客共用。游客记录按当前浏览器区分，注册账号后可在其他设备登录接续。未绑定账号时清除浏览器数据，可能无法找回记录。</p><p><a href="/privacy">先了解数据保存与使用方式</a></p><form method="post" action="${url.pathname}"><button style="width:100%;background:#365b49;color:#fff;border:0;border-radius:12px;padding:15px;font-size:16px;margin:18px 0">开始聊天</button></form><p style="font-size:12px;color:#737e6d">AI角色参考公开表达构建，不代表许飞本人。此链接可以发给受邀朋友，每位访客有各自的聊天空间。</p>`);
        if(!guest){
          for(const [id,value] of Object.entries(state.guests))if(value.expires<=clock())delete state.guests[id];
          if(Object.keys(state.guests).length>=limits.guests)return page(res,429,'本轮内测名额已满','<p>请联系邀请你的朋友，稍后再来。</p>');
          guest=randomBytes(16).toString('hex');state.guests[guest]={expires:clock()+7*86400000,day:day(clock()),used:0};
          try{await save();}catch(error){delete state.guests[guest];throw error;}
        }
        res.writeHead(303,{...baseHeaders,'Referrer-Policy':'no-referrer',Location:'/#chat','Set-Cookie':`__Host-friend_guest=${guest}.${sign(guest)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=604800`});return res.end();
      }
      const parsed=cookies(req),accountCookies=['__Host-friend_account','__Host-friend_trial','__Host-friend_model'].filter(name=>/^[a-f0-9]{64}$/.test(parsed[name]||'')).map(name=>name+'='+parsed[name]);
      if(!guest&&req.method==='POST'&&url.pathname==='/api/auth/register')return json(res,403,{error:'注册请先使用朋友发来的邀请链接试用'});
      const publicEntry=req.method==='GET'&&(url.pathname==='/'||url.pathname==='/privacy'||url.pathname.startsWith('/assets/')||url.pathname==='/favicon.ico'||url.pathname==='/api/health');
      const publicAuth=url.pathname.startsWith('/api/auth/');
      if(!guest&&!publicEntry&&!publicAuth&&!parsed['__Host-friend_account'])return json(res,403,{error:'请从朋友发来的邀请链接进入试用，或登录已有账号。'});
      if(!routeAllowed(req.method,url.pathname))return json(res,404,{error:'页面不存在'});
      const outgoing={Cookie:[...(guest?[`friend_local=${backendToken(guest)}`]:[]),...accountCookies].join('; '),Origin:target.origin,'X-Friend-HTTPS':'1',...(!guest?{'X-Friend-Account-Required':'1'}:{})};
      if(req.method==='POST'&&url.pathname==='/api/chat'){
        let account=null;
        if(parsed['__Host-friend_account']){const check=await fetch(target.origin+'/api/auth/me',{headers:outgoing,signal:AbortSignal.timeout(10000)});const result=await check.json();if(check.ok&&result.auth?.kind==='account')account=result.auth;}
        if(!guest&&!account)return json(res,401,{error:'登录已失效，请重新登录'});
        state.accountUsage||={};
        const today=day(clock()),record=account?(state.accountUsage[account.id]||={day:today,used:0}):state.guests[guest];
        if(record.day!==today){record.day=today;record.used=0;}
        if(state.usage.day!==today)state.usage={day:today,used:0};
        if(record.used>=limits.perGuest||state.usage.used>=limits.total)return json(res,429,{error:'今天的内测对话额度已用完，明天再来聊吧。'});
        record.used++;state.usage.used++;await save();
      }
      if(req.headers['content-type'])outgoing['Content-Type']=req.headers['content-type'];
      if(req.headers['content-length'])outgoing['Content-Length']=req.headers['content-length'];
      const proxy=http.request(new URL(url.pathname+url.search,target),{method:req.method,headers:outgoing},up=>{
        const safe={...baseHeaders};for(const name of ['content-type','x-accel-buffering'])if(up.headers[name])safe[name]=up.headers[name];
        if(up.headers['set-cookie'])safe['Set-Cookie']=up.headers['set-cookie'].filter(value=>/^__Host-friend_(account|trial|model)=/.test(value));
        if(url.pathname==='/api/bootstrap'&&up.statusCode===200){
          let data='';up.setEncoding('utf8');up.on('data',chunk=>{data+=chunk;});up.on('end',()=>{try{const boot=JSON.parse(data);json(res,200,{...boot,identity:boot.auth?.kind==='account'?'账号用户':'朋友内测访客',phone_client:false,phone_available:false,guest_client:true});}catch{json(res,502,{error:'聊天服务暂时没有接上，请稍后再试。'});}});up.on('error',()=>res.destroy());
        }else{
          const gzip=(req.headers['accept-encoding']||'').split(',').some(part=>part.split(';')[0].trim()==='gzip'&&!/;\s*q=0(?:\.0*)?\s*$/.test(part));
          const compress=gzip&&up.statusCode===200&&/^(text\/(html|css|javascript)|application\/javascript)/.test(String(up.headers['content-type']||''));
          if(compress){safe['Content-Encoding']='gzip';safe.Vary='Accept-Encoding';}
          res.writeHead(up.statusCode||502,safe);
          if(compress){const encoder=createGzip();encoder.on('error',()=>res.destroy());up.pipe(encoder).pipe(res);}else up.pipe(res);
          up.on('error',()=>res.destroy());
        }
      });
      proxy.setTimeout(100000,()=>proxy.destroy(new Error('upstream timeout')));
      proxy.on('error',()=>{if(!res.headersSent)json(res,502,{error:'电脑上的聊天服务暂时离线，请稍后再试。'});else res.destroy();});
      res.on('close',()=>{if(!res.writableEnded)proxy.destroy();});
      let received=0;req.on('data',chunk=>{received+=chunk.length;if(received>2000000){if(!res.headersSent)json(res,413,{error:'请求内容太长。'});proxy.destroy();}});req.on('error',()=>proxy.destroy());req.pipe(proxy);
    }catch{if(!res.headersSent)json(res,503,{error:'内测服务暂时不可用，请稍后再试。'});else res.destroy();}
  });
}
