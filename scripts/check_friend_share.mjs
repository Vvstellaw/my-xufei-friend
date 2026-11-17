import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {readEvents} from '../frontend/src/stream.ts';
const info=JSON.parse(await readFile(new URL('../runtime/private/friend-share-link.json',import.meta.url),'utf8'));
let access={};try{const config=JSON.parse(await readFile(new URL('../runtime/private/friend-entry-config.json',import.meta.url),'utf8'));if(config.origin===info.origin&&config.serviceToken)access={'OAI-Sites-Authorization':'Bearer '+config.serviceToken};}catch(error){if(error.code!=='ENOENT')throw error;}
const origin=info.origin,call=(p,options={})=>fetch(origin+p,{redirect:'manual',signal:AbortSignal.timeout(100000),...options,headers:{...access,...options.headers}});
const resourcesOnly=process.argv.includes('--resources-only');
async function report(name,record){
  const localDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const verification=new URL(`../docs/verification/${localDate}/`,import.meta.url);
  await mkdir(verification,{recursive:true});await writeFile(new URL(name,verification),JSON.stringify(record,null,2));
  console.log(JSON.stringify({...record,reply:undefined}));
}
console.log('CHECK: HTTPS invitation and independent visitors');
assert.equal((await call('/api/bootstrap')).status,403);
const landing=await fetch(info.url,{headers:access,signal:AbortSignal.timeout(20000)});assert.equal(landing.status,200);assert((await landing.text()).includes('开始聊天'));assert.equal(landing.headers.get('referrer-policy'),'same-origin');
const join=async()=>{const r=await fetch(info.url,{method:'POST',headers:{...access,Origin:origin},redirect:'manual',signal:AbortSignal.timeout(20000)});assert.equal(r.status,303);assert(r.headers.get('set-cookie')?.includes('Secure'));return r.headers.get('set-cookie').split(';')[0];};
const a=await join(),b=await join();assert.notEqual(a,b);
const headers=cookie=>({Cookie:cookie,Origin:origin,'Content-Type':'application/json'});
const request=async(cookie,p,method='GET',body)=>{const r=await call(p,{method,headers:headers(cookie),...(body===undefined?{}:{body:JSON.stringify(body)})});return {r,value:await r.json()};};
const bootA=await request(a,'/api/bootstrap'),bootB=await request(b,'/api/bootstrap');assert.equal(bootA.r.status,200);assert.equal(bootA.value.guest_client,true);assert.equal(bootA.value.phone_available,false);assert.equal(bootA.value.conversations.length,0);assert.equal(bootB.value.conversations.length,0);
const home=await call('/',{headers:headers(a)});assert.equal(home.status,200);const html=await home.text();
if(info.temporary!==false)assert.equal(home.headers.get('content-encoding'),'gzip');assert(html.includes('startup-message'),'HTML must remain visible before React loads');
console.log('CHECK: production assets and private route rejection');
await Promise.all([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(m=>m[1]).map(async asset=>{const r=await call(asset,{headers:headers(a)});assert.equal(r.status,200,asset);if(info.temporary!==false)assert.equal(r.headers.get('content-encoding'),'gzip',asset);await r.arrayBuffer();}));
await Promise.all(['/.env.local','/runtime/private/chat-db/PG_VERSION','/runtime/private/friend-share-state.json','/lab/','/api/phone-link'].map(async p=>assert.equal((await call(p,{headers:headers(a),...(p==='/api/phone-link'?{method:'POST',body:'{}'}:{})})).status,404,p)));
assert.equal((await call('/api/conversations',{method:'POST',headers:{...headers(a),Origin:'https://unrelated.example'},body:'{}'})).status,403);
if(resourcesOnly){await report('朋友公网资源复测.json',{checked_at:new Date().toISOString(),origin,https_reachable:true,independent_guests:true,bootstrap:true,frontend_assets:true,gzip:true,visible_startup:true,private_routes_rejected:true,foreign_origin_rejected:true,model_api_calls:0,physical_phone_verified:false});process.exit(0);}
const conversation=await request(a,'/api/conversations','POST',{useMaterials:true,allowWeb:false});assert.equal(conversation.r.status,201);const id=conversation.value.id;
assert.equal((await request(b,`/api/conversations/${id}/messages`)).r.status,404);
console.log('CHECK: one actual DeepSeek response over public HTTPS');
const started=Date.now();const response=await call('/api/chat',{method:'POST',headers:headers(a),body:JSON.stringify({conversation_id:id,client_message_id:randomUUID(),content:'记住：我喜欢散步时看晚霞。今天下班有点累，陪我说两句吧。'})});
assert.equal(response.status,200);assert(response.body);let reply='',done=null,firstEventMs=null,firstDeltaMs=null;
await readEvents(response.body,({event,data})=>{if(firstEventMs===null)firstEventMs=Date.now()-started;if(event==='error')throw new Error(data.error||'public chat failed');if(event==='delta'){firstDeltaMs??=Date.now()-started;reply+=data.text;}if(event==='done')done=data;});
assert(reply.trim());assert.equal(done?.saved,true);
console.log('CHECK: saved reply and isolated memories');
const messages=await request(a,`/api/conversations/${id}/messages`);assert.equal(messages.value.messages.length,2);assert.equal(messages.value.messages[1].content,reply);
const memoriesA=await request(a,'/api/memories'),memoriesB=await request(b,'/api/memories');assert(memoriesA.value.items.some(m=>m.content.includes('散步')));assert.equal(memoriesB.value.items.length,0);
assert.equal((await request(b,`/api/memories/${memoriesA.value.items[0].id}/source`)).r.status,404);
const record={checked_at:new Date().toISOString(),origin,https_reachable:true,invitation_reusable:true,frontend_assets:true,separate_visitors:true,cross_visitor_messages_rejected:true,cross_visitor_memory_rejected:true,private_routes_rejected:true,foreign_origin_rejected:true,model_api_calls:1,first_event_ms:firstEventMs,first_delta_ms:firstDeltaMs,total_ms:Date.now()-started,reply_saved:true,memory_saved:true,model:done.model,physical_phone_verified:false,browser_interaction_verified:false,reply};
await report(info.temporary===false?'朋友固定入口验收.json':'朋友公网内测.json',{...record,platform_service_access_used:!!access['OAI-Sites-Authorization']});
