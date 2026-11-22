import {randomBytes,randomUUID,createHash,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {dataRepository} from './data-store.mjs';
const derive=promisify(scrypt),sha=value=>createHash('sha256').update(value).digest('hex');
const first=async(db,sql,args=[]) => (await db.query(sql,args)).rows[0];
const problem=(status,message)=>Object.assign(new Error(message),{status});
const publicAccount=row=>({id:row.id,user_id:row.user_id,username:row.username,kind:'account'});
function name(value){
  if(typeof value!=='string')throw problem(400,'请填写用户名');
  const display=value.normalize('NFKC').trim();
  if(!display||[...display].length>64||/[\u0000-\u001f\u007f]/.test(display))throw problem(400,'用户名需为1到64字');
  return {display,key:display.toLowerCase()};
}
function password(value){if(typeof value!=='string'||value.length===0)throw problem(400,'请填写密码');return value;}
const hashPassword=async(value,salt)=>Buffer.from(await derive(password(value),salt,64,{N:32768,r:8,p:3,maxmem:64*1024*1024})).toString('hex');
export function accountRepository(db,{clock=Date.now}={}){
  let hashing=0;const attempts=new Map();
  async function checkedHash(value,salt){if(hashing>=4)throw problem(429,'登录请求较多，请稍后再试');hashing++;try{return await hashPassword(value,salt);}finally{hashing--;}}
  function throttle(key){
    const now=clock();for(const [k,v] of attempts)if(v.until<now)attempts.delete(k);
    if(attempts.size>=1000&&!attempts.has(key))throw problem(429,'请求较多，请稍后再试');
    const record=attempts.get(key)||{used:0,until:now+15*60000};if(record.used>=10)throw problem(429,'尝试次数较多，请稍后再试');record.used++;attempts.set(key,record);
  }
  async function claim(tx,guest,account,copyPreference=false){
    await tx.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[guest]);
    if(await first(tx,'SELECT id FROM accounts WHERE user_id=$1',[guest]))throw problem(409,'不能将另一账号作为游客合并');
    if(await first(tx,'SELECT account_id FROM guest_claims WHERE guest_user_id=$1',[guest]))throw problem(409,'这份游客记录已归档，请刷新后重试');
    if(await first(tx,"SELECT g.id FROM generations g JOIN conversations c ON c.id=g.conversation_id WHERE c.user_id=$1 AND g.status='running' LIMIT 1",[guest]))throw problem(409,'游客对话仍在回复，请结束后再操作');
    await tx.query('UPDATE conversations SET legacy_import_id=NULL WHERE user_id=$1 AND legacy_import_id IN (SELECT legacy_import_id FROM conversations WHERE user_id=$2 AND legacy_import_id IS NOT NULL)',[guest,account.user_id]);
    await tx.query('UPDATE conversations SET user_id=$2 WHERE user_id=$1',[guest,account.user_id]);
    await tx.query('UPDATE memories SET user_id=$2 WHERE user_id=$1',[guest,account.user_id]);
    if(copyPreference)await tx.query('UPDATE users SET memory_enabled=(SELECT memory_enabled FROM users WHERE id=$1) WHERE id=$2',[guest,account.user_id]);
    await tx.query('INSERT INTO guest_claims(guest_user_id,account_id) VALUES($1,$2)',[guest,account.id]);
  }
  async function session(tx,account,oldToken){
    if(oldToken)await tx.query('DELETE FROM account_sessions WHERE token_hash=$1',[sha(oldToken)]);
    const token=randomBytes(32).toString('hex'),expires=new Date(clock()+30*86400000).toISOString();
    await tx.query('DELETE FROM account_sessions WHERE expires_at<=$1',[new Date(clock()).toISOString()]);
    await tx.query('INSERT INTO account_sessions(token_hash,account_id,expires_at) VALUES($1,$2,$3)',[sha(token),account.id,expires]);
    return {account:publicAccount(account),token,expires_at:expires};
  }
  return {
    async resolve(token,space='main'){
      if(!/^[a-f0-9]{64}$/.test(token||''))return null;
      const row=await first(db,'SELECT a.id,a.user_id,a.username FROM account_sessions s JOIN accounts a ON a.id=s.account_id WHERE s.token_hash=$1 AND a.space=$2 AND s.expires_at>$3',[sha(token),space,new Date(clock()).toISOString()]);
      return row?publicAccount(row):null;
    },
    async register({username,password:value,guest,space='main',adoptGuest=true,oldToken=null}){
      const normalized=name(username);password(value);if(typeof adoptGuest!=='boolean')throw problem(400,'游客记录选项不正确');
      throttle(space+':register:'+normalized.key);
      if(await first(db,'SELECT id FROM accounts WHERE space=$1 AND username_key=$2',[space,normalized.key]))throw problem(409,'这个用户名已被使用');
      const salt=randomBytes(16).toString('hex'),digest=await checkedHash(value,salt);
      try{return await db.transaction(async tx=>{
        const user=randomUUID(),account={id:randomUUID(),user_id:user,username:normalized.display};
        await tx.query('INSERT INTO users(id,token_hash) VALUES($1,$2)',[user,sha(randomBytes(32))]);
        await tx.query('INSERT INTO accounts(id,user_id,space,username,username_key,password_salt,password_hash) VALUES($1,$2,$3,$4,$5,$6,$7)',[account.id,user,space,normalized.display,normalized.key,salt,digest]);
        if(adoptGuest)await claim(tx,guest,account,true);
        return session(tx,account,oldToken);
      });}catch(error){if(error.code==='23505')throw problem(409,'这个用户名已被使用');throw error;}
    },
    async login({username,password:value,guest,space='main',adoptGuest=false,oldToken=null}){
      const normalized=name(username);password(value);if(typeof adoptGuest!=='boolean')throw problem(400,'游客记录选项不正确');
      const key=space+':login:'+normalized.key;throttle(key);
      const row=await first(db,'SELECT * FROM accounts WHERE space=$1 AND username_key=$2',[space,normalized.key]);
      const digest=await checkedHash(value,row?.password_salt||'0'.repeat(32));
      if(!row||!timingSafeEqual(Buffer.from(digest,'hex'),Buffer.from(row.password_hash,'hex')))throw problem(401,'用户名或密码不正确');
      const result=await db.transaction(async tx=>{
        const current=await first(tx,'SELECT password_hash FROM accounts WHERE id=$1 FOR UPDATE',[row.id]);
        if(current.password_hash!==row.password_hash)throw problem(401,'用户名或密码不正确');
        if(adoptGuest)await claim(tx,guest,row);
        return session(tx,row,oldToken);
      });attempts.delete(key);return result;
    },
    async logout(token){if(token)await db.query('DELETE FROM account_sessions WHERE token_hash=$1',[sha(token)]);},
    async recoveryCode({token,space='main',password:value}){
      const account=await this.resolve(token,space);if(!account)throw problem(401,'请先登录');
      throttle(space+':recovery-code:'+account.id);
      const row=await first(db,'SELECT * FROM accounts WHERE id=$1',[account.id]);
      const digest=await checkedHash(value,row.password_salt);
      if(!timingSafeEqual(Buffer.from(digest,'hex'),Buffer.from(row.password_hash,'hex')))throw problem(401,'密码不正确');
      const code=randomBytes(32).toString('hex');
      const updated=await first(db,'UPDATE accounts SET recovery_hash=$2 WHERE id=$1 AND password_hash=$3 AND EXISTS (SELECT 1 FROM account_sessions WHERE token_hash=$4 AND expires_at>$5) RETURNING id',[row.id,sha(code),row.password_hash,sha(token),new Date(clock()).toISOString()]);
      if(!updated)throw problem(401,'登录已变化，请重新登录');return {recovery_code:code};
    },
    async recover({username,recoveryCode,newPassword,space='main'}){
      const normalized=name(username);password(newPassword);throttle(space+':recover:'+normalized.key);
      const code=typeof recoveryCode==='string'?recoveryCode.replace(/[\s-]/g,'').toLowerCase():'';
      if(!/^[a-f0-9]{64}$/.test(code))throw problem(401,'用户名或恢复码不正确');
      const row=await first(db,'SELECT * FROM accounts WHERE space=$1 AND username_key=$2',[space,normalized.key]);
      if(!row?.recovery_hash||!timingSafeEqual(Buffer.from(sha(code),'hex'),Buffer.from(row.recovery_hash,'hex')))throw problem(401,'用户名或恢复码不正确');
      const salt=randomBytes(16).toString('hex'),digest=await checkedHash(newPassword,salt);
      await db.transaction(async tx=>{
        const updated=await first(tx,'UPDATE accounts SET password_salt=$2,password_hash=$3,recovery_hash=NULL WHERE id=$1 AND recovery_hash=$4 RETURNING id',[row.id,salt,digest,row.recovery_hash]);
        if(!updated)throw problem(401,'用户名或恢复码不正确');
        await tx.query('DELETE FROM account_sessions WHERE account_id=$1',[row.id]);
      });return {ok:true};
    },
    async remove({token,space='main',password:value,confirmation}){
      const account=await this.resolve(token,space);if(!account)throw problem(401,'请先登录');
      if(confirmation!==account.username)throw problem(400,'请输入当前用户名确认注销');
      throttle(space+':delete:'+account.id);
      const row=await first(db,'SELECT * FROM accounts WHERE id=$1',[account.id]);
      const digest=await checkedHash(value,row.password_salt);
      if(!timingSafeEqual(Buffer.from(digest,'hex'),Buffer.from(row.password_hash,'hex')))throw problem(401,'密码不正确');
      await db.transaction(async tx=>{
        const current=await first(tx,'SELECT password_hash FROM accounts WHERE id=$1 FOR UPDATE',[row.id]);
        if(current?.password_hash!==row.password_hash||!await first(tx,'SELECT account_id FROM account_sessions WHERE token_hash=$1 AND expires_at>$2',[sha(token),new Date(clock()).toISOString()]))throw problem(401,'登录已变化，请重新登录');
        await dataRepository(db).clearUser(tx,row.user_id);
        await tx.query('DELETE FROM account_sessions WHERE account_id=$1',[row.id]);
        await tx.query('DELETE FROM guest_claims WHERE account_id=$1',[row.id]);
        await tx.query('DELETE FROM accounts WHERE id=$1',[row.id]);
        await tx.query('DELETE FROM users WHERE id=$1',[row.user_id]);
      });return {ok:true};
    },
    async changePassword({token,space='main',currentPassword,newPassword}){
      const account=await this.resolve(token,space);if(!account)throw problem(401,'请先登录');
      password(currentPassword);password(newPassword);throttle(space+':password:'+account.id);
      const row=await first(db,'SELECT * FROM accounts WHERE id=$1',[account.id]);
      const digest=await checkedHash(currentPassword,row.password_salt);
      if(!timingSafeEqual(Buffer.from(digest,'hex'),Buffer.from(row.password_hash,'hex')))throw problem(401,'当前密码不正确');
      const salt=randomBytes(16).toString('hex'),next=await checkedHash(newPassword,salt);
      return db.transaction(async tx=>{
        if(!await first(tx,'SELECT account_id FROM account_sessions WHERE token_hash=$1 AND expires_at>$2',[sha(token),new Date(clock()).toISOString()]))throw problem(401,'请重新登录');
        // Do not allow an old password verified before a concurrent change to win.
        const updated=await first(tx,'UPDATE accounts SET password_salt=$2,password_hash=$3,recovery_hash=NULL WHERE id=$1 AND password_hash=$4 RETURNING id,user_id,username',[row.id,salt,next,row.password_hash]);
        if(!updated)throw problem(409,'密码已在另一处修改，请重新登录');
        await tx.query('DELETE FROM account_sessions WHERE account_id=$1',[row.id]);return session(tx,updated,null);
      });
    },
  };
}
