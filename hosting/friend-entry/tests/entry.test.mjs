import test from 'node:test';
import assert from 'node:assert/strict';
import {createEntry} from '../worker/index.js';
const site='https://friends.example',secret='test-only-secret';
function setup(options={}){
  let stored=null;const env={BRIDGE_KEY:secret,ROUTES:{get:async()=>stored?{json:async()=>JSON.parse(stored)}:null,put:async(_key,value)=>{stored=value;}}};
  return {env,handle:createEntry(options),saved:()=>stored};
}
const req=(p,options={})=>new Request(site+p,options);
const register=(handle,env,origin,at=Date.now(),key=secret)=>handle(req('/_bridge/route',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({origin,at})}),env);
test('only authenticated publishers can register public tunnel routes; stale and private targets rejected',async()=>{
  const s=setup();assert.equal((await register(s.handle,s.env,'https://one.app.lhr.life',Date.now(),'wrong')).status,403);assert.equal(s.saved(),null);
  assert.equal((await register(s.handle,s.env,'http://127.0.0.1:4174')).status,400);
  assert.equal((await register(s.handle,s.env,'https://one.app.lhr.life',Date.now()-120000)).status,400);
  const at=Date.now();assert.equal((await register(s.handle,s.env,'https://one.app.lhr.life',at)).status,200);
  assert.equal((await register(s.handle,s.env,'https://old.app.lhr.life',at-1)).status,409);
  assert.equal((await s.handle(req('/runtime/private/friend-share-state.json'),s.env)).status,404);
  assert.equal((await s.handle(req('/api/chat',{method:'POST',headers:{Origin:'https://evil.example'}}),s.env)).status,403);
});
test('stable visitor cookies survive backend domain rotation; Origin is checked before rewriting',async()=>{
  const calls=[],s=setup({fetcher:async(url,options)=>{calls.push({url,options});return new Response('{}',{headers:{'Content-Type':'application/json'}});}});
  await register(s.handle,s.env,'https://one.app.lhr.life');
  const cookie='__Host-friend_guest=existing-signed-guest';
  const ask=()=>s.handle(req('/api/bootstrap',{headers:{Cookie:cookie,Origin:site}}),s.env);
  assert.equal((await ask()).status,200);
  await register(s.handle,s.env,'https://two.app.lhr.life');assert.equal((await ask()).status,200);
  assert(calls[0].url.startsWith('https://one.app.lhr.life/'));assert(calls[1].url.startsWith('https://two.app.lhr.life/'));
  assert.equal(calls[0].options.headers.get('Cookie'),calls[1].options.headers.get('Cookie'));assert.equal(calls[1].options.headers.get('Origin'),'https://two.app.lhr.life');
  assert.equal((await s.handle(req('/api/conversations',{method:'POST',headers:{Origin:site},body:'{}'}),s.env)).status,200);
  assert.equal((await s.handle(req('/api/conversations',{method:'POST',body:'{}'}),s.env)).status,403);
});
test('public assets remain available offline; no-tunnel failures become useful errors and SSE stays streaming',async()=>{
  let time=Date.now(),mode='broken';const s=setup({now:()=>time,assets:{'/':{type:'text/html',data:btoa('<p>startup</p>')}},fetcher:async()=>{
    if(mode==='broken')return new Response('no tunnel',{status:502});
    return new Response(new ReadableStream({start(controller){controller.enqueue(new TextEncoder().encode('event: accepted\ndata: {}\n\n'));setTimeout(()=>{controller.enqueue(new TextEncoder().encode('event: done\ndata: {}\n\n'));controller.close();},40);}}),{headers:{'Content-Type':'text/event-stream'}});
  }});
  assert.equal((await s.handle(req('/'),s.env)).status,200);assert.equal((await s.handle(req('/api/bootstrap'),s.env)).status,503);
  await register(s.handle,s.env,'https://one.app.lhr.life',time);
  const broken=await s.handle(req('/api/bootstrap'),s.env);assert.equal(broken.status,503);assert(!(await broken.text()).includes('no tunnel'));
  mode='stream';const stream=await s.handle(req('/api/chat',{method:'POST',headers:{Origin:site},body:'{}'}),s.env);assert.equal(stream.status,200);
  const reader=stream.body.getReader();assert(new TextDecoder().decode((await reader.read()).value).includes('accepted'));assert(new TextDecoder().decode((await reader.read()).value).includes('done'));
  time+=181000;assert.equal((await s.handle(req('/api/bootstrap'),s.env)).status,503,'expired registrations fail closed');
});
