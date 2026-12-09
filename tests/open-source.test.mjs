import test from 'node:test';
import assert from 'node:assert/strict';
import {cp,mkdir,writeFile,readFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import net from 'node:net';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {openRuntime} from '../mvp/open-runtime.mjs';

test('offline runtime works with only original examples and never calls fetch',async()=>{
  const root=path.resolve('tmp/open-fixtures-'+randomUUID());await mkdir(root,{recursive:true});await cp('examples',path.join(root,'examples'),{recursive:true});
  const originalFetch=globalThis.fetch;globalThis.fetch=()=>{throw new Error('Offline demo attempted network access');};
  try{const runtime=await openRuntime(root);let text='';await runtime.generate({messages:[{role:'user',content:'今天累了'}],signal:new AbortController().signal,onDelta:s=>{text+=s;}});assert(text.includes('离线演示'));assert.equal(runtime.profile.manifest.version,'open-example-v1');assert(runtime.retrieve(runtime.corpus,'今天工作很累',[],true).paragraphs.length);const apiRuntime=await openRuntime(root,{mode:'api'});await assert.rejects(apiRuntime.generate({}),/missing_api_key/);}finally{globalThis.fetch=originalFetch;}
});

test('clean source demo: no private files, persistent streaming, explicit memory and independent accounts',async t=>{
  const directory=path.resolve('tmp/open-server-'+randomUUID());await mkdir(directory,{recursive:true});
  for(const folder of ['mvp','examples','frontend/dist'])await cp(folder,path.join(directory,folder),{recursive:true});
  await cp('package.json',path.join(directory,'package.json'));
  // The demo must ignore this file. No private corpus, Python or .env is needed.
  await writeFile(path.join(directory,'.env.local'),'MVP_PORT=1\n');
  const portServer=net.createServer();portServer.listen(0,'127.0.0.1');await once(portServer,'listening');const port=portServer.address().port;await new Promise(resolve=>portServer.close(resolve));
  await writeFile(path.join(directory,'mock-provider.mjs'),`globalThis.fetch=async(url,options)=>{if(url!=='https://api.deepseek.com/chat/completions')throw new Error('Unexpected network call');const key=options.headers.Authorization;const text=key==='Bearer fixture-key-A'?'模型A':key==='Bearer fixture-key-B'?'模型B':'WRONG KEY';return new Response('data: '+JSON.stringify({choices:[{delta:{content:text},finish_reason:'stop'}]})+'\\n\\ndata: [DONE]\\n\\n');};`);
  const child=spawn(process.execPath,['--import','./mock-provider.mjs','mvp/server.mjs'],{cwd:directory,env:{...process.env,FRIEND_MODE:'demo',MVP_PORT:String(port),FRIEND_DB_DIR:path.join(directory,'runtime/private/demo-chat-db'),DEEPSEEK_API_KEY:'unused-example-only',XUFEI_PYTHON:'missing-python'},windowsHide:true,stdio:['ignore','pipe','pipe']});
  let diagnostics='';child.stdout.on('data',b=>{diagnostics+=b;});child.stderr.on('data',b=>{diagnostics+=b;});
  t.after(async()=>{if(child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');child.kill();await exited;}});
  const base='http://127.0.0.1:'+port;let ready=false;
  for(let i=0;i<300;i++){if(child.exitCode!==null)throw new Error('Demo failed: '+diagnostics);ready=await fetch(base+'/api/health',{signal:AbortSignal.timeout(1000)}).then(r=>r.ok).catch(()=>false);if(ready)break;await delay(200);}
  assert(ready,'Demo readiness: '+diagnostics);
  const jar=new Map();
  async function request(p,body,method=body===undefined?'GET':'POST'){const r=await fetch(base+p,{method,headers:{Origin:base,'Content-Type':'application/json',Cookie:[...jar].map(([k,v])=>k+'='+v).join('; ')},...(body===undefined?{}:{body:JSON.stringify(body)})});for(const c of r.headers.getSetCookie()){const pair=c.split(';')[0],i=pair.indexOf('=');jar.set(pair.slice(0,i),pair.slice(i+1));}return r;}
  const health=await(await request('/api/health')).json();assert.equal(health.mode,'demo');assert.equal(health.model,'offline-demo');assert.equal(health.friend_version,'open-example-v1');
  assert.equal((await request('/materials/article')).status,200);assert.equal((await request('/materials/original.jpg')).status,404);
  const conversation=await(await request('/api/conversations',{})).json();
  const packet={conversation_id:conversation.id,client_message_id:randomUUID(),content:'记住：我喜欢热茶。'};
  const text=await(await request('/api/chat',packet)).text();assert(text.includes('event: done'));assert(text.includes('"saved":true'));assert(text.includes('offline-demo'));
  assert.equal((await(await request('/api/memories')).json()).items[0].content,'我喜欢热茶。');
  assert.equal((await request('/api/auth/register',{username:'demo-user',password:'x'})).status,201);
  const exported=await(await request('/api/data/export')).json();assert.equal(exported.messages.length,2);assert.equal(exported.memories.length,1);assert(!JSON.stringify(exported).includes('unused-example-only'));
  assert.equal((await fetch(base+'/api/conversations/'+conversation.id+'/messages')).status,404);
  assert.equal((await request('/api/model-config',{api_key:'fixture-key-A',model:'deepseek-flash'},'PUT')).status,200);
  const accountConv=await(await request('/api/conversations',{})).json();
  const ask=async()=>await(await request('/api/chat',{conversation_id:accountConv.id,client_message_id:randomUUID(),content:'你好'})).text();
  assert((await ask()).includes('模型A'));
  const guestConfig=await(await fetch(base+'/api/model-config')).json();assert.equal(guestConfig.configured,false);
  assert.equal((await request('/api/model-config',{api_key:'fixture-key-B'},'PUT')).status,200);assert((await ask()).includes('模型B'));
  const full=JSON.stringify(await(await request('/api/data/export')).json());assert(!full.includes('fixture-key-A'));assert(!full.includes('fixture-key-B'));
  assert.equal((await request('/api/model-config',undefined,'DELETE')).status,200);assert((await ask()).includes('offline-demo'));
  await request('/api/model-config',{api_key:'fixture-key-A'},'PUT');await request('/api/auth/logout',{});
  assert.equal((await(await request('/api/model-config')).json()).configured,false);
  await request('/api/auth/login',{username:'demo-user',password:'x'});assert.equal((await(await request('/api/model-config')).json()).configured,false);
  assert(!diagnostics.includes('fixture-key-A'));assert(!diagnostics.includes('fixture-key-B'));
  const files=JSON.parse(await readFile(path.join(directory,'mvp/friend-profile.json'),'utf8'));assert(files.version.startsWith('friend-v2-frozen'));
  const exited=once(child,'exit');child.kill();await exited;
  await writeFile(path.join(directory,'.env.local'),'DEEPSEEK_API_KEY=unused-example-only\n');
  const apiChild=spawn(process.execPath,['--import','./mock-provider.mjs','mvp/server.mjs','--api'],{cwd:directory,env:{...process.env,MVP_PORT:String(port),FRIEND_DB_DIR:path.join(directory,'api-db'),DEEPSEEK_API_KEY:'unused-example-only'},windowsHide:true,stdio:['ignore','pipe','pipe']});
  let apiDiagnostics='';apiChild.stdout.on('data',b=>{apiDiagnostics+=b;});apiChild.stderr.on('data',b=>{apiDiagnostics+=b;});
  t.after(async()=>{if(apiChild.exitCode===null&&apiChild.signalCode===null){const stopped=once(apiChild,'exit');apiChild.kill();await stopped;}});
  ready=false;for(let i=0;i<300;i++){if(apiChild.exitCode!==null)throw new Error('API test server exited: '+apiChild.exitCode);ready=await fetch(base+'/api/health',{signal:AbortSignal.timeout(1000)}).then(r=>r.ok).catch(()=>false);if(ready)break;await delay(200);}assert(ready,'API mode starts without owner key');
  jar.clear();const apiConv=await(await request('/api/conversations',{})).json(),apiPacket={conversation_id:apiConv.id,client_message_id:randomUUID(),content:'你好'};
  assert.equal((await request('/api/chat',apiPacket)).status,428,'environment key must never act as owner fallback');
  await request('/api/model-config',{api_key:'fixture-key-B'},'PUT');assert((await(await request('/api/chat',apiPacket)).text()).includes('模型B'));
});
