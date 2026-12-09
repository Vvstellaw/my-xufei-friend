import test from 'node:test';
import assert from 'node:assert/strict';
import {modelConfigVault} from '../mvp/model-config.mjs';
import {deepSeekProvider} from '../mvp/model-provider.mjs';

test('BYOK vault: browser/account/QA isolation, expiry, clear, origin and HTTPS boundaries',()=>{
  let time=1000;const vault=modelConfigVault({now:()=>time,ttlMs:10000,maxEntries:2});
  const req=(extra={})=>({method:'PUT',headers:{host:'localhost:4177',origin:'http://localhost:4177','content-type':'application/json',...extra.headers},socket:{localAddress:'127.0.0.1',remoteAddress:'127.0.0.1',...extra.socket},...Object.fromEntries(Object.entries(extra).filter(([k])=>!['headers','socket'].includes(k)))});
  const call=(r,user,body)=>{let status,value;const headers={};const res={getHeader:n=>headers[n],setHeader:(n,v)=>{headers[n]=v;}};vault.handle(r,res,new URL('http://localhost/api/model-config'),user,body,(_,s,v)=>{status=s;value=v;});return {status,value,cookie:headers['Set-Cookie']?.at(-1).split(';')[0],headers};};
  try{
    const a=call(req(),'a',{api_key:'fixture-key-A',model:'deepseek-flash'}),b=call(req(),'b',{api_key:'fixture-key-B'});
    assert.equal(a.status,200);assert(!JSON.stringify(a).includes('fixture-key-A'));assert.match(a.headers['Set-Cookie'][0],/HttpOnly/);
    const ar=req({headers:{cookie:a.cookie}}),br=req({headers:{cookie:b.cookie}});
    assert.equal(vault.get(ar,'a').key,'fixture-key-A');assert.equal(vault.get(br,'b').key,'fixture-key-B');
    assert.equal(vault.get(ar,'b'),null);assert.equal(vault.get(req(),'a'),null);assert.equal(vault.get(req({headers:{cookie:a.cookie,'x-friend-space':'qa'}}),'a'),null);
    assert.equal(call(req({headers:{origin:'https://evil.example'}}),'a',{api_key:'other'}).status,403);
    assert.equal(call(req({socket:{localAddress:'192.168.1.12'}}),'a',{api_key:'other'}).status,403);
    assert.equal(call(req({headers:{cookie:a.cookie}}),'a',{api_key:'bad\nkey'}).status,400);
    const secure=call(req({headers:{cookie:a.cookie,'x-friend-https':'1'}}),'a',{api_key:'other'});assert.equal(secure.status,429,'bounded vault');
    call({...ar,method:'DELETE'},'a');assert.equal(vault.get(ar,'a'),null);assert.equal(vault.get(br,'b').key,'fixture-key-B');
    const s=call(req({headers:{'x-friend-https':'1'}}),'a',{api_key:'secure-fixture'});assert.match(s.cookie,/^__Host-friend_model=/);assert.match(s.headers['Set-Cookie'][0],/; Secure/);
    time+=10001;assert.equal(vault.status(br,'b').configured,false);
    vault.close();assert.equal(vault.get(req({headers:{cookie:s.cookie,'x-friend-https':'1'}}),'a'),null);
  }finally{vault.close();}
});

test('DeepSeek uses the selected user key only; missing/invalid keys have safe errors without network diagnostics',async()=>{
  const profile={manifest:{thinking:{type:'disabled'},max_tokens:20,temperature:0.8}},seen=[];
  const fetchImpl=async(url,options)=>{seen.push([url,options.headers.Authorization,JSON.parse(options.body).model]);return new Response('data: '+JSON.stringify({choices:[{delta:{content:'测试回复'},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n');};
  for(const key of ['fixture-key-A','fixture-key-B']){
    let text='';const result=await deepSeekProvider({apiKey:key,model:'deepseek-flash',profile,fetchImpl})({messages:[{role:'user',content:'你好'}],signal:new AbortController().signal,onDelta:s=>{text+=s;}});
    assert.equal(text,'测试回复');assert.equal(result.text,text);assert(!JSON.stringify(result).includes(key));
  }
  assert.deepEqual(seen.map(x=>x[1]),['Bearer fixture-key-A','Bearer fixture-key-B']);assert(seen.every(x=>x[0]==='https://api.deepseek.com/chat/completions'));
  await assert.rejects(deepSeekProvider({model:'deepseek-flash',profile,fetchImpl})({}),e=>e.publicMessage.includes('设置'));
  await assert.rejects(deepSeekProvider({apiKey:'fixture-key-A',model:'deepseek-flash',profile,fetchImpl:async()=>new Response('sensitive provider text',{status:401})})({}),e=>e.publicMessage.includes('无效')&&!e.message.includes('fixture-key-A'));
});
