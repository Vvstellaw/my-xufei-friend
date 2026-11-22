import {randomBytes} from 'node:crypto';
import {localIdentity,cookies,cookieNames,cookieValue,appendCookie,secureRequest} from './local-identity.mjs';
const problem=(status,message)=>Object.assign(new Error(message),{status});
const json=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value));};
async function body(req){
  if(!(req.headers['content-type']||'').startsWith('application/json'))throw problem(415,'请使用JSON请求');
  let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>64000)throw problem(413,'请求内容太长');chunks.push(chunk);}
  try{const value=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!value||typeof value!=='object'||Array.isArray(value))throw new Error();return value;}catch{throw problem(400,'请求格式不正确');}
}
export function accountController(store){
  return {
    async identify(req,res,pairedUser=null){
      const space=req.headers['x-friend-space']==='qa'?'qa':'main';
      const names=cookieNames(req),token=cookies(req)[names.account],account=await store.accounts.resolve(token,space);
      const accountOnly=req.headers['x-friend-account-required']==='1'&&['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
      if(accountOnly&&!account&&!req.url.startsWith('/api/auth/'))throw problem(401,'请先登录账号；游客试用请使用邀请链接');
      const guest=accountOnly?null:await localIdentity(req,res,store,pairedUser);
      const canAuthenticate=secureRequest(req)||['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.localAddress);
      return {guest,user:account?.user_id||guest,space,names,token,account,auth:account||{kind:'guest',username:null,user_id:guest||'login-required'},canAuthenticate};
    },
    async handle(req,res,url,identity){
      if(!url.pathname.startsWith('/api/auth/'))return false;
      if(url.pathname==='/api/auth/me'&&req.method==='GET'){json(res,200,{auth:identity.auth,can_authenticate:identity.canAuthenticate});return true;}
      if(req.method!=='POST'||!['/api/auth/register','/api/auth/login','/api/auth/logout','/api/auth/password','/api/auth/recovery-code','/api/auth/recover','/api/auth/delete'].includes(url.pathname))throw problem(404,'接口不存在');
      if(req.headers.origin!==`http://${req.headers.host}`)throw problem(403,'请求来源不允许');
      if(!identity.canAuthenticate)throw problem(403,'账号操作请使用HTTPS入口，或在电脑localhost测试');
      const input=await body(req);
      if(url.pathname==='/api/auth/recovery-code'){json(res,200,await store.accounts.recoveryCode({token:identity.token,space:identity.space,password:input.password}));return true;}
      if(url.pathname==='/api/auth/recover'){json(res,200,await store.accounts.recover({username:input.username,recoveryCode:input.recoveryCode,newPassword:input.newPassword,space:identity.space}));return true;}
      if(url.pathname==='/api/auth/delete'){
        const result=await store.accounts.remove({token:identity.token,space:identity.space,password:input.password,confirmation:input.confirmation});
        appendCookie(res,cookieValue(req,identity.names.account,'',0));appendCookie(res,cookieValue(req,identity.names.trial,randomBytes(32).toString('hex'),365*86400));json(res,200,result);return true;
      }
      if(url.pathname==='/api/auth/logout'){
        await store.accounts.logout(identity.token);appendCookie(res,cookieValue(req,identity.names.account,'',0));
        appendCookie(res,cookieValue(req,identity.names.trial,randomBytes(32).toString('hex'),365*86400));json(res,200,{ok:true});return true;
      }
      let result;
      if(url.pathname==='/api/auth/password')result=await store.accounts.changePassword({token:identity.token,space:identity.space,currentPassword:input.currentPassword,newPassword:input.newPassword});
      else{
        if(url.pathname.endsWith('/register')&&identity.account)throw problem(409,'请先退出当前账号再注册');
        if(!identity.guest&&(url.pathname.endsWith('/register')||input.adoptGuest===true))throw problem(403,'当前没有可转入的游客空间，请先使用邀请链接试用');
        const args={username:input.username,password:input.password,guest:identity.guest,space:identity.space,oldToken:identity.token,...(input.adoptGuest===undefined?{}:{adoptGuest:input.adoptGuest})};
        result=url.pathname.endsWith('/register')?await store.accounts.register(args):await store.accounts.login(args);
      }
      appendCookie(res,cookieValue(req,identity.names.account,result.token));json(res,url.pathname.endsWith('/register')?201:200,{auth:result.account,expires_at:result.expires_at});return true;
    },
  };
}
