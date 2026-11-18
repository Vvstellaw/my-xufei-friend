import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {Readable} from 'node:stream';
import {gunzipSync} from 'node:zlib';
import {createShareGateway,newShareState} from '../mvp/share-gateway.mjs';
import {tunnelOrigin} from '../mvp/share-tunnel.mjs';
import {startShareHeartbeat} from '../mvp/share-heartbeat.mjs';

// Node fetch ignores a caller-supplied Host; use HTTP so these tests exercise
// the actual public Host boundary rather than silently sending loopback Host.
const httpFetch=(url,options={})=>new Promise((resolve,reject)=>{
  const req=http.request(url,{method:options.method||'GET',headers:options.headers},res=>resolve(new Response(Readable.toWeb(res),{status:res.statusCode,headers:res.headers})));
  req.on('error',reject);req.end(options.body);
});

test('tunnel address detection excludes admin banners and supports actual assigned domains',()=>{
  const banner='To manage domains: https://admin.localhost.run/\nhttps://localhost.run/docs/\n';
  assert.equal(tunnelOrigin(banner),null);
  assert.equal(tunnelOrigin(banner+'abc123.app.lhr.life tunneled, https://abc123.app.lhr.life'),'https://abc123.app.lhr.life');
  assert.equal(tunnelOrigin(banner+'https://abc123.lhr.life'),'https://abc123.lhr.life');
  assert.equal(tunnelOrigin(banner+'https://old.app.lhr.life\nrotated to https://new.app.lhr.life'),'https://new.app.lhr.life','live SSH connections may receive a replacement domain');
});

test('shared invite admits independent guests; credentials, origin and private routes stay isolated',async t=>{
  const seen=[],records=new Map();let abortObserved=false;
  const upstream=http.createServer(async(req,res)=>{
    seen.push({url:req.url,headers:req.headers});const identity=req.headers.cookie;
    if(req.url==='/assets/example.js'){res.setHeader('Content-Type','text/javascript');res.end('/* test script */'+ 'hello'.repeat(1000));return;}
    if(req.url==='/api/bootstrap'){res.setHeader('Set-Cookie','friend_local=must-not-leak');res.end(JSON.stringify({conversations:records.get(identity)||[],phone_available:true}));return;}
    if(req.url==='/api/conversations'&&req.method==='POST'){const rows=records.get(identity)||[];rows.push({id:identity.slice(-8)});records.set(identity,rows);res.end(JSON.stringify(rows.at(-1)));return;}
    if(req.url==='/api/chat'){
      res.writeHead(200,{'Content-Type':'text/event-stream'});res.write('event: accepted\ndata: {}\n\n');
      const timer=setTimeout(()=>res.end('event: done\ndata: {"saved":true}\n\n'),80);
      res.on('close',()=>{if(!res.writableEnded)abortObserved=true;clearTimeout(timer);});return;
    }
    res.end('{}');
  });upstream.listen(0,'127.0.0.1');await once(upstream,'listening');
  const state=newShareState(),publicOrigin='https://friends.example',gateway=createShareGateway({state,origin:()=>publicOrigin,upstream:`http://127.0.0.1:${upstream.address().port}`,limits:{guests:3,perGuest:2,total:3}});
  gateway.listen(0,'127.0.0.1');await once(gateway,'listening');
  t.after(()=>{gateway.closeAllConnections();gateway.close();upstream.closeAllConnections();upstream.close();});
  const base=`http://127.0.0.1:${gateway.address().port}`,invite='/invite/'+state.invite;
  const request=(p,options={})=>httpFetch(base+p,{...options,headers:{Host:'friends.example',...options.headers}});
  const live=await request('/_share/live');assert.equal(live.status,200);assert.deepEqual(await live.json(),{service:'xufei-friend-share',status:'ok'});assert.equal(Object.keys(state.guests).length,0,'heartbeat does not create visitors');assert.equal(seen.length,0,'heartbeat never reaches the model/backend');
  assert.equal((await request('/')).status,200,'public UI must let existing accounts reach login without a new invite');
  assert.equal((await request('/api/bootstrap')).status,403,'uninvited guests still cannot read records');
  assert.equal((await request(invite,{headers:{Host:'wrong.example'}})).status,403);
  const landing=await request(invite);assert.equal(landing.status,200);assert.equal(landing.headers.get('referrer-policy'),'same-origin');assert.equal(Object.keys(state.guests).length,0,'previews create no visitor');
  assert.equal((await request(invite,{method:'POST',headers:{Origin:'null'}})).status,403);
  assert.equal((await request(invite,{method:'POST',headers:{Origin:'https://attacker.example'}})).status,403);
  const join=async()=>{const r=await request(invite,{method:'POST',headers:{Origin:publicOrigin}});assert.equal(r.status,303);const set=r.headers.get('set-cookie');assert(set.includes('Secure; SameSite=Lax'));return set.split(';')[0];};
  const a=await join(),b=await join();assert.notEqual(a,b);assert.equal(Object.keys(state.guests).length,2);
  const call=(cookie,p,method='GET')=>request(p,{method,headers:{Cookie:cookie+'; friend_local='+'a'.repeat(64),'X-Friend-Space':'qa','X-Forwarded-Host':'attacker.example',Origin:publicOrigin,'Content-Type':'application/json'},...(method==='POST'?{body:'{}'}:{})});
  await call(a,'/api/conversations','POST');const bootA=await call(a,'/api/bootstrap');assert.equal(bootA.headers.get('set-cookie'),null);
  const dataA=await bootA.json(),dataB=await (await call(b,'/api/bootstrap')).json();assert.equal(dataA.guest_client,true);assert.equal(dataA.phone_available,false);assert.equal(dataA.conversations.length,1);assert.equal(dataB.conversations.length,0);
  assert.notEqual(seen.at(-1).headers.cookie,seen.at(-2).headers.cookie);assert.equal(seen.at(-1).headers['x-friend-space'],undefined);assert.equal(seen.at(-1).headers['x-forwarded-host'],undefined);assert(!seen.at(-1).headers.cookie.includes('a'.repeat(64)));
  for(const p of ['/.env.local','/runtime/private/friend-share-state.json','/lab/','/app.js','/api/phone-link','/api/phone-access/close'])assert.equal((await call(a,p,p.startsWith('/api/')?'POST':'GET')).status,404,p);
  assert.equal((await call(a+'tampered','/api/bootstrap')).status,403);
  assert.equal((await request('/api/conversations',{method:'POST',headers:{Cookie:a}})).status,403,'mutation requires Origin');
  const compressed=await request('/assets/example.js',{headers:{Cookie:a,'Accept-Encoding':'gzip'}});
  assert.equal(compressed.headers.get('content-encoding'),'gzip');const bytes=Buffer.from(await compressed.arrayBuffer());assert(bytes.length<1000);assert.equal(gunzipSync(bytes).toString(),'/* test script */'+'hello'.repeat(1000));
  const uncompressed=await request('/assets/example.js',{headers:{Cookie:a,'Accept-Encoding':'gzip;q=0'}});assert.equal(uncompressed.headers.get('content-encoding'),null);
  const stream=await call(a,'/api/chat','POST'),reader=stream.body.getReader();const first=await reader.read();assert(new TextDecoder().decode(first.value).includes('accepted'));const tail=await reader.read();assert(new TextDecoder().decode(tail.value).includes('done'));await reader.cancel();
  assert.equal(stream.headers.get('content-encoding'),null,'SSE remains unbuffered');
  const stopped=await call(a,'/api/chat','POST');await stopped.body.cancel();await new Promise(resolve=>setTimeout(resolve,30));assert.equal(abortObserved,true,'closing client interrupts upstream stream');
  assert.equal((await call(a,'/api/chat','POST')).status,429);assert.equal((await call(b,'/api/chat','POST')).status,200);
  assert.equal((await call(b,'/api/chat','POST')).status,429,'global budget also applies');
  const c=await join();assert(c);assert.equal((await request(invite,{method:'POST',headers:{Origin:publicOrigin}})).status,429,'visitor cap');
});

test('HTTP heartbeat repeats without overlap, detects provider no-tunnel responses, and stops',async()=>{
  let calls=0,active=0,maxActive=0;const results=[];
  const heartbeat=startShareHeartbeat({getOrigin:()=> 'https://friends.example',intervalMs:8,timeoutMs:300,fetcher:async(url,options)=>{
    assert.equal(url,'https://friends.example/_share/live');assert.equal(options.headers.Cookie,undefined);
    calls++;active++;maxActive=Math.max(active,maxActive);await new Promise(resolve=>setTimeout(resolve,25));active--;
    return calls===1?Response.json({service:'xufei-friend-share',status:'ok'}):new Response('no tunnel',{status:200});
  },onResult:result=>results.push(result)});
  try{
    await Promise.all([heartbeat.probe(),heartbeat.probe()]);
    const deadline=Date.now()+1500;while(results.length<2&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,10));
    assert(results.length>=2);assert.equal(results[0].ok,true);assert.equal(results[1].ok,false);assert.equal(maxActive,1);
  }finally{heartbeat.stop();}
  const stoppedAt=calls;await new Promise(resolve=>setTimeout(resolve,40));assert.equal(calls,stoppedAt);
});

test('invitation expiry and persistence failure fail closed',async t=>{
  let now=Date.now(),online=true;const state=newShareState(now);
  const gateway=createShareGateway({state,clock:()=>now,origin:()=>online?'https://friends.example':null,persist:async()=>{throw new Error('disk unavailable');}});
  gateway.listen(0,'127.0.0.1');await once(gateway,'listening');t.after(()=>{gateway.closeAllConnections();gateway.close();});
  const base=`http://127.0.0.1:${gateway.address().port}/invite/${state.invite}`;
  const post=()=>httpFetch(base,{method:'POST',headers:{Host:'friends.example',Origin:'https://friends.example'}});
  const failed=await post();assert.equal(failed.status,503);assert.equal(failed.headers.get('set-cookie'),null);assert.equal(Object.keys(state.guests).length,0);
  now+=8*86400000;assert.equal((await post()).status,403);online=false;assert.equal((await post()).status,503);
});
