import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
const base=process.env.MVP_TEST_BASE||'http://127.0.0.1:4174';
async function newClient(){
  const boot=await fetch(base+'/api/bootstrap',{headers:{'X-Friend-Space':'qa'}});assert.equal(boot.status,200);
  const cookie=boot.headers.get('set-cookie')?.split(';')[0];assert(cookie);
  return async(url,method='GET',body)=>fetch(base+url,{method,headers:{Cookie:cookie,'X-Friend-Space':'qa','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
}
const alice=await newClient(),bob=await newClient();
const imported=await (await alice('/api/import-legacy','POST',{id:randomUUID(),messages:[{role:'user',text:'测试偏好：我喜欢白开水。'}]})).json();
assert.equal((await bob('/api/conversations/'+imported.id+'/messages')).status,404);
const page=await (await alice('/api/conversations/'+imported.id+'/messages')).json();
const saved=await (await alice('/api/memories','POST',{source_message_id:page.messages[0].id,content:'我喜欢白开水。'})).json();assert(saved.id);
assert.equal((await bob('/api/memories/'+saved.id+'/source')).status,404);
assert.equal((await bob('/api/memories/'+saved.id,'PATCH',{content:'越权修改',revision:1})).status,404);
assert.equal((await bob('/api/memories/'+saved.id,'DELETE')).status,404);
const revision=await (await alice('/api/memories/'+saved.id,'PATCH',{content:'我喜欢热茶。',revision:saved.revision})).json();assert.equal(revision.revision,2);
assert.equal((await alice('/api/memories/'+saved.id,'PATCH',{content:'旧版本修改',revision:1})).status,409);
await alice('/api/memory-settings','PATCH',{enabled:false});
const paused=await (await alice('/api/memories')).json();assert.equal(paused.enabled,false);
assert.equal((await alice('/api/memories','POST',{source_message_id:page.messages[0].id,content:'不能新增'})).status,409);
await alice('/api/memory-settings','PATCH',{enabled:true});
assert.equal((await alice('/api/memories/'+saved.id,'DELETE')).status,200);
assert.equal((await (await alice('/api/memories')).json()).items.length,0);
const tombstone=await (await alice('/api/memories','POST',{source_message_id:page.messages[0].id,content:'不能从旧来源重建'})).json();assert.equal(tombstone.status,'deleted');
console.log('PASS: cookie identities, conversation and memory ownership, revision conflict, pause, deletion tombstone. Model API calls: 0.');
