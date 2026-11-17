import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {stripTypeScriptTypes} from 'node:module';

test('frontend state: streaming across pages, next draft, stop/retry, errors and unconfirmed outbox',async()=>{
  // Exercise the actual client state class without automating or attaching to a browser.
  const directory=path.resolve('tmp/frontend-store-'+randomUUID());await mkdir(directory,{recursive:true});
  for(const name of ['api','stream','uuid','store']){
    const input=await readFile('frontend/src/'+name+'.ts','utf8');
    const js=stripTypeScriptTypes(input,{mode:'strip'})
      .replace(/(['"])\.\/(api|stream|uuid)\1/g,(_,quote,module)=>quote+'./'+module+'.mjs'+quote);
    await writeFile(path.join(directory,name+'.mjs'),js);
  }
  const original={location:globalThis.location,localStorage:globalThis.localStorage,fetch:globalThis.fetch};
  const storage=new Map();globalThis.location={search:'?qa=1'};
  globalThis.localStorage={getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)};
  const conv={id:randomUUID(),title:'测试聊天',use_materials:false,allow_web:false,created_at:new Date().toISOString(),updated_at:new Date().toISOString()};
  const messages=[],note={id:randomUUID(),content:'我喜欢热茶。',source_message_id:randomUUID(),conversation_id:conv.id,revision:1,updated_at:new Date().toISOString()};
  let pending=null,chatFail=false,pageFail=false,memoryFail=false,saveConflict=false,createCalls=0;
  const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
  const send=(event,data)=>pending.controller.enqueue(new TextEncoder().encode('event: '+event+'\ndata: '+JSON.stringify(data)+'\n\n'));
  const finish=()=>{const assistant={id:randomUUID(),role:'assistant',content:'测试回复',created_at:new Date().toISOString(),meta:{stats:{model:'test'},retrieval:{paragraphs:[]}}};messages.push(assistant);send('delta',{text:assistant.content});send('done',{saved:true,assistant_message_id:assistant.id});pending.controller.close();pending=null;};
  const until=async(check)=>{for(let i=0;i<100;i++){if(check())return;await new Promise(r=>setTimeout(r,5));}throw new Error('client state did not settle');};
  globalThis.fetch=async(input,init={})=>{
    const url=new URL(String(input),'http://unit.test'),method=init.method||'GET',body=init.body?JSON.parse(init.body):null;
    if(url.pathname==='/api/health')return json({status:'ok'});
    if(url.pathname==='/api/bootstrap')return json({conversations:[conv]});
    if(url.pathname==='/api/conversations'){createCalls++;return json({...conv,id:randomUUID()});}
    if(url.pathname.endsWith('/messages')){
      if(pageFail)return json({error:'读取失败'},503);
      return json({conversation:conv,messages:url.search?[]:messages,older_cursor:url.search?null:'100',generation:null});
    }
    if(url.pathname==='/api/memories')return memoryFail?json({error:'记忆读取失败'},503):json({enabled:true,items:[note]});
    if(url.pathname==='/api/memories/'+note.id)return saveConflict?json({error:'版本冲突，请重新读取'},409):json(note);
    if(url.pathname.endsWith('/stop'))return json({stopped:true});
    if(url.pathname==='/api/chat'){
      if(chatFail)return json({error:'暂时离线'},503);
      let user=messages.find(m=>m.client_message_id===body.client_message_id);
      if(!user){user={id:randomUUID(),client_message_id:body.client_message_id,role:'user',content:body.content,created_at:new Date().toISOString(),meta:{}};messages.push(user);}
      const stream=new ReadableStream({start(controller){pending={controller,user};controller.enqueue(new TextEncoder().encode('event: accepted\ndata: '+JSON.stringify({request_id:randomUUID(),user_message_id:user.id})+'\n\n'));init.signal.addEventListener('abort',()=>{controller.error(new DOMException('stopped','AbortError'));pending=null;},{once:true});}});
      return new Response(stream,{headers:{'Content-Type':'text/event-stream'}});
    }
    throw new Error('Unexpected client request: '+url.pathname);
  };
  try{
    const {FriendStore}=await import(pathToFileURL(path.join(directory,'store.mjs')).href);const client=new FriendStore();
    await client.bootstrap();assert.equal(client.snapshot().phase,'ready');
    client.setDraft('第一句话');client.send();await until(()=>pending);assert(client.snapshot().busy);
    client.navigate('memory');client.setDraft('下一句草稿');await client.newConversation();assert.equal(createCalls,0);
    finish();await until(()=>!client.snapshot().busy&&client.snapshot().chat.phase==='ready');
    assert.equal(client.snapshot().page,'memory');assert.equal(client.snapshot().draft,'下一句草稿');assert.equal(client.snapshot().chat.messages.length,2);
    client.navigate('chat');client.setDraft('需要取消的消息');client.send();await until(()=>pending);await client.stop();await until(()=>!client.snapshot().busy);
    assert(client.failedMessage);assert.equal(messages.filter(m=>m.role==='user').length,2);
    client.retry();await until(()=>pending);finish();await until(()=>!client.snapshot().busy&&client.snapshot().chat.phase==='ready');assert.equal(messages.filter(m=>m.role==='user').length,2);
    saveConflict=true;await assert.rejects(client.saveMemory(note,'新的编辑内容'),/版本冲突/);assert.equal(client.snapshot().actionBusy,false);assert.equal(client.snapshot().memories.items[0].content,note.content);
    memoryFail=true;await client.loadMemories();assert.equal(client.snapshot().memories.phase,'error');assert.equal(client.snapshot().memories.items.length,1);memoryFail=false;await client.loadMemories();
    pageFail=true;await client.loadChat();assert(client.snapshot().chat.error);assert.equal(client.snapshot().chat.messages.length,4);pageFail=false;await client.loadChat();
    chatFail=true;client.setDraft('尚未确认送达');client.send();await until(()=>!client.snapshot().busy);assert(client.failedMessage);
    const key='friend-server-ui-v1-qa';assert(JSON.parse(storage.get(key)).outbox[conv.id]);
    await client.loadChat(conv.id,true);assert(JSON.parse(storage.get(key)).outbox[conv.id],'local pending bubble must not be mistaken for server acknowledgment');
    chatFail=false;client.retry();await until(()=>pending);finish();await until(()=>!client.snapshot().busy&&client.snapshot().chat.phase==='ready');assert.equal(messages.filter(m=>m.role==='user').length,3);assert(!JSON.parse(storage.get(key)).outbox[conv.id]);
  }finally{globalThis.location=original.location;globalThis.localStorage=original.localStorage;globalThis.fetch=original.fetch;}
});
