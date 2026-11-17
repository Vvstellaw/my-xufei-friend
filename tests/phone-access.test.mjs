import test from 'node:test';
import assert from 'node:assert/strict';
import {createPhoneAccess} from '../mvp/phone-access.mjs';
import {makeUuid} from '../frontend/src/uuid.ts';
const req=(url,cookie='')=>({method:'GET',url,headers:{cookie},socket:{localAddress:'192.168.1.12',localPort:4176}});
const response=()=>({status:0,headers:{},body:'',writeHead(status,headers){this.status=status;this.headers=headers;},end(body=''){this.body=body;}});
test('phone pairing: one use, ownership, expiration, revocation and loopback boundary',()=>{
  let now=0;const phone=createPhoneAccess({host:'192.168.1.12',port:4176,clock:()=>now});
  assert.throws(()=>phone.issue('user-a'),{status:503});phone.setReady(true);
  const denied=response();assert(phone.authorize(req('/api/bootstrap'),denied,new URL('http://test/api/bootstrap')).handled);assert.equal(denied.status,403);
  const invite=phone.issue('user-a',true),pair=response();
  const preview=response();phone.authorize(req(new URL(invite.url).pathname),preview,new URL(invite.url));assert.equal(preview.status,200);assert(preview.body.includes('连接这台电脑'));assert(!preview.headers['Set-Cookie']);
  assert.equal(preview.headers['Referrer-Policy'],'same-origin','native pairing forms must retain their same-origin Origin');
  const post=req(new URL(invite.url).pathname);post.method='POST';phone.authorize(post,pair,new URL(invite.url));assert.equal(pair.status,303);assert(pair.headers.Location.includes('qa=1'));assert(pair.headers['Set-Cookie'].includes('SameSite=Lax'));
  assert(pair.headers['Set-Cookie'].includes('HttpOnly'));const cookie=pair.headers['Set-Cookie'].split(';')[0];
  const allowed=phone.authorize(req('/api/bootstrap',cookie),response(),new URL('http://test/api/bootstrap'));assert.equal(allowed.user,'user-a');
  const reused=response();phone.authorize(req(new URL(invite.url).pathname),reused,new URL(invite.url));assert.equal(reused.status,403);
  const reopened=response();phone.authorize(req(new URL(invite.url).pathname,cookie),reopened,new URL(invite.url));assert.equal(reopened.status,303);assert(reopened.headers.Location.includes('qa=1'));
  const local=req('/api/bootstrap',cookie);local.socket.localAddress='127.0.0.1';local.socket.localPort=4174;assert.equal(phone.authorize(local,response(),new URL('http://test/api/bootstrap')).user,null);
  phone.revoke('user-a');const revoked=response();phone.authorize(req('/',cookie),revoked,new URL('http://test'));assert.equal(revoked.status,403);
  const expired=phone.issue('user-b');now+=31*60*1000;const invalid=response();phone.authorize(req(new URL(expired.url).pathname),invalid,new URL(expired.url));assert.equal(invalid.status,403);
});
test('LAN HTTP UUID creation needs no randomUUID method',()=>{
  const ids=new Set();for(let i=0;i<500;i++){const id=makeUuid({getRandomValues:globalThis.crypto.getRandomValues.bind(globalThis.crypto)});assert.match(id,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);ids.add(id);}assert.equal(ids.size,500);
});
