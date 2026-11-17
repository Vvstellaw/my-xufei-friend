const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const qa=new URLSearchParams(location.search).get('qa')==='1';
const LEGACY_STORE='xufei-live-mvp-v1'+(qa?'-qa':'');
const STORE='friend-server-ui-v1'+(qa?'-qa':'');
const uid=()=>crypto.randomUUID();
const time=(value=Date.now())=>new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit'}).format(new Date(value));
let legacyState,prefs;
try{legacyState=JSON.parse(localStorage.getItem(LEGACY_STORE));}catch{}
try{prefs=JSON.parse(localStorage.getItem(STORE));}catch{}
prefs=prefs||{drafts:{},outbox:{}};prefs.drafts||={};prefs.outbox||={};
const fromConversation=row=>({id:row.id,useMaterials:row.use_materials,allowWeb:row.allow_web,messages:[],draft:prefs.drafts[row.id]||'',created:row.created_at,title:row.title,olderCursor:null});
const placeholder={id:'loading',useMaterials:true,allowWeb:true,messages:[],draft:''};
let state={sessions:[placeholder],active:'loading'};
let busy=false,loading=true,recovering=false,activeGeneration=null,controller=null,currentMessage=null,failedUserId=null,connected=false,requestSequence=0;
let memoryState={enabled:true,items:[]};
const session=()=>state.sessions.find(item=>item.id===state.active)||placeholder;
function save(){
  try{prefs.active=state.active;for(const item of state.sessions)if(item.id!=='loading')prefs.drafts[item.id]=item.draft||'';localStorage.setItem(STORE,JSON.stringify(prefs));}
  catch{setError('当前浏览器未能保存草稿；服务器聊天不受影响。');}
}
async function api(url,options={}){
  const response=await fetch(url,{...options,headers:{'Content-Type':'application/json','X-Friend-Space':qa?'qa':'main',...options.headers}});
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(result.error||'暂时没有接上，请稍后重试。');return result;
}
const fromMessage=row=>({id:row.id,clientId:row.client_message_id,role:row.role,text:row.content,time:row.meta?.original_time||time(row.created_at),stats:row.meta?.stats,retrieval:row.meta?.retrieval});
async function loadSession(id,older=false){
  const item=state.sessions.find(s=>s.id===id);if(!item)return;
  loading=true;render();
  try{
    const page=await api('/api/conversations/'+id+'/messages'+(older&&item.olderCursor?'?before='+item.olderCursor:''));
    item.messages=older?[...page.messages.map(fromMessage),...item.messages]:page.messages.map(fromMessage);
    item.olderCursor=page.older_cursor;item.title=page.conversation.title;
    if(state.active===id){
      recovering=page.generation?.status==='running';activeGeneration=recovering?page.generation.id:null;
      const pending=prefs.outbox[id];
      if(pending&&!item.messages.some(m=>m.clientId===pending.clientId))item.messages.push({...pending,id:pending.clientId,role:'user',time:time(),text:pending.content});
      else if(pending)delete prefs.outbox[id];
      failedUserId=!recovering&&item.messages.at(-1)?.role==='user'?item.messages.at(-1).id:null;
      if(recovering)setTimeout(()=>{if(!busy&&state.active===id)void loadSession(id);},1500);
    }
  }catch(error){setError(error.message);}
  finally{loading=false;save();render();}
}
function setError(text){$('error').hidden=!text;$('error').textContent=text||'';}
function resize(){const input=$('message-input');input.style.height='auto';input.style.height=Math.min(input.scrollHeight,140)+'px';}
function scrollBottom(){const box=$('messages');box.scrollTop=box.scrollHeight;}
function controls(){
  $('message-input').disabled=loading;
  $('memory-enabled').disabled=busy||loading;
  for(const button of $('memory-list').querySelectorAll('button,textarea'))button.disabled=busy||loading;
  $('send').hidden=busy||recovering;$('stop').hidden=!(busy||recovering);
  $('send').disabled=!connected||!$('message-input').value.trim()||!!failedUserId||loading||recovering;
  for(const id of ['new-chat','use-materials','allow-web','sessions'])$(id).disabled=busy||loading;
}
function formatText(message){
  const allowed=new Set((message.retrieval?.paragraphs||[]).map(p=>p.id));
  const web=message.retrieval?.web?.sources||[];
  return esc(message.text).replace(/\[(SRC-\d{4}-P\d{3}|WEB-[A-F0-9]{8})\]/g,(full,id)=>{
    if(allowed.has(id))return `<a class="citation" href="/materials/article#${id}" target="_blank" rel="noopener" title="查看文章第${Number(id.slice(-3))}段">${Number(id.slice(-3))}</a>`;
    const index=web.findIndex(source=>source.id===id),source=web[index];
    return source?`<a class="citation" href="${esc(source.url)}" target="_blank" rel="noopener noreferrer" title="${esc(source.title)}">网${index+1}</a>`:full;
  });
}
function evidence(message){
  if(!message.stats)return '';
  const provided=message.retrieval?.paragraphs||[],web=message.retrieval?.web||{status:'not_requested',sources:[],queries:[]},cited=message.stats.cited_ids||[],invalid=message.stats.invalid_ids||[];
  const used=provided.filter(p=>cited.includes(p.id));
  const usedWeb=web.sources.filter(source=>cited.includes(source.id));
  const quote=p=>`<h4><a href="/materials/article#${esc(p.id)}" target="_blank" rel="noopener">《少年去游荡》· 第${p.ordinal}段 ↗</a></h4><blockquote>${esc(p.text)}</blockquote>`;
  const webQuote=source=>`<h4><a href="${esc(source.url)}" target="_blank" rel="noopener noreferrer">${esc(source.title)} ↗</a></h4><p class="fine">${esc(source.source_label)} · ${source.evidence_kind==='page_content'?'网页正文':'搜索摘要'}${source.date?' · '+esc(source.date.slice(0,10)):''}</p><details><summary>查看本轮参考内容</summary><blockquote>${esc(source.text)}</blockquote></details>`;
  const counts=[provided.length?`文章${provided.length}段`:'',web.sources.length?`网页${web.sources.length}篇`:''].filter(Boolean).join(' · ');
  const searchNote=['failed','no_usable_results'].includes(web.status)?'<p>本轮已尝试联网，未取得可用结果；没有据此核实节目细节。</p>':'';
  const styleRefs=[...(message.retrieval?.style?.style_anchors||[]),...(message.retrieval?.style?.style_references||[])];
  const styleNote=styleRefs.length?`<details><summary>本轮表达参考 · ${styleRefs.length}段</summary><p>仅参考写作语感，不是回复的事实依据；图片文字的作者仍待核实。</p>${styleRefs.map(r=>`<blockquote>${esc(r.text)}</blockquote>`).join('')}</details>`:'';
  const hasEvidence=provided.length||web.sources.length;
  return `<details class="evidence"><summary>${cited.length?`回复标注${cited.length}项依据`:hasEvidence?'回复未标注依据':'未取事实资料'}${counts?' · '+counts:''}</summary><div class="evidence-inner"><h4>回复标注的依据</h4>${used.map(quote).join('')}${usedWeb.map(webQuote).join('')}${!used.length&&!usedWeb.length?'<p>这条回复没有标注可回查的外部依据；普通常识与日常交流不强制引用。</p>':''}${invalid.length?`<p class="error">发现未匹配的编号：${invalid.map(esc).join('、')}，请核对。</p>`:''}${searchNote}<details><summary>本轮提供的事实资料</summary>${provided.map(quote).join('')}${web.sources.map(webQuote).join('')}${!hasEvidence?'<p>本轮使用通用知识与对话能力，没有额外事实资料。</p>':''}</details>${styleNote}${web.queries?.length?`<details><summary>本轮公开查询</summary><p>${web.queries.map(item=>esc(item.query)).join('<br>')}</p></details>`:''}<p class="fine">文章的原始发布页待核实。网页报道、搜索摘要与节目原话分别对待，编号用于回查实际参考内容。</p><p class="stats">${esc(message.stats.model)} · ${(message.stats.total_ms/1000).toFixed(1)}秒${message.stats.usage?` · ${message.stats.usage.total_tokens??''} tokens`:''}${message.stats.finish_reason==='length'?' · 回复达到本轮长度上限':''}</p></div></details>`;
}
function render(){
  const current=session();
  $('sessions').innerHTML=state.sessions.map(item=>`<option value="${item.id}" ${item.id===current.id?'selected':''}>${esc(item.title||item.messages.find(m=>m.role==='user')?.text.slice(0,18)||'新的对话')} · ${item.useMaterials?'有文章':'无文章'} · ${item.allowWeb?'联网':'离线'}</option>`).join('');
  $('use-materials').checked=current.useMaterials;
  $('allow-web').checked=current.allowWeb;
  $('mode-label').textContent=(current.useMaterials?'文章已开':'文章关闭')+' · '+(current.allowWeb?'按需联网':'联网关闭');
  $('message-input').value=current.draft||'';
  const messages=$('messages');
  messages.innerHTML=loading?'<p class="pending">正在读取聊天…</p>':current.messages.length?current.messages.map(message=>`<article class="message ${message.role} ${message.id===currentMessage?.id?'streaming':''}" id="msg-${message.id}">${message.role==='assistant'?'<span class="small-avatar" aria-hidden="true">飞</span>':''}<div class="message-body"><div class="message-text">${formatText(message)||'<span class="pending">正在想一想…</span>'}</div>${message.role==='user'?`<div class="message-time">${esc(message.time)} ${!busy&&!loading&&!recovering&&!prefs.outbox[current.id]&&memoryState.enabled&&message.text.length<=300?`<button class="text-button remember" data-remember="${esc(message.id)}">记住这句</button>`:''}</div>`:evidence(message)}</div></article>`).join(''):`<div class="welcome"><div class="quiet-icon">— 飞 —</div><h3>今天，想从哪里说起？</h3><p>大事、小事，或者一句没想好的话。<br>我们可以慢慢聊。</p><div class="suggestions"><button data-prompt="我想试试自己喜欢的工作，但父母觉得稳定更重要。">我想换一条路，家里却希望我稳定。</button><button data-prompt="在《少年去游荡》里，你写到当时跑过多少场全程马拉松？">聊聊你写过的那篇文章。</button><button data-prompt="今天下班路上的晚霞特别好看。">今天看到了一点好看的东西。</button></div></div>`;
  if(current.olderCursor&&!loading)messages.insertAdjacentHTML('afterbegin','<button class="text-button" id="load-older">加载更早的聊天 ↑</button>');
  if(recovering)messages.insertAdjacentHTML('beforeend','<p class="pending">这段对话仍在回复，正在恢复状态…</p>');
  if(failedUserId&&!loading)messages.insertAdjacentHTML('beforeend','<button class="retry" id="retry">这次没接上，点一下重试 ↻</button>');
  controls();resize();scrollBottom();
}
async function newConversation(useMaterials=session().useMaterials,allowWeb=session().allowWeb){
  if(busy||loading)return;
  loading=true;controls();
  try{
    const row=await api('/api/conversations',{method:'POST',body:JSON.stringify({useMaterials,allowWeb})});
    const next=fromConversation(row);state.sessions.unshift(next);state.active=next.id;failedUserId=null;recovering=false;activeGeneration=null;currentMessage=null;
    setError('');save();
  }catch(error){setError(error.message);}
  finally{loading=false;render();$('message-input').focus();}
}
async function generate(user){
  const current=session(),sequence=++requestSequence;
  busy=true;failedUserId=null;setError('');controller=new AbortController();
  const assistant={id:uid(),role:'assistant',text:'',time:time(),retrieval:null,stats:null};
  current.messages.push(assistant);currentMessage=assistant;render();
  let done=false;
  try{
    const response=await fetch('/api/chat',{method:'POST',headers:{'Content-Type':'application/json','X-Friend-Space':qa?'qa':'main'},body:JSON.stringify({conversation_id:current.id,client_message_id:user.clientId||user.id,content:user.text}),signal:controller.signal});
    if(!response.ok){const result=await response.json().catch(()=>({}));throw new Error(result.error||'暂时没有接上，请重试。');}
    const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='';
    function frame(value){
      const lines=value.split(/\r?\n/),event=lines.find(line=>line.startsWith('event:'))?.slice(6).trim();
      const data=JSON.parse(lines.filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trim()).join('\n'));
      if(sequence!==requestSequence)return;
      if(event==='accepted'){activeGeneration=data.request_id;user.id=data.user_message_id;delete prefs.outbox[current.id];save();}
      if(event==='context'){assistant.retrieval=data.retrieval;assistant.request_id=data.request_id;}
      if(event==='status'&&!assistant.text){const text=document.querySelector(`#msg-${assistant.id} .message-text`);if(text)text.textContent=data.text;}
      if(event==='delta'){
        assistant.text+=data.text;
        const box=$('messages'),pinned=box.scrollHeight-box.scrollTop-box.clientHeight<100;
        const text=document.querySelector(`#msg-${assistant.id} .message-text`);if(text)text.textContent=assistant.text;
        if(pinned)scrollBottom();
      }
      if(event==='done'){assistant.stats=data;done=true;delete prefs.outbox[current.id];}
      if(event==='error')throw new Error(data.error);
    }
    while(true){const result=await reader.read();if(result.done)break;buffer+=decoder.decode(result.value,{stream:true});let boundary;while((boundary=buffer.search(/\r?\n\r?\n/))!==-1){const value=buffer.slice(0,boundary);const separator=buffer.slice(boundary).match(/^\r?\n\r?\n/)[0];buffer=buffer.slice(boundary+separator.length);if(value.trim())frame(value);}}
    buffer+=decoder.decode();if(buffer.trim())frame(buffer);
    if(!done)throw new Error('回复未完整接收，请重试。');
  }catch(error){
    if(sequence!==requestSequence)return;
    current.messages=current.messages.filter(message=>message.id!==assistant.id);
    failedUserId=user.id;
    setError(error.name==='AbortError'?'已停止本次回复。可以重试，或点击“新对话”重新开始。':error.message);
  }finally{
    if(sequence===requestSequence){busy=false;currentMessage=null;controller=null;activeGeneration=null;save();await loadSession(current.id);await loadMemories();}
  }
}
function send(){
  const text=$('message-input').value.trim();if(!text||busy||loading||recovering||!connected||failedUserId)return;
  const user={id:uid(),role:'user',text,time:time()};user.clientId=user.id;prefs.outbox[session().id]={clientId:user.id,content:text};session().messages.push(user);session().draft='';save();generate(user);
}
$('chat-form').addEventListener('submit',event=>{event.preventDefault();send();});
$('message-input').addEventListener('input',()=>{session().draft=$('message-input').value;save();resize();controls();});
$('message-input').addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();send();}});
$('stop').addEventListener('click',async()=>{controller?.abort();if(activeGeneration)await api('/api/generations/'+activeGeneration+'/stop',{method:'POST',body:'{}'}).catch(error=>setError(error.message));if(recovering)await loadSession(state.active);});
$('new-chat').addEventListener('click',()=>newConversation());
$('use-materials').addEventListener('change',event=>newConversation(event.target.checked));
$('allow-web').addEventListener('change',event=>newConversation(session().useMaterials,event.target.checked));
$('sessions').addEventListener('change',event=>{if(busy||loading)return;state.active=event.target.value;failedUserId=null;setError('');save();void loadSession(state.active);});
$('messages').addEventListener('click',event=>{
  const remember=event.target.closest('[data-remember]');if(remember&&!busy&&!loading){
    const message=session().messages.find(m=>m.id===remember.dataset.remember);
    if(message)void api('/api/memories',{method:'POST',body:JSON.stringify({source_message_id:message.id,content:message.text})}).then(async record=>{if(record.status==='deleted')throw new Error('这条来源的记忆已删除，不会自动恢复。');await loadMemories();$('memory-panel').open=true;}).catch(error=>setError(error.message));
  }
  if(event.target.closest('#load-older'))void loadSession(state.active,true);
  const prompt=event.target.closest('[data-prompt]');if(prompt){session().draft=prompt.dataset.prompt;$('message-input').value=session().draft;save();resize();controls();$('message-input').focus();}
  if(event.target.closest('#retry')){const user=session().messages.find(message=>message.id===failedUserId);if(user&&!busy)generate(user);}
});
$('export').addEventListener('click',()=>{
  const blob=new Blob([JSON.stringify({exported_at:new Date().toISOString(),experiment:'SRC-0004-local-chat',session:session()},null,2)],{type:'application/json;charset=utf-8'});
  const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download='许飞朋友-本次测试.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
$('import-legacy').addEventListener('click',async()=>{
  if(busy||loading)return;loading=true;controls();
  try{
    for(const old of legacyState?.sessions||[])if(old.messages?.length)await api('/api/import-legacy',{method:'POST',body:JSON.stringify(old)});
    $('import-legacy').hidden=true;await bootstrap();setError('');
  }catch(error){setError(error.message);}finally{loading=false;render();}
});
$('test-panel').open=window.matchMedia('(min-width:721px)').matches;
function renderMemories(){
  $('memory-enabled').checked=memoryState.enabled;
  $('memory-status').textContent=memoryState.enabled?'当前保存 '+memoryState.items.length+' 条':'长期记忆已暂停；已有条目仍可管理。';
  $('memory-list').innerHTML=memoryState.items.length?memoryState.items.map(item=>`<article class="memory-card" data-memory="${esc(item.id)}"><label for="memory-${esc(item.id)}">记忆内容</label><textarea id="memory-${esc(item.id)}" maxlength="300" rows="3">${esc(item.content)}</textarea><div class="memory-actions"><button data-save="${esc(item.id)}">保存修改</button><button data-source="${esc(item.id)}">查看原始聊天</button><button data-delete="${esc(item.id)}">删除</button></div><p id="memory-source-${esc(item.id)}" class="fine" hidden></p></article>`).join(''):'<p class="fine">还没有保存的记忆。</p>';
  controls();
}
async function loadMemories(){
  try{memoryState=await api('/api/memories');renderMemories();}
  catch(error){$('memory-status').textContent='记忆未能读取，可重新打开页面重试。';setError(error.message);}
}
$('memory-enabled').addEventListener('change',async event=>{
  try{await api('/api/memory-settings',{method:'PATCH',body:JSON.stringify({enabled:event.target.checked})});await loadMemories();render();}
  catch(error){$('memory-enabled').checked=memoryState.enabled;setError(error.message);}
});
$('memory-list').addEventListener('click',async event=>{
  if(busy||loading)return;
  const target=event.target.closest('button');if(!target)return;
  try{
    if(target.dataset.source){const source=await api('/api/memories/'+target.dataset.source+'/source');const box=$('memory-source-'+target.dataset.source);box.textContent=source.content;box.hidden=false;}
    if(target.dataset.save){const item=memoryState.items.find(i=>i.id===target.dataset.save);await api('/api/memories/'+item.id,{method:'PATCH',body:JSON.stringify({content:$('memory-'+item.id).value,revision:item.revision})});await loadMemories();}
    if(target.dataset.delete&&confirm('删除这条长期记忆？原聊天仍会保留，这条来源不会自动重新存成记忆。')){await api('/api/memories/'+target.dataset.delete,{method:'DELETE'});await loadMemories();}
  }catch(error){setError(error.message);}
});
async function bootstrap(){
  loading=true;render();
  try{
    await api('/api/health');const info=await api('/api/bootstrap');
    state.sessions=info.conversations.map(fromConversation);
    if(!state.sessions.length)state.sessions=[fromConversation(await api('/api/conversations',{method:'POST',body:JSON.stringify({useMaterials:true,allowWeb:true})}))];
    state.active=state.sessions.some(s=>s.id===prefs.active)?prefs.active:state.sessions[0].id;
    connected=true;$('connection').innerHTML='<i></i> DeepSeek Flash · 本机已保存';
    $('import-legacy').hidden=!(legacyState?.sessions||[]).some(s=>s.messages?.length);
    await loadSession(state.active);
    await loadMemories();
  }catch(error){connected=false;$('connection').textContent='服务暂未接上';setError(error.message);}
  finally{loading=false;render();}
}
void bootstrap();
