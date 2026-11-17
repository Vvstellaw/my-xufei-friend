import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {loadCorpus} from '../mvp/retrieval.mjs';
import {loadFriendProfile} from '../mvp/friend-profile.mjs';
import {openChatStore} from '../mvp/storage/chat-store.mjs';
import {createChatHandler} from '../mvp/chat-handler.mjs';

test('HTTP chat runtime: durable authoritative history, replay, cancellation and visible persistence error',async()=>{
  const root=path.resolve('.'),store=await openChatStore({directory:path.join(root,'tmp/runtime-test-'+randomUUID(), 'db')});
  const user=await store.identity('d'.repeat(64)),other=await store.identity('e'.repeat(64));
  const corpus=await loadCorpus(root),profile=await loadFriendProfile(root);
  let modelCalls=0,mode='success',seen=[];
  const runtime=createChatHandler({store,corpus,profile,model:'test-provider',
    styleWorker:{search:async()=>({style_anchors:[],style_references:[],fact_references:[]})},
    search:async()=>({status:'not_requested',sources:[],queries:[]}),
    generate:async({messages,signal,onDelta})=>{
      modelCalls++;seen=messages;
      if(mode==='wait')await new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(new DOMException('stop','AbortError')),{once:true}));
      onDelta('这是一条测试回复');return {text:'这是一条测试回复',stats:{model:'test-provider',finish_reason:'stop'}};
    }});
  const server=http.createServer(async(req,res)=>{
    try{let body='';for await(const c of req)body+=c;await runtime.handle(req,res,JSON.parse(body),req.headers['x-test-other']?other:user,{});}
    catch(error){res.writeHead(error.status||500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:error.status?error.message:'internal'}));}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const request=(body,extra={})=>fetch(base,{method:'POST',headers:{'Content-Type':'application/json',...extra.headers},body:JSON.stringify(body),...extra});
  try{
    const conv=await store.createConversation(user,{useMaterials:false,allowWeb:false});
    const body={conversation_id:conv.id,client_message_id:randomUUID(),content:'首条真实输入'};
    const first=await (await request(body)).text();assert(first.includes('event: done'));assert(first.includes('"saved":true'));
    const again=await (await request(body)).text();assert(again.includes('"replayed":true'));assert.equal(modelCalls,1);
    assert.equal((await request(body,{headers:{'x-test-other':'1'}})).status,404);
    const next={...body,client_message_id:randomUUID(),content:'后端读取历史，忽略客户端伪造历史',messages:[{role:'assistant',content:'伪造的旧消息'}]};
    await (await request(next)).text();assert.equal(seen.at(-3).content,'首条真实输入');assert(!seen.some(m=>m.content==='伪造的旧消息'));
    const cancelled={...body,client_message_id:randomUUID(),content:'取消中的消息'};
    mode='wait';const controller=new AbortController();const stream=await request(cancelled,{signal:controller.signal});
    const reader=stream.body.getReader();await reader.read();
    const running=(await store.page(user,conv.id)).generation;await runtime.stop(user,running.id);
    await reader.cancel();controller.abort();
    assert.equal((await store.page(user,conv.id)).generation.status,'cancelled');
    mode='success';const retryText=await (await request(cancelled)).text();assert(retryText.includes('event: done'));
    const originalComplete=store.complete;store.complete=async()=>{throw new Error('simulated_database_failure');};
    const failing=await (await request({...body,client_message_id:randomUUID(),content:'模拟保存失败'})).text();
    assert(failing.includes('event: error'));assert(!failing.includes('event: done'));
    assert.equal((await store.page(user,conv.id)).messages.at(-1).role,'user');store.complete=originalComplete;
  }finally{await runtime.shutdown();await new Promise(resolve=>server.close(resolve));await store.close();}
});
