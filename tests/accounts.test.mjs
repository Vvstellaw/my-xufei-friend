import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {openChatStore} from '../mvp/storage/chat-store.mjs';
import {accountController} from '../mvp/account-http.mjs';
import {createShareGateway,newShareState} from '../mvp/share-gateway.mjs';

function client(base,seed=[]){
  const jar=new Map(seed);
  const request=async(p,method='GET',body,extra={})=>{
    const response=await fetch(base+p,{method,headers:{Cookie:[...jar].map(([k,v])=>k+'='+v).join('; '),Origin:base,'Content-Type':'application/json',...extra},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'manual'});
    for(const cookie of response.headers.getSetCookie()){const pair=cookie.split(';')[0],i=pair.indexOf('=');if(/Max-Age=0(?:;|$)/.test(cookie))jar.delete(pair.slice(0,i));else jar.set(pair.slice(0,i),pair.slice(i+1));}
    const text=await response.text();let value;try{value=JSON.parse(text);}catch{value=text;}
    return {status:response.status,value,headers:response.headers};
  };
  return {jar,request};
}
async function fixture(t){
  let now=Date.now();const directory=path.resolve('tmp/accounts-'+randomUUID());
  const store=await openChatStore({directory,authClock:()=>now}),controller=accountController(store);
  const server=http.createServer(async(req,res)=>{
    const send=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(value));};
    try{
      const url=new URL(req.url,'http://localhost'),identity=await controller.identify(req,res);
      if(await controller.handle(req,res,url,identity))return;
      if(url.pathname==='/api/data/export')return send(200,await store.data.exportUser(identity.user));
      let body='';for await(const chunk of req)body+=chunk;const input=body?JSON.parse(body):{};
      if(url.pathname==='/api/bootstrap')return send(200,{auth:identity.auth,can_authenticate:true,conversations:await store.listConversations(identity.user)});
      if(url.pathname==='/api/import-legacy')return send(201,await store.importLegacy(identity.user,input));
      if(url.pathname==='/api/memories')return send(200,req.method==='GET'?await store.memory.list(identity.user):await store.memory.save(identity.user,input.source_message_id,input.content,{maxChars:300,maxActive:100}));
      const messages=url.pathname.match(/^\/api\/conversations\/([^/]+)\/messages$/);if(messages)return send(200,await store.page(identity.user,messages[1]));
      const memory=url.pathname.match(/^\/api\/memories\/([^/]+)\/source$/);if(memory)return send(200,await store.memory.source(identity.user,memory[1]));
      send(404,{});
    }catch(error){send(error.status||500,{error:error.status?error.message:'internal'});}
  });server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await store.close();});
  return {store,base:'http://127.0.0.1:'+server.address().port,directory,advance:days=>{now+=days*86400000;},clock:()=>now};
}
const trial=async(c,text='试用时我喜欢温水')=>{const imported=await c.request('/api/import-legacy','POST',{id:randomUUID(),messages:[{role:'user',text}]});assert.equal(imported.status,201);return imported.value;};
test('accounts: guest claim, account isolation, multiple devices, short/long passwords, logout, change and restart backup',async t=>{
  const f=await fixture(t),a=client(f.base),b=client(f.base);await a.request('/api/bootstrap');
  const guestBefore=client(f.base,[...a.jar]),conversation=await trial(a),page=await a.request(`/api/conversations/${conversation.id}/messages`);
  const memory=await a.request('/api/memories','POST',{source_message_id:page.value.messages[0].id,content:'喜欢温水'});assert(memory.value.id);
  const register=await a.request('/api/auth/register','POST',{username:' 小雨 ',password:'1',adoptGuest:true});assert.equal(register.status,201);assert.equal(register.value.auth.username,'小雨');
  const accountA=register.value.auth;assert.notEqual(accountA.user_id,(await guestBefore.request('/api/auth/me')).value.auth.user_id);
  assert.equal((await guestBefore.request(`/api/conversations/${conversation.id}/messages`)).status,404,'old guest must lose access after claim');
  assert.equal((await a.request('/api/memories')).value.items[0].content,'喜欢温水');
  assert.equal((await b.request('/api/auth/register','POST',{username:'小雨',password:'x'})).status,409);
  assert.equal((await b.request('/api/auth/register','POST',{username:'小山',password:'2'})).status,201);
  const ownB=await trial(b,'小山账号内容');assert.equal((await a.request(`/api/conversations/${ownB.id}/messages`)).status,404);
  assert.equal((await b.request(`/api/conversations/${conversation.id}/messages`)).status,404);assert.equal((await b.request(`/api/memories/${memory.value.id}/source`)).status,404);
  const otherDevice=client(f.base);assert.equal((await otherDevice.request('/api/auth/login','POST',{username:'小雨',password:'wrong'})).status,401);
  const extraGuest=await trial(otherDevice,'这段不能偷偷合入账号');assert.equal((await otherDevice.request('/api/auth/login','POST',{username:'小雨',password:'1'})).status,200);
  assert.equal((await otherDevice.request('/api/bootstrap')).value.auth.user_id,accountA.user_id);
  assert(!(await otherDevice.request('/api/bootstrap')).value.conversations.some(c=>c.id===extraGuest.id),'login default does not adopt guest history');
  const revoked=client(f.base,[...otherDevice.jar]);assert.equal((await otherDevice.request('/api/auth/logout','POST',{})).status,200);
  const fresh=await otherDevice.request('/api/bootstrap');assert.equal(fresh.value.auth.kind,'guest');assert.equal(fresh.value.conversations.length,0,'logout rotates trial identity');
  assert.equal((await revoked.request(`/api/conversations/${conversation.id}/messages`)).status,404);assert.equal((await a.request('/api/auth/me')).value.auth.kind,'account','logout affects current session only');
  const longPassword='一'.repeat(2000);assert.equal((await a.request('/api/auth/password','POST',{currentPassword:'1',newPassword:longPassword})).status,200);
  assert.equal((await client(f.base).request('/api/auth/login','POST',{username:'小雨',password:'1'})).status,401);
  const nextDevice=client(f.base);assert.equal((await nextDevice.request('/api/auth/login','POST',{username:'小雨',password:longPassword})).status,200);
  const token=nextDevice.jar.get('friend_account');assert(token);assert.equal(await f.store.accounts.resolve(token,'qa'),null);
  const backup=path.join(f.directory,'accounts.tar');await f.store.backup(backup);
  const restored=await openChatStore({directory:f.directory+'-restored',restoreBlob:new Blob([await readFile(backup)]),authClock:f.clock});
  try{assert.equal((await restored.accounts.resolve(token)).user_id,accountA.user_id);assert.equal((await restored.memory.list(accountA.user_id)).items[0].content,'喜欢温水');}finally{await restored.close();}
  f.advance(31);assert.equal(await f.store.accounts.resolve(token),null,'sessions expire server-side');
  const qa=client(f.base);assert.equal((await qa.request('/api/auth/register','POST',{username:'小雨',password:'q'}, {'X-Friend-Space':'qa'})).status,201,'QA usernames are separate');
});
test('public gateway conveys account cookies and permits existing-account login after invite expiry',async t=>{
  const f=await fixture(t),state=newShareState();let origin=null;
  const gateway=createShareGateway({state,origin:()=>origin,upstream:f.base});gateway.listen(0,'127.0.0.1');await once(gateway,'listening');origin='http://127.0.0.1:'+gateway.address().port;
  t.after(()=>{gateway.closeAllConnections();gateway.close();});
  const c=client(origin);assert.equal((await c.request('/invite/'+state.invite,'POST')).status,303);
  const conv=await trial(c,'跨设备的账号记录');
  assert.equal((await c.request('/api/auth/register','POST',{username:'Public',password:'p'})).status,201);
  assert(c.jar.has('__Host-friend_account'));assert(!c.jar.has('friend_account'));assert(!c.jar.has('friend_local'));
  state.inviteExpires=0;state.guests={};c.jar.delete('__Host-friend_guest');
  assert.equal((await c.request('/api/bootstrap')).value.auth.kind,'account','valid account outlives visitor admission');
  assert.equal((await c.request(`/api/conversations/${conv.id}/messages`)).status,200);
  assert.equal((await c.request('/api/auth/logout','POST',{})).status,200);
  assert.equal((await c.request('/api/auth/login','POST',{username:'public',password:'p'})).status,200,'no new invite required for login');
  const boot=await c.request('/api/bootstrap');assert.equal(boot.value.auth.username,'Public');assert(boot.value.conversations.some(x=>x.id===conv.id));
  const forged=client(origin,[['__Host-friend_account','f'.repeat(64)]]);assert.equal((await forged.request('/api/bootstrap')).status,401);
  assert.equal((await forged.request('/api/auth/register','POST',{username:'outside',password:'p'})).status,403);
  assert.equal((await c.request('/api/auth/login','POST',{username:'public',password:'p'}, {Origin:'https://unrelated.example'})).status,403);
});
test('claim rejects active generation and repeated/concurrent claims without partial account creation',async t=>{
  const f=await fixture(t),guest=await f.store.identity('a'.repeat(64)),conv=await f.store.createConversation(guest);
  const generation=await f.store.begin(guest,conv.id,{clientMessageId:randomUUID(),content:'等待回复',configVersion:'test',model:'test'});
  await assert.rejects(f.store.accounts.register({username:'claim',password:'x',guest}),{status:409});
  await f.store.fail(guest,generation.generation.id,'cancelled');
  const results=await Promise.allSettled(['claim','other-claim'].map(username=>f.store.accounts.register({username,password:'x',guest})));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.filter(r=>r.status==='rejected'&&r.reason.status===409).length,1);
  const winner=results.find(r=>r.status==='fulfilled').value;assert.equal((await f.store.listConversations(winner.account.user_id)).length,1);assert.equal((await f.store.listConversations(guest)).length,0);
});

test('recovery is one-use, full export is scoped, and deletion is authenticated and isolated',async t=>{
  const f=await fixture(t),a=client(f.base),b=client(f.base);
  const conv=await trial(a,'需要完整导出的记录');
  const registered=await a.request('/api/auth/register','POST',{username:'Lifecycle',password:'x'});assert.equal(registered.status,201);
  assert.equal((await b.request('/api/auth/register','POST',{username:'Other',password:'y'})).status,201);
  const ownB=await trial(b,'另一账号保留');
  for(let i=0;i<2;i++)await a.request('/api/import-legacy','POST',{id:randomUUID(),messages:Array.from({length:120},(_,n)=>({role:'user',text:'完整记录 '+n}))});
  const exported=await a.request('/api/data/export');assert.equal(exported.value.conversations.length,3);assert.equal(exported.value.messages.length,241);assert(!JSON.stringify(exported.value).includes('password_hash'));
  assert.equal((await b.request('/api/data/export')).value.messages.length,1);
  assert.equal((await a.request('/api/auth/recovery-code','POST',{password:'bad'})).status,401);
  const firstCode=(await a.request('/api/auth/recovery-code','POST',{password:'x'})).value.recovery_code;assert.match(firstCode,/^[a-f0-9]{64}$/);
  const code=(await a.request('/api/auth/recovery-code','POST',{password:'x'})).value.recovery_code;
  assert.equal((await client(f.base).request('/api/auth/recover','POST',{username:'Lifecycle',recoveryCode:firstCode,newPassword:'z'})).status,401);
  const recovery={username:'Lifecycle',recoveryCode:code,newPassword:'z'};
  const results=await Promise.all([client(f.base).request('/api/auth/recover','POST',recovery),client(f.base).request('/api/auth/recover','POST',recovery)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,401]);assert.equal((await a.request('/api/auth/me')).value.auth.kind,'guest');
  assert.equal((await a.request('/api/auth/login','POST',{username:'Lifecycle',password:'x'})).status,401);
  assert.equal((await a.request('/api/auth/login','POST',{username:'Lifecycle',password:'z'})).status,200);
  const replacement=(await a.request('/api/auth/recovery-code','POST',{password:'z'})).value.recovery_code;
  assert.equal((await a.request('/api/auth/password','POST',{currentPassword:'z',newPassword:'v'})).status,200);
  assert.equal((await client(f.base).request('/api/auth/recover','POST',{username:'Lifecycle',recoveryCode:replacement,newPassword:'w'})).status,401);
  assert.equal((await a.request('/api/auth/delete','POST',{password:'bad',confirmation:'Lifecycle'})).status,401);
  assert.equal((await a.request('/api/auth/delete','POST',{password:'v',confirmation:'Other'})).status,400);
  const activeConv=await f.store.createConversation(registered.value.auth.user_id);
  const running=await f.store.begin(registered.value.auth.user_id,activeConv.id,{clientMessageId:randomUUID(),content:'测试运行中',configVersion:'test',model:'test'});
  assert.equal((await a.request('/api/auth/delete','POST',{password:'v',confirmation:'Lifecycle'})).status,409);await f.store.fail(registered.value.auth.user_id,running.generation.id,'cancelled');
  const token=a.jar.get('friend_account');assert.equal((await a.request('/api/auth/delete','POST',{password:'v',confirmation:'Lifecycle'})).status,200);
  assert.equal(await f.store.accounts.resolve(token),null);assert.equal((await a.request('/api/auth/login','POST',{username:'Lifecycle',password:'v'})).status,401);
  assert.equal((await b.request('/api/conversations/'+ownB.id+'/messages')).status,200);
  const audit=await f.store.data.audit();assert(!audit.spaces.some(s=>s.account?.username==='Lifecycle'));assert(!audit.spaces.flatMap(s=>s.messages).some(m=>m.content==='需要完整导出的记录'));
});
