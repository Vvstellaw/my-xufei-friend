import {randomBytes} from 'node:crypto';

export async function localIdentity(req,res,store){
  const qa=req.headers['x-friend-space']==='qa';
  const name=qa?'friend_local_qa':'friend_local';
  const cookies=Object.fromEntries((req.headers.cookie||'').split(';').map(item=>item.trim().split('=')));
  let token=cookies[name];
  if(!/^[a-f0-9]{64}$/.test(token||'')){
    token=randomBytes(32).toString('hex');
    res.setHeader('Set-Cookie',`${name}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000`);
  }
  return store.identity(token);
}
