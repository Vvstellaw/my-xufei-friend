import {randomBytes,createHash} from 'node:crypto';

export const cookies=req=>Object.fromEntries((req.headers.cookie||'').split(';').map(item=>item.trim().split('=')));
export const secureRequest=req=>!!req.socket?.encrypted||(req.headers['x-friend-https']==='1'&&['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket?.remoteAddress));
export function cookieNames(req){const suffix=req.headers['x-friend-space']==='qa'?'_qa':'';const prefix=secureRequest(req)?'__Host-':'';return {account:prefix+'friend_account'+suffix,trial:prefix+'friend_trial'+suffix};}
export function appendCookie(res,value){const prior=res.getHeader('Set-Cookie');res.setHeader('Set-Cookie',[...(Array.isArray(prior)?prior:prior?[prior]:[]),value]);}
export const cookieValue=(req,name,value,maxAge=30*86400)=>`${name}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secureRequest(req)?'; Secure':''}`;

export async function localIdentity(req,res,store,pairedUser=null){
  const qa=req.headers['x-friend-space']==='qa';
  const name=qa?'friend_local_qa':'friend_local';
  const parsed=cookies(req),trial=parsed[cookieNames(req).trial];
  if(pairedUser)return /^[a-f0-9]{64}$/.test(trial||'')?store.identity(createHash('sha256').update('phone:'+pairedUser+':'+trial).digest('hex')):pairedUser;
  let token=parsed[name];
  if(!/^[a-f0-9]{64}$/.test(token||'')){
    token=randomBytes(32).toString('hex');
    appendCookie(res,`${name}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000`);
  }
  return store.identity(/^[a-f0-9]{64}$/.test(trial||'')?createHash('sha256').update(token+':'+trial).digest('hex'):token);
}
