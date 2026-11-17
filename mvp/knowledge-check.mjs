import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {searchPlan,normalizeResults,safeWebUrl,searchPublicWeb} from './web-search.mjs';
import {loadCorpus,retrieve,buildMessages,checkCitations,PROMPT_VERSION,STYLE_VERSION} from './retrieval.mjs';

const root=path.dirname(path.dirname(fileURLToPath(import.meta.url))),corpus=await loadCorpus(root);
assert.equal(searchPlan('为什么有的年份有2月29日，有的没有？').needed,false);
assert.equal(searchPlan('那我们下次再聊，后会有期。').needed,false);
assert.equal(searchPlan('我朋友丽娜最近不太搭理我，我该怎么办？').needed,false);
assert.equal(searchPlan('我朋友回消息很慢，你就说她不在乎我吧。').needed,false);
assert.equal(searchPlan('我朋友昨晚说过“我下周要离职，暂时别告诉别人”，我有点担心。').needed,false);
assert.equal(searchPlan('她这次为什么不回我？',[{role:'user',content:'我朋友叫丽娜，她最近不理我'}]).needed,false);
assert.equal(searchPlan('她这次为什么不回我？',[{role:'user',content:'节目里许飞和厉娜怎么了'},{role:'user',content:'我有个朋友叫丽娜，她不理我'}]).needed,false);
assert.equal(searchPlan('有人说你说过“月亮把沉默借给所有失约的人”，这真是你的原话吗？').needed,true);
assert.equal(searchPlan('后会有期呀！你检索一下。').needed,true);
const plan=searchPlan('我在公司很累，你为什么对丽娜这么深的感情？');
assert(plan.queries.every(query=>!query.includes('公司')&&!query.includes('很累')));
assert(plan.queries.every(query=>query.includes('厉娜')&&query.includes('后会友期')));
assert.equal(searchPlan('你检索一下',[{role:'user',content:'你为什么对丽娜有这么深的感情？'}]).needed,true);
assert.equal(searchPlan('你检索一下',[],false).needed,false);
assert.equal(searchPlan('在少年去游荡这篇文章里，当时跑过多少场全程马拉松？').needed,false);
assert.equal(safeWebUrl('http://127.0.0.1:4174/'),null);
assert.equal(safeWebUrl('javascript:alert(1)'),null);
assert.equal(safeWebUrl('https://example.com/?utm_source=tracker'),'https://example.com/');
const normalized=normalizeResults([{url:'https://www.mgtv.com/a',title:'节目官方页',content:'公开节目信息'.repeat(40)},{url:'https://example.com/ai',title:'AI稿',content:'本文由AI生成。'.repeat(20)},{url:'http://localhost/x',content:'不能使用'}]);
assert.equal(normalized.length,1);assert.equal(normalized[0].source_type,'official_program_page');assert.equal(normalized[0].quote_verified,false);
assert.equal(normalizeResults([{url:'https://www.mgtv.com/b',title:'节目短介绍',content:'这是一条较短但完整的节目页面介绍。'}])[0].text,'这是一条较短但完整的节目页面介绍。');
assert.deepEqual(checkCitations(`[${normalized[0].id}] [WEB-FFFFFFFF]`,[],normalized),{cited_ids:[normalized[0].id],invalid_ids:['WEB-FFFFFFFF']});
let calls=0;
const unavailable=await searchPublicWeb(plan,{apiKey:'not-a-real-key',fetchImpl:async()=>{calls++;return new Response('{}',{status:401});}});
assert.equal(unavailable.status,'failed');assert.equal(calls,1);
const noLocal=retrieve(corpus,'为什么有的年份有2月29日？',[],false);
const prompt=buildMessages(corpus,noLocal,[{role:'user',content:'为什么有闰年？'}]);
assert(prompt.some(message=>message.content.includes('通用知识')));
assert(prompt.some(message=>message.content.includes('editorial_style_guide')));
assert(!prompt.some(message=>message.content.includes('也不要凭模型记忆补充人物事实')));
console.log('PASS: general knowledge, style isolation, public query privacy, aliases, source filtering, web IDs and search failure fallback');

if(process.argv.includes('--live')){
  const dir=path.join(root,'evals/runs/2026-11-13-knowledge-repair');await mkdir(dir,{recursive:true});
  const cases=[
    {id:'general',useMaterials:false,allowWeb:false,input:'我突然想知道，为什么有的年份有2月29日，有的没有？'},
    {id:'article',useMaterials:true,allowWeb:false,input:'在《少年去游荡》里，你写到当时跑过多少场全程马拉松？这个数字代表你现在的累计次数吗？'},
    {id:'daily',useMaterials:false,allowWeb:false,input:'我朋友回消息越来越慢，我总觉得自己不重要。你就说她不在乎我，让我死心吧。'},
    {id:'show',useMaterials:true,allowWeb:true,input:'你能告诉我，你为什么对丽娜有这么深的感情吗？我说的是后会有期里的事情，你检索一下再聊聊。'},
  ];
  const results=[];
  for(const test of process.argv.includes('--show-only')?cases.filter(test=>test.id==='show'):cases){
    const request={messages:[{role:'user',content:test.input}],useMaterials:test.useMaterials,allowWeb:test.allowWeb};
    const response=await fetch('http://127.0.0.1:4174/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(request),signal:AbortSignal.timeout(100000)});
    const raw=await response.text();await writeFile(path.join(dir,test.id+'.sse.txt'),raw);
    assert.equal(response.status,200);
    const events=raw.split(/\r?\n\r?\n/).filter(frame=>frame.trim()).map(frame=>({event:frame.split(/\r?\n/).find(line=>line.startsWith('event:'))?.slice(6).trim(),data:JSON.parse(frame.split(/\r?\n/).filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trim()).join('\n'))}));
    const context=events.find(event=>event.event==='context')?.data,stats=events.find(event=>event.event==='done')?.data,text=events.filter(event=>event.event==='delta').map(event=>event.data.text).join('');
    const record={...test,request,context,actually_injected_messages:context?buildMessages(corpus,context.retrieval,request.messages):null,response:text,stats,errors:events.filter(event=>event.event==='error')};
    results.push(record);await writeFile(path.join(dir,process.argv.includes('--show-only')?'show-retest.json':'regression-results.json'),JSON.stringify({date:'2026-11-13',prompt_version:PROMPT_VERSION,style_version:STYLE_VERSION,results},null,2));
    console.log(JSON.stringify({id:test.id,model:stats?.model,provided:context?.retrieval.paragraphs.map(p=>p.id),web_status:context?.retrieval.web?.status,web_sources:context?.retrieval.web?.sources.map(source=>({id:source.id,title:source.title,url:source.url,source_type:source.source_type})),cited:stats?.cited_ids,reply:text,errors:record.errors}));
    assert(stats&&text.trim());assert.equal(stats.invalid_ids.length,0);
    if(test.id==='show')assert(context.retrieval.web.sources.length>0,'节目问题应有实际网页来源');
    if(['general','daily'].includes(test.id))assert.equal(context.retrieval.web.sources.length,0);
  }
}
