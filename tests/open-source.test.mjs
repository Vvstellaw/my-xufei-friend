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
  try{const runtime=await openRuntime(root);let text='';await runtime.generate({messages:[{role:'user',content:'今天累了'}],signal:new AbortController().signal,onDelta:s=>{text+=s;}});assert(text.includes('离线演示'));assert.equal(runtime.profile.manifest.version,'open-example-v1');assert(runtime.retrieve(runtime.corpus,'今天工作很累',[],true).paragraphs.length);await assert.rejects(openRuntime(root,{mode:'api'}),/DEEPSEEK_API_KEY/);}finally{globalThis.fetch=originalFetch;}
});

test('clean source demo: no private files, persistent streaming, explicit memory and independent accounts',async t=>{
  const directory=path.resolve('tmp/open-server-'+randomUUID());await mkdir(directory,{recursive:true});
  for(const folder of ['mvp','examples','frontend/dist'])await cp(folder,path.join(directory,folder),{recursive:true});
  await cp('package.json',path.join(directory,'package.json'));
  // The demo must ignore this file. No private corpus, Python or .env is needed.
  await writeFile(path.join(directory,'.env.local'),'MVP_PORT=1\n');
  const portServer=net.createServer();portServer.listen(0,'127.0.0.1');await once(portServer,'listening');const port=portServer.address().port;await new Promise(resolve=>portServer.close(resolve));
  const child=spawn(process.execPath,['mvp/server.mjs'],{cwd:directory,env:{...process.env,FRIEND_MODE:'demo',MVP_PORT:String(port),FRIEND_DB_DIR:path.join(directory,'runtime/private/demo-chat-db'),DEEPSEEK_API_KEY:'unused-example-only',XUFEI_PYTHON:'missing-python'},windowsHide:true,stdio:['ignore','pipe','pipe']});
  let diagnostics='';child.stdout.on('data',b=>{diagnostics+=b;});child.stderr.on('data',b=>{diagnostics+=b;});
  t.after(async()=>{if(child.exitCode===null){const exited=once(child,'exit');child.kill();await exited;}});
  const base='http://127.0.0.1:'+port;let ready=false;
  for(let i=0;i<300;i++){if(child.exitCode!==null)throw new Error('Demo failed: '+diagnostics);ready=await fetch(base+'/api/health',{signal:AbortSignal.timeout(1000)}).then(r=>r.ok).catch(()=>false);if(ready)break;await delay(200);}
  assert(ready,'Demo readiness: '+diagnostics);
  const jar=new Map();
  async function request(p,body){const r=await fetch(base+p,{method:body===undefined?'GET':'POST',headers:{Origin:base,'Content-Type':'application/json',Cookie:[...jar].map(([k,v])=>k+'='+v).join('; ')},...(body===undefined?{}:{body:JSON.stringify(body)})});for(const c of r.headers.getSetCookie()){const pair=c.split(';')[0],i=pair.indexOf('=');jar.set(pair.slice(0,i),pair.slice(i+1));}return r;}
  const health=await(await request('/api/health')).json();assert.equal(health.mode,'demo');assert.equal(health.model,'offline-demo');assert.equal(health.friend_version,'open-example-v1');
  assert.equal((await request('/materials/article')).status,200);assert.equal((await request('/materials/original.jpg')).status,404);
  const conversation=await(await request('/api/conversations',{})).json();
  const packet={conversation_id:conversation.id,client_message_id:randomUUID(),content:'记住：我喜欢热茶。'};
  const text=await(await request('/api/chat',packet)).text();assert(text.includes('event: done'));assert(text.includes('"saved":true'));assert(text.includes('offline-demo'));
  assert.equal((await(await request('/api/memories')).json()).items[0].content,'我喜欢热茶。');
  assert.equal((await request('/api/auth/register',{username:'demo-user',password:'x'})).status,201);
  const exported=await(await request('/api/data/export')).json();assert.equal(exported.messages.length,2);assert.equal(exported.memories.length,1);assert(!JSON.stringify(exported).includes('unused-example-only'));
  assert.equal((await fetch(base+'/api/conversations/'+conversation.id+'/messages')).status,404);
  const files=JSON.parse(await readFile(path.join(directory,'mvp/friend-profile.json'),'utf8'));assert(files.version.startsWith('friend-v2-frozen'));
});
