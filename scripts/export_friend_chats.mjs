import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHmac,createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const privateDir=path.join(root,'runtime/private'),base='http://127.0.0.1:4174';
const state=JSON.parse(await readFile(path.join(privateDir,'friend-share-state.json'),'utf8'));
const knownInputs=new Set(['记住：我喜欢散步时看晚霞。今天下班有点累，陪我说两句吧。']);
const sources=Object.entries(state.guests).map(([id,guest],index)=>({
  label:`访客空间 ${String(index+1).padStart(2,'0')}`,
  anonymous_id:createHash('sha256').update('export:'+id).digest('hex').slice(0,12),
  scope:'shared_guest',created_at:new Date(guest.expires-7*86400000).toISOString(),
  cookie:'friend_local='+createHmac('sha256',state.secret).update('backend:'+id).digest('hex'),
}));
try{
  const legacy=JSON.parse(await readFile(path.join(privateDir,'phone-test-owner.json'),'utf8'));
  if(/^friend_local=[a-f0-9]{64}$/.test(legacy.cookie||''))sources.push({label:'早期手机共用测试空间',anonymous_id:'legacy-phone-test',scope:'legacy_phone_test',created_at:null,cookie:legacy.cookie});
}catch(error){if(error.code!=='ENOENT')throw error;}
const json=async(url,cookie)=>{
  const response=await fetch(base+url,{headers:{Cookie:cookie},signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw new Error(`读取本地记录失败（HTTP ${response.status}）`);
  return response.json();
};
const spaces=[];
for(const source of sources){
  const boot=await json('/api/bootstrap',source.cookie),conversations=[];
  for(const conversation of boot.conversations){
    let cursor=null,latest=null;const rows=[],seen=new Set();
    do{
      const page=await json('/api/conversations/'+conversation.id+'/messages'+(cursor?'?before='+cursor:''),source.cookie);
      if(!latest)latest=page.generation;rows.unshift(...page.messages);cursor=page.older_cursor;
      if(cursor){if(seen.has(cursor))throw new Error('分页位置重复，已停止导出');seen.add(cursor);}
    }while(cursor);
    if(!rows.length)continue;
    const messages=rows.map(row=>({id:row.id,role:row.role,content:row.content,created_at:row.created_at,
      ...(row.role==='assistant'?{generation:{model:row.meta?.stats?.model||null,total_ms:row.meta?.stats?.total_ms??null,saved:row.meta?.stats?.saved??null}}:{})}));
    conversations.push({id:conversation.id,title:conversation.title,created_at:conversation.created_at,updated_at:conversation.updated_at,
      matches_known_development_input:messages.some(message=>message.role==='user'&&knownInputs.has(message.content)),
      latest_generation:latest,messages});
  }
  spaces.push({label:source.label,anonymous_id:source.anonymous_id,scope:source.scope,created_at:source.created_at,empty_conversations:boot.conversations.length-conversations.length,conversations});
}
const count=items=>({spaces_with_chat:items.filter(s=>s.conversations.length).length,
  conversations:items.reduce((n,s)=>n+s.conversations.length,0),
  user_messages:items.reduce((n,s)=>n+s.conversations.reduce((m,c)=>m+c.messages.filter(x=>x.role==='user').length,0),0),
  assistant_messages:items.reduce((n,s)=>n+s.conversations.reduce((m,c)=>m+c.messages.filter(x=>x.role==='assistant').length,0),0),
  matching_development_conversations:items.reduce((n,s)=>n+s.conversations.filter(c=>c.matches_known_development_input).length,0)});
const exportedAt=new Date().toISOString(),shared=spaces.filter(s=>s.scope==='shared_guest'),legacy=spaces.filter(s=>s.scope==='legacy_phone_test');
const report={exported_at:exportedAt,source:'local saved chat API; all older pages included',
  identity_note:'访客空间按浏览器身份区分，不等于人数；无法直接确认姓名。共享入口包含本人试用、朋友试用及开发检查。匹配开发输入仅为人工审阅线索，不自动删除。早期手机共用测试空间单独列出。',
  summary:{admitted_browser_spaces:shared.length,shared:count(shared),legacy:count(legacy)},spaces};
const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const format=value=>value?new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',dateStyle:'medium',timeStyle:'medium'}).format(new Date(value)):'未记录';
const render=items=>items.filter(space=>space.conversations.length).map(space=>`<section><h3>${escape(space.label)} <small>${escape(space.anonymous_id)}</small></h3>${space.conversations.map(conversation=>`<details ${conversation.matches_known_development_input?'':'open'}><summary>${escape(conversation.title)} · ${conversation.messages.length}条消息 ${conversation.matches_known_development_input?'<strong class="tag">匹配已知开发测试输入</strong>':''}</summary><p class="meta">${escape(format(conversation.created_at))} · 最近生成状态：${escape(conversation.latest_generation?.status||'未知')}</p>${conversation.messages.map(message=>`<article class="${message.role==='user'?'user':'assistant'}"><header>${message.role==='user'?'用户':'AI朋友'} <time>${escape(format(message.created_at))}</time></header><div class="text">${escape(message.content)}</div></article>`).join('')}</details>`).join('')}</section>`).join('')||'<p>没有非空对话。</p>';
const sharedCount=report.summary.shared;
const html=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'"><title>内测对话记录</title><style>body{margin:0;background:#f7f5ef;color:#293d33;font:15px/1.9 system-ui}main{max-width:920px;margin:35px auto;padding:24px}h1,h2,h3{font-weight:500}h2{border-top:1px solid #dce2d5;padding-top:24px}small,.meta,time{color:#74816f;font-size:12px}.note{background:#e9eee2;padding:16px;border-radius:10px}details{background:#fffefa;border:1px solid #e0e5d9;border-radius:10px;padding:16px;margin:18px 0}summary{cursor:pointer;font-weight:600;overflow-wrap:anywhere}article{border-top:1px solid #edf0e7;margin-top:20px;padding-top:14px}header{font-size:13px;font-weight:600}time{font-weight:400;margin-left:12px}.text{white-space:pre-wrap;overflow-wrap:anywhere;margin-top:8px}.user .text{background:#edf2e6;border-radius:8px;padding:12px}.tag{font-size:11px;color:#946739;margin-left:8px}a{color:#365b49}</style></head><body><main><h1>内测对话记录</h1><p class="meta">导出：${escape(format(exportedAt))}（北京时间）</p><div class="note">${escape(report.identity_note)}</div><p>分享入口：${sharedCount.spaces_with_chat}个有对话的访客空间，${sharedCount.conversations}段非空对话，用户${sharedCount.user_messages}条、AI回复${sharedCount.assistant_messages}条。其中${sharedCount.matching_development_conversations}段匹配已知开发连通测试输入。</p><p>只展示已经保存的消息；未发送、未保存的内容和失败回复的未落盘部分无法恢复。记录仅导出到本地私有目录，未放入人物资料库。</p><h2>分享入口访客记录</h2>${render(shared)}<h2>早期手机共用测试空间（单独列出）</h2><p class="meta">这部分可能含本人和早期开发测试，不直接当作朋友反馈。</p>${render(legacy)}<p class="meta">本页为本地静态浏览版，消息均作为文本显示；原始结构见同目录JSON。</p></main></body></html>`;
const directory=path.join(privateDir,'exports','friend-chats-'+exportedAt.replace(/[:.]/g,'-'));await mkdir(directory,{recursive:true});
await writeFile(path.join(directory,'对话记录.json'),JSON.stringify(report,null,2));await writeFile(path.join(directory,'对话浏览.html'),html);
console.log(JSON.stringify({directory,summary:report.summary,browser_view:path.join(directory,'对话浏览.html'),json:path.join(directory,'对话记录.json')}));
