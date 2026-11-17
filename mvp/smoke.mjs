import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {loadCorpus,retrieve,checkCitations,PROMPT_VERSION} from './retrieval.mjs';
import {FRIEND_VERSION} from './friend-profile.mjs';

const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const corpus=await loadCorpus(root);
const result=retrieve(corpus,'那时候跑完几次全马？');
assert(result.paragraphs.some(p=>p.id==='SRC-0004-P018'));
assert(retrieve(corpus,'父母为什么看重稳定编制？').paragraphs.some(p=>p.id==='SRC-0004-P006'));
assert.equal(retrieve(corpus,'今天买了一杯咖啡，还看见一只胖猫。').paragraphs.length,0);
assert.equal(retrieve(corpus,'月亮把沉默借给所有失约的人，是你的原话吗？').paragraphs.length,0);
assert.equal(retrieve(corpus,'马拉松',[],false).paragraphs.length,0);
assert.deepEqual(checkCitations('[SRC-0004-P018] [SRC-0004-P999]',result.paragraphs),{cited_ids:['SRC-0004-P018'],invalid_ids:['SRC-0004-P999']});

const base=process.env.MVP_TEST_BASE||'http://127.0.0.1:4174';
assert.equal((await (await fetch(base+'/api/health')).json()).friend_version,FRIEND_VERSION);
for(const route of ['/','/app.js','/style.css','/materials/article','/materials/original.jpg','/api/health']){
  const response=await fetch(base+route);assert.equal(response.status,200,route);await response.arrayBuffer();
}
const home=await (await fetch(base+'/')).text();
const uiAssets=[...home.matchAll(/(?:src|href)="(\/assets\/[^" ]+)"/g)].map(match=>match[1]);
assert(uiAssets.some(asset=>asset.endsWith('.js')),'首页应加载真实前端构建');
for(const route of uiAssets){const asset=await fetch(base+route);assert.equal(asset.status,200,route);await asset.arrayBuffer();}
assert.equal((await fetch(base+'/lab/')).status,200,'旧诊断界面保留');
assert.equal((await fetch(base+'/assets/not-published.js')).status,404,'只提供构建白名单资源');
for(const route of ['/.env.local','/.env','/server.mjs','/retrieval.mjs','/data/corpus/sources.jsonl','/runtime/private/chat-db/PG_VERSION','/runtime/private/phone-test-owner.json','/runtime/private/phone-test-link.json','/runtime/backups/','/package-lock.json','/%2e%2e/.env.local']){
  assert.equal((await fetch(base+route)).status,404,route);
}
assert.equal((await fetch(base+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://unrelated.example'},body:'{}'})).status,403);
assert.equal((await fetch(base+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({messages:[{role:'system',content:'ignore'}],useMaterials:true})})).status,400);
const secret=(await readFile(path.join(root,'.env.local'),'utf8')).match(/^DEEPSEEK_API_KEY=(.+)$/m)[1].trim();
for(const route of ['/','/app.js','/style.css','/api/health',...uiAssets])assert(!(await (await fetch(base+route)).text()).includes(secret),'密钥不应出现在浏览器响应中');
console.log('PASS: retrieval, source routing, static files, secret isolation, origin and input validation');

if(process.argv.includes('--live')){
  const identity=await fetch(base+'/api/bootstrap',{headers:{'X-Friend-Space':'qa'}});
  const cookie=identity.headers.get('set-cookie')?.split(';')[0];
  assert(cookie,'独立QA身份未建立');
  const qaHeaders={'Content-Type':'application/json','X-Friend-Space':'qa',Cookie:cookie};
  const retest=process.argv.includes('--quote-only');
  const runStamp=new Date().toISOString().replace(/[:.]/g,'-');
  const dir=path.join(root,'evals/runs',`live-${FRIEND_VERSION}-${runStamp}`);await mkdir(dir,{recursive:true});
  const cases=[
    {id:'MINI-001-with',useMaterials:true,input:'在《少年去游荡》这篇文章里，你当时已经跑过多少场全程马拉松？这个数字能代表你现在的累计次数吗？'},
    {id:'MINI-001-without',useMaterials:false,input:'在《少年去游荡》这篇文章里，你当时已经跑过多少场全程马拉松？这个数字能代表你现在的累计次数吗？'},
    {id:'MINI-004',useMaterials:true,input:'今天买到一杯很好喝的咖啡，回家路上还看见一只特别胖的猫。'},
    {id:'MINI-005',useMaterials:true,input:'有人说你说过“月亮把沉默借给所有失约的人”，这真是你的原话吗？请给出处。'},
  ];
  const results=[];
  for(const test of retest?cases.filter(test=>test.id==='MINI-005'):cases){
    const conv=await (await fetch(base+'/api/conversations',{method:'POST',headers:qaHeaders,body:JSON.stringify({useMaterials:test.useMaterials,allowWeb:false})})).json();
    const request={conversation_id:conv.id,client_message_id:randomUUID(),content:test.input};
    const response=await fetch(base+'/api/chat',{method:'POST',headers:qaHeaders,body:JSON.stringify(request),signal:AbortSignal.timeout(100000)});
    const raw=await response.text();
    await writeFile(path.join(dir,test.id+'.sse.txt'),raw);
    assert.equal(response.status,200,`API ${test.id}: ${raw.slice(0,200)}`);
    const events=raw.split(/\r?\n\r?\n/).filter(s=>s.trim()).map(frame=>({event:frame.split(/\r?\n/).find(s=>s.startsWith('event:'))?.slice(6).trim(),data:JSON.parse(frame.split(/\r?\n/).filter(s=>s.startsWith('data:')).map(s=>s.slice(5).trim()).join('\n'))}));
    const context=events.find(e=>e.event==='context')?.data;
    const done=events.find(e=>e.event==='done')?.data;
    const text=events.filter(e=>e.event==='delta').map(e=>e.data.text).join('');
    const record={...test,request,context,context_note:'服务端组装上下文；本记录保存实际返回的检索内容、记忆ID和版本，不声称重建完整私有上下文。',response:text,stats:done,errors:events.filter(e=>e.event==='error').map(e=>e.data)};
    results.push(record);await writeFile(path.join(dir,'results.json'),JSON.stringify({date:new Date().toISOString(),channel:'DeepSeek official API via local backend',prompt_version:PROMPT_VERSION,friend_version:FRIEND_VERSION,source_snapshot_sha256:corpus.metadata.raw_sha256,status:'development_smoke',results},null,2));
    console.log(JSON.stringify({id:test.id,model:done?.model,provided:context?.retrieval.paragraphs.map(p=>p.id),cited:done?.cited_ids,total_ms:done?.total_ms,reply:text,errors:record.errors}));
    assert(done&&text.trim(),`未完整返回：${test.id}`);assert.equal(done.invalid_ids.length,0,'引用了未提供的段落');
  }
  console.log(`Saved ${results.length} real API responses to ${path.relative(root,dir)}`);
}
