/* Standalone interaction study. All content is fictional product example data. */
const STORAGE_KEY = 'xufei-friend-prototype-v1';
const icons = {
  chat:'<path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l-3 2V11.5a8.5 8.5 0 0 1 8.5-8.5h3a8.5 8.5 0 0 1 8.5 8.5Z"/><path d="M7 10h8M7 14h5"/>',
  leaf:'<path d="M20 3c1 10-3 17-10 17-4 0-7-3-7-7C3 6 10 3 20 3Z"/><path d="M5 19 16 8M9 15V9M12 12h5"/>',
  settings:'<path d="m9 3-1 3-3 1-2 3 2 3v4l3 1 2 3h4l2-3 3-1v-4l2-3-2-3-3-1-1-3Z"/><circle cx="12" cy="12" r="3"/>',
  mic:'<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8"/>',
  keyboard:'<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M7 16h10"/>',
  send:'<path d="m12 19 0-14M6 11l6-6 6 6"/>',
  more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  edit:'<path d="m16 3 5 5-12 12-6 1 1-6Z"/><path d="m13 6 5 5"/>',
  trash:'<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/>',
  link:'<path d="m10 14 4-4M8 16l-2 2a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0M16 8l2-2a4 4 0 0 1 6 6l-5 5a4 4 0 0 1-6 0" transform="translate(1 0) scale(.9)"/>',
  refresh:'<path d="M20 8a9 9 0 1 0 1 7M20 3v6h-6"/>',
  history:'<path d="M3 11a9 9 0 1 1 2 7M3 4v7h7M12 7v5l3 2"/>',
  person:'<circle cx="12" cy="8" r="4"/><path d="M4 22v-2a8 8 0 0 1 16 0v2"/>',
  download:'<path d="M12 3v12M7 10l5 5 5-5M4 16v5h16v-5"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>',
  book:'<path d="M12 5C7 2 3 3 2 4v16c3-2 7-2 10 0 3-2 7-2 10 0V4c-3-1-7-1-10 1ZM12 5v15"/>'
};
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[name] || icons.leaf}</svg>`;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const initialData = () => ({
  messages:[
    {id:'m0',role:'user',text:'最近想把睡前刷手机的时间，留给听歌。',date:'昨天',time:'21:08'},
    {id:'a0',role:'assistant',text:'那就从一首歌开始。\n我觉得，留一点时间给自己喜欢的东西，一天就不算全被忙碌拿走了。',date:'昨天',time:'21:08'},
    {id:'m1',role:'user',text:'我最近下班会绕路散散步。沿着河边走一段，整个人会轻松不少。',date:'今天',time:'18:42'},
    {id:'a1',role:'assistant',text:'我喜欢你说的“绕路”。\n好像终于有一小段时间，可以不着急到达哪里。',date:'今天',time:'18:42'},
    {id:'m2',role:'user',text:'今天没什么大事，就是想来聊聊。',date:'今天',time:'20:16'},
    {id:'a2',role:'assistant',text:'那就聊聊。\n没有大事，也可以有值得说的小事。今天那段河边的路，你还去了吗？',date:'今天',time:'20:16'}
  ],
  memories:[
    {id:'mem1',category:'日常偏好',text:'下班后喜欢沿河边散步，这段时间能让自己放松。',sourceId:'m1',sourceDate:'今天 18:42'},
    {id:'mem2',category:'最近在意',text:'想把睡前刷手机的时间，留给听歌。',sourceId:'m0',sourceDate:'昨天 21:08'}
  ],memoryEnabled:true,draft:'',deletedMemoryIds:[]
});
let storageAvailable = true;
function loadData(){
  try {
    const saved=JSON.parse(localStorage.getItem(STORAGE_KEY));
    if(saved && Array.isArray(saved.messages) && Array.isArray(saved.memories))
      return {...initialData(),...saved,messages:saved.messages.filter(m=>m&&typeof m.id==='string'&&typeof m.text==='string'&&['user','assistant'].includes(m.role)),memories:saved.memories.filter(m=>m&&typeof m.id==='string'&&typeof m.text==='string')};
  } catch {storageAvailable=false;}
  return initialData();
}
let data=loadData();
let page='chat', scenario='normal', voiceMode=false, busy=false, transcribing=false;
let failedReply=null, currentReply=null, sourceFocus=null, toastTimer=null, replyTimer=null, streamTimer=null;
let failReply=false,failSave=false,denyVoice=false,failTranscription=false,sandboxBackup=null;
let modalState=null,returnFocus=null;
let chatScrollPosition=null,chatPinned=true,isComposing=false,renderPending=false;
const app=document.getElementById('app');
const modalRoot=document.getElementById('modal-root');
function persist(){
  if(sandboxBackup)return;
  try {localStorage.setItem(STORAGE_KEY,JSON.stringify(data));storageAvailable=true;return true;}
  catch {storageAvailable=false;toast('本次改动未能保存。');return false;}
}
function toast(message){
  const el=document.getElementById('toast');el.textContent=message+(!storageAvailable?'（未写入浏览器，刷新后可能丢失）':'');el.classList.add('show');
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),2800);
}
const bottomNav=()=>`<nav class="bottom-nav" aria-label="主导航">${[['chat','chat','聊天'],['memory','leaf','记忆'],['settings','settings','设置']].map(([id,img,name])=>`<button data-action="navigate" data-target="${id}" class="${page===id?'active':''}" ${page===id?'aria-current="page"':''}>${icon(img)}<span>${name}</span>${page===id?'<i class="nav-dot"></i>':''}</button>`).join('')}</nav>`;
function heading(title,subtitle,action=''){
  return `<header class="app-header page-header"><div><h2 class="header-text">${title}</h2><p class="page-eyebrow">${subtitle}</p></div>${action}</header>`;
}
function emptyView(img,title,text,action=''){
  return `<div class="empty-state"><div class="empty-art">${icon(img)}</div><h3>${title}</h3><p>${text}</p>${action}</div>`;
}
function loadingView(){return `<div class="skeleton" aria-busy="true" aria-label="正在加载"><div class="spinner"></div>${[1,2,3].map(()=>'<div class="skeleton-card"><div class="skeleton-bar"></div><div class="skeleton-bar"></div><div class="skeleton-bar"></div></div>').join('')}</div>`;}
function scenarioView(){
  if(scenario==='loading')return loadingView();
  if(scenario==='load-error')return emptyView('refresh','这次没能打开','内容还在，重新试一次就好。','<button data-action="reload">重新加载</button>');
  return null;
}
function chatMessages(){
  if(!data.messages.length && !busy)return emptyView('chat','从一句话开始','今天过得怎么样？<br>想说什么，都可以。');
  let lastDate='';
  let html=data.messages.map(m=>{
    const divider=m.date!==lastDate?`<div class="date-divider">${esc(m.date)}</div>`:'';lastDate=m.date;
    return `${divider}<article class="message ${m.role}" id="message-${esc(m.id)}" aria-label="${m.role==='user'?'你':'AI 朋友'}的消息">${m.role==='assistant'?'<span class="message-avatar" aria-hidden="true">飞</span>':''}<div class="message-body"><div class="message-text">${esc(m.text)}</div>${m.role==='user'?`<div class="message-meta">${esc(m.time)}</div>`:''}</div></article>`;
  }).join('');
  if(busy)html+=`<article class="message assistant" aria-label="正在回复"><span class="message-avatar" aria-hidden="true">飞</span><div class="message-body"><div class="message-text" id="stream-text">${currentReply?esc(currentReply.text):'<div class="reply-wait" aria-label="正在想一想"><i></i><i></i><i></i></div>'}</div></div></article>`;
  if(failedReply)html+=`<button class="retry-row" data-action="retry-reply">${icon('refresh')}这次没接上，点一下重试</button>`;
  if(data.messages.length && !busy && !failedReply && data.memoryEnabled)html+=`<button class="memory-hint" data-action="navigate" data-target="memory">${icon('leaf')}聊过的小事，我认真记着 ${icon('link')}</button>`;
  return html;
}
function renderChat(){
  return `<header class="app-header"><div class="header-brand"><div class="avatar" aria-hidden="true">飞</div><div><h2 class="brand-name">我的一个许飞朋友</h2><p class="brand-subtitle">有些话，可以慢慢说</p></div></div><button class="icon-btn" data-action="about" aria-label="关于这位 AI 朋友">${icon('more')}</button></header>${sourceFocus?'<div class="source-notice">正在查看这条记忆的原始聊天 <button data-action="source-done">· 返回最新 ↓</button></div>':''}<section class="page-content chat-scroll" id="chat-scroll" aria-label="聊天记录">${scenarioView()??chatMessages()}</section><form class="composer" id="chat-form">${transcribing?'<div class="transcribing"><span>正在转成文字…</span></div>':''}${voiceMode?'<div class="voice-note">松手转成文字 · 上滑取消</div>':''}<div class="composer-row"><button type="button" class="icon-btn mode-btn" data-action="voice-mode" aria-label="${voiceMode?'切换文字输入':'切换语音输入'}">${icon(voiceMode?'keyboard':'mic')}</button><div class="compose-field">${voiceMode?`<button type="button" id="voice-hold" class="voice-hold" ${transcribing?'disabled':''}>按住说话</button>`:`<textarea id="message-input" aria-label="聊天输入" rows="1" placeholder="想说什么，都可以。">${esc(data.draft)}</textarea>`}</div><button type="submit" id="send-message" class="send-btn" aria-label="发送消息" ${busy||transcribing||!String(data.draft).trim()?'disabled':''}>${icon('send')}</button></div><p class="compose-foot">AI 角色模拟 · 感受可以真实，表达仍需分辨</p></form>${bottomNav()}`;
}
function renderMemory(){
  const contents=scenarioView()??(!data.memories.length?emptyView('leaf','慢慢聊，慢慢记','值得记住的事，会留在这里。<br>你可以随时修改或删除。'):`<div class="memory-count"><span>留在记忆里的事</span><span>${data.memories.length} 条</span></div><div class="memory-list">${data.memories.map(m=>`<article class="memory-card"><div class="memory-category">${icon('leaf')}${esc(m.category)}</div><h3>${esc(m.text)}</h3><div class="memory-card-foot"><button class="memory-source" data-action="memory-source" data-id="${esc(m.id)}">${icon('link')}来自聊天 · ${esc(m.sourceDate)}</button><div class="memory-actions"><button data-action="memory-edit" data-id="${esc(m.id)}" aria-label="修改记忆：${esc(m.text)}">${icon('edit')}</button><button data-action="memory-delete" data-id="${esc(m.id)}" aria-label="删除记忆：${esc(m.text)}">${icon('trash')}</button></div></div></article>`).join('')}</div><p class="memory-tail">记得什么，由你决定。<br>修改与删除，都会被认真对待。</p>`);
  return `${heading('记忆','聊过的事，我认真记着',`<button class="icon-btn" data-action="memory-info" aria-label="记忆说明">${icon('info')}</button>`)}<section class="page-content" aria-label="记忆列表">${!data.memoryEnabled?'<div class="paused-banner">记忆已暂停。已有内容仍可查看和管理，恢复后再继续记住新的细节。</div>':''}<p class="memory-intro">一些偏好，一些牵挂，<br>还有你不经意提起的小事。</p>${contents}</section>${bottomNav()}`;
}
function renderSettings(){
  return `${heading('设置','让这段交流，按你的方式继续')}<section class="page-content" aria-label="设置"><div class="account-card"><div class="avatar" aria-hidden="true">你</div><div><div class="account-name">你好，朋友</div><p class="account-meta">在这里，做你自己就好。</p></div></div><div class="settings-group"><div class="group-label">关于记忆</div><div class="setting-row">${icon('leaf')}<div class="setting-copy"><div class="setting-title">记住聊过的事</div><p class="setting-description">${data.memoryEnabled?'保存重要细节，让下次聊天接得上':'已暂停新增与使用，已有记忆仍可管理'}</p></div><button class="toggle ${data.memoryEnabled?'on':''}" data-action="toggle-memory" role="switch" aria-checked="${data.memoryEnabled}" aria-label="记住聊过的事"></button></div><button class="setting-row" data-action="navigate" data-target="memory">${icon('book')}<span class="setting-copy setting-title">管理我的记忆</span><span class="chevron">›</span></button></div><div class="settings-group"><div class="group-label">聊天与数据</div><button class="setting-row" data-action="export">${icon('download')}<span class="setting-copy setting-title">导出聊天记录</span><span class="chevron">›</span></button><button class="setting-row" data-action="clear-chat">${icon('history')}<span class="setting-copy setting-title">清空聊天记录</span><span class="chevron">›</span></button></div><div class="about-card"><p class="serif">关于这位朋友</p><p>基于许飞公开表达、作品和经历构建的 AI 角色模拟。对话由 AI 生成，不代表许飞本人，也不等同于其真实观点。</p></div></section>${bottomNav()}`;
}
function render(options={}){
  if(isComposing&&page==='chat'){renderPending=true;return;}
  const oldScroll=document.getElementById('chat-scroll');
  if(oldScroll){chatScrollPosition=oldScroll.scrollTop;chatPinned=oldScroll.scrollHeight-oldScroll.scrollTop-oldScroll.clientHeight<65;}
  const oldInput=document.getElementById('message-input');
  const restoreFocus=oldInput&&document.activeElement===oldInput;
  const selection=oldInput?[oldInput.selectionStart,oldInput.selectionEnd]:null;
  app.innerHTML=page==='chat'?renderChat():page==='memory'?renderMemory():renderSettings();
  document.querySelectorAll('.review-nav button').forEach(b=>{b.classList.toggle('selected',b.dataset.page===page);b.setAttribute('aria-current',b.dataset.page===page?'page':'false');});
  const scroll=document.getElementById('chat-scroll');
  if(scroll){
    if(sourceFocus){requestAnimationFrame(()=>{const m=document.getElementById(`message-${sourceFocus}`);if(m){scroll.scrollTop=m.getBoundingClientRect().top-scroll.getBoundingClientRect().top+scroll.scrollTop-scroll.clientHeight*.3;m.classList.add('message-highlight');}});}
    else scroll.scrollTop=options.forceBottom||chatScrollPosition===null||chatPinned?scroll.scrollHeight:chatScrollPosition;
  }
  resizeInput();
  const newInput=document.getElementById('message-input');
  if(restoreFocus&&newInput){newInput.focus({preventScroll:true});if(selection)newInput.setSelectionRange(...selection);}
}
function resizeInput(){const input=document.getElementById('message-input');if(input){input.style.height='auto';input.style.height=Math.min(input.scrollHeight,110)+'px';}}
function navigate(target){
  const draftInput=document.getElementById('message-input');
  if(isComposing&&draftInput){data.draft=draftInput.value;persist();}
  isComposing=false;renderPending=false;page=target;closeModal();render();
}
function openSheet(title,body,actions,state={}){
  returnFocus=document.activeElement;modalState=state;
  modalRoot.innerHTML=`<div class="modal-overlay"><section class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="sheet-handle"></div><h2>${esc(title)}</h2>${body}<div class="sheet-actions">${actions}</div></section></div>`;
  requestAnimationFrame(()=>{modalRoot.querySelector('textarea,select,button')?.focus();});
}
function closeModal(){modalRoot.innerHTML='';modalState=null;if(returnFocus?.isConnected)returnFocus.focus();returnFocus=null;}
const cancelButton='<button class="button-secondary" data-action="close-modal">取消</button>';
const doneButton='<button class="button-primary" data-action="close-modal">知道了</button>';
render();
