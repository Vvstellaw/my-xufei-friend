import {randomBytes} from 'node:crypto';
import {cookies,secureRequest,appendCookie} from './local-identity.mjs';

// Credentials live only in this process. The cookie contains an opaque random handle.
export function modelConfigVault({ttlMs=8*60*60*1000,maxEntries=1000,now=Date.now}={}){
  const entries=new Map();
  const name=req=>(secureRequest(req)?'__Host-':'')+'friend_model'+(req.headers['x-friend-space']==='qa'?'_qa':'');
  const token=req=>cookies(req)[name(req)];
  const prune=()=>{for(const [id,item] of entries)if(item.expires<=now())entries.delete(id);};
  const get=(req,user)=>{prune();const item=entries.get(token(req));return item?.user===user?item:null;};
  const clear=req=>entries.delete(token(req));
  const status=(req,user)=>{const item=get(req,user);return {configured:!!item,provider:'DeepSeek',model:item?.model||'deepseek-flash',expires_at:item?new Date(item.expires).toISOString():null};};
  const timer=setInterval(prune,60000);timer.unref();
  return {get,status,clear,close(){clearInterval(timer);entries.clear();},
    handle(req,res,url,user,body,json){
      if(url.pathname!=='/api/model-config')return false;
      if(req.method==='GET'){json(res,200,status(req,user));return true;}
      if(!['PUT','DELETE'].includes(req.method)){json(res,405,{error:'方法不允许'});return true;}
      const local=['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket?.localAddress);
      if(!secureRequest(req)&&!local){json(res,403,{error:'请使用HTTPS或本机入口设置API key'});return true;}
      if(req.headers.origin!==`http://${req.headers.host}`){json(res,403,{error:'请求来源不允许'});return true;}
      if(req.method==='DELETE'){
        clear(req);appendCookie(res,`${name(req)}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secureRequest(req)?'; Secure':''}`);
        json(res,200,status(req,user));return true;
      }
      if(!(req.headers['content-type']||'').startsWith('application/json')){json(res,415,{error:'请使用JSON请求'});return true;}
      const key=typeof body?.api_key==='string'?body.api_key.trim():'';
      const model=body?.model||'deepseek-flash';
      if(!/^[\x21-\x7e]{1,512}$/.test(key)||typeof model!=='string'||!/^[a-zA-Z0-9._-]{1,80}$/.test(model)){json(res,400,{error:'请填写有效的API key和模型名称'});return true;}
      prune();if(entries.size>=maxEntries&&!entries.has(token(req))){json(res,429,{error:'临时配置较多，请稍后重试'});return true;}
      clear(req);const id=randomBytes(32).toString('hex');entries.set(id,{user,key,model,expires:now()+ttlMs});
      appendCookie(res,`${name(req)}=${id}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(ttlMs/1000)}${secureRequest(req)?'; Secure':''}`);
      json(res,200,status({...req,headers:{...req.headers,cookie:`${name(req)}=${id}`}},user));return true;
    },
  };
}
