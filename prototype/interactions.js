let replySequence=0,voiceDemoAllowed=false,recording=null,transcriptionTimer=null;
if(data.pendingReplyId)failedReply=data.messages.find(m=>m.id===data.pendingReplyId)||null;
const timeNow=()=>new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date());
const uniqueId=prefix=>`${prefix}-${Date.now()}-${Math.random().toString(36).slice(2,7)}`;

function sampleReply(text){
  if(/记得|记住|散步|河边/.test(text)){
    if(data.memoryEnabled&&data.memories.length)return `我记着：${data.memories[0].text}\n\n要是哪里变了，就改一改。人是会往前走的，记忆也该跟得上。`;
    return '那就从你现在愿意说的地方聊起。\n我想先听听，今天有什么小事让你停了一下。';
  }
  if(/工作|加班|累|忙/.test(text))return '听起来，这一天把你占得很满。\n\n我也不想催你赶紧振作。先把这会儿留给自己，喝口水，坐一坐，再慢慢说。';
  if(/歌|音乐|听/.test(text))return '我很喜欢那种时候：一首歌还没听完，人已经安静下来了。\n\n不急着给今天一个结论，让音乐陪你待一会儿也很好。';
  if(/开心|高兴|好消息|喜欢/.test(text))return '听着就觉得，这件小事让你亮了一下。\n\n我想，日子里这些不起眼的喜欢，也值得被好好说出来。';
  return '我在听。\n\n有时候，把心里那点感受说出来，本身就会松一点。不用急着整理成一个漂亮的答案，照你自己的节奏说就好。';
}
function stopReply(){
  replySequence++;clearTimeout(replyTimer);clearInterval(streamTimer);busy=false;currentReply=null;
}
function sendMessage(){
  const text=String(data.draft).trim();
  if(!text||busy||transcribing)return;
  if(scenario==='loading'||scenario==='load-error'){toast('请先完成记录加载，再继续聊天。');return;}
  if(failedReply){toast('请先重试上一条消息，再接着聊。');return;}
  const message={id:uniqueId('m'),role:'user',text,date:'今天',time:timeNow()};
  data.messages.push(message);data.draft='';data.pendingReplyId=message.id;sourceFocus=null;persist();
  startReply(message);
}
function startReply(message){
  busy=true;failedReply=null;currentReply=null;const seq=++replySequence;render({forceBottom:true});
  replyTimer=setTimeout(()=>{
    if(seq!==replySequence)return;
    if(failReply){failReply=false;busy=false;failedReply=message;persist();render();return;}
    const result=sampleReply(message.text),chars=Array.from(result);let cursor=0;
    currentReply={id:uniqueId('a'),role:'assistant',text:'',date:'今天',time:timeNow()};
    streamTimer=setInterval(()=>{
      if(seq!==replySequence){clearInterval(streamTimer);return;}
      cursor+=2;currentReply.text=chars.slice(0,cursor).join('');
      if(page==='chat'){
        const el=document.getElementById('stream-text');if(el)el.textContent=currentReply.text;
        const scroll=document.getElementById('chat-scroll');if(scroll&&scroll.scrollHeight-scroll.scrollTop-scroll.clientHeight<140)scroll.scrollTop=scroll.scrollHeight;
      }
      if(cursor>=chars.length){
        clearInterval(streamTimer);data.messages.push(currentReply);delete data.pendingReplyId;
        busy=false;currentReply=null;persist();render();
      }
    },38);
  },650);
}
function setScenario(value){
  if(recording)endRecording(true);cancelTranscription();
  if(busy){const pending=data.messages.find(m=>m.id===data.pendingReplyId);stopReply();failedReply=pending||null;}
  if(sandboxBackup){data=sandboxBackup;sandboxBackup=null;}
  scenario=value;failReply=value==='reply-error';failSave=value==='save-error';denyVoice=value==='permission-denied';failTranscription=value==='transcription-error';
  if(denyVoice)voiceMode=false;
  sourceFocus=null;
  if(value==='empty'){sandboxBackup=data;data={...initialData(),messages:[],memories:[],draft:'',deletedMemoryIds:[]};failedReply=null;}
  else failedReply=data.messages.find(m=>m.id===data.pendingReplyId)||null;
  document.getElementById('scenario').value=value;
  closeModal();render();
  const tips={'empty':'正在预览初次使用，切回日常使用可恢复原记录。','loading':'正在预览加载状态，可随时切回日常使用。','reply-error':'下一次发送会演示失败，之后可以重试。','save-error':'下一次保存记忆会演示失败。','permission-denied':'切换语音时会演示权限受限。','transcription-error':'下一次松手转写会演示失败。'};
  if(tips[value])toast(tips[value]);
}
function showAbout(){
  openSheet('关于这位朋友','<p>这是基于许飞公开表达、作品和经历构建的 AI 角色模拟。第一人称是角色的表达方式，不代表许飞本人正在与你交流。</p><p>当前展示的聊天内容均为产品示例，不是许飞原话。</p>',doneButton);
}
function editMemory(id){
  const memory=data.memories.find(m=>m.id===id);if(!memory)return;
  openSheet('把记忆改准确',`<label for="memory-edit-text">关于你的事，以你说的为准</label><textarea id="memory-edit-text" maxlength="500">${esc(memory.text)}</textarea><div id="memory-edit-error" class="error-inline" role="alert"></div>`,`${cancelButton}<button class="button-primary" data-action="memory-save">保存修改</button>`,{type:'edit-memory',id});
}
function saveMemory(){
  if(modalState?.type!=='edit-memory')return;
  const input=document.getElementById('memory-edit-text'),error=document.getElementById('memory-edit-error');const text=input.value.trim();
  if(!text){error.textContent='写下一点内容再保存，或取消这次修改。';input.focus();return;}
  if(failSave){failSave=false;error.textContent='这次没保存成功，修改内容还在，可以再试一次。';return;}
  const memory=data.memories.find(m=>m.id===modalState.id);if(!memory)return;
  memory.text=text;persist();closeModal();render();toast('已更新，下次以修改后的内容为准。');
}
function deleteMemory(id){
  const memory=data.memories.find(m=>m.id===id);if(!memory)return;
  openSheet('让这条记忆离开？',`<p>${esc(memory.text)}</p><p>删除后不再使用这条记忆，也不会自动从旧聊天中恢复。原始聊天记录会保留。</p>`,`${cancelButton}<button class="button-danger" data-action="confirm-memory-delete">删除这条记忆</button>`,{type:'delete-memory',id});
}
function viewSource(id){
  const memory=data.memories.find(m=>m.id===id);if(!memory)return;
  if(!data.messages.some(m=>m.id===memory.sourceId)){toast('这段原始聊天已被清空，记忆仍可修改或删除。');return;}
  sourceFocus=memory.sourceId;page='chat';render();
}
function exportMessages(){
  const payload={description:'我的一个许飞朋友交互原型的示例聊天，非真实人物原话',exportedAt:new Date().toISOString(),messages:data.messages};
  const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download='我的一个许飞朋友_原型示例聊天.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('已导出当前浏览器中的示例聊天。');
}
function enableVoice(){
  if(denyVoice){openSheet('暂时无法使用麦克风','<p>仍然可以通过文字继续聊天。需要语音时，可以到浏览器的权限设置中允许使用麦克风，再试一次。</p><p>当前为权限受限状态的界面演示。</p>','<button class="button-primary" data-action="voice-text-fallback">用文字继续聊</button>');return;}
  if(!voiceDemoAllowed){openSheet('试试语音输入','<p>按住说话，松手转成文字。你可以先改一改，再确认发送；不想发送时，录音中向上滑动取消。</p><p>此处使用示例转写演示交互，不会访问麦克风。</p>','<button class="button-secondary" data-action="close-modal">先用文字</button><button class="button-primary" data-action="voice-allow">体验语音输入</button>');return;}
  voiceMode=true;render();
}
function startRecording(event){
  if(recording||transcribing||busy)return;
  if(denyVoice){enableVoice();return;}
  if(event?.pointerType==='mouse'&&event.button!==0)return;
  event?.preventDefault();
  if(!voiceDemoAllowed){enableVoice();return;}
  if(event?.pointerId!==undefined)event.target.setPointerCapture(event.pointerId);
  recording={started:Date.now(),startY:event?.clientY??0,cancel:false,pointerId:event?.pointerId};
  const overlay=document.createElement('div');overlay.id='recording-overlay';overlay.className='recording-overlay';overlay.setAttribute('role','status');
  overlay.innerHTML=`<div class="recording-circle">${icon('mic')}</div><div class="wave-bars">${'<i></i>'.repeat(9)}</div><div class="recording-text">正在听你说</div><div class="recording-help">松手转成文字 · 上滑取消</div>`;
  overlay.style.pointerEvents='none';document.getElementById('phone').appendChild(overlay);
}
function moveRecording(event){
  if(!recording)return;
  recording.cancel=recording.startY-event.clientY>65;
  const overlay=document.getElementById('recording-overlay');if(!overlay)return;
  overlay.classList.toggle('cancel',recording.cancel);overlay.querySelector('.recording-text').textContent=recording.cancel?'松开，取消这次录音':'正在听你说';
}
function endRecording(cancel=false){
  if(!recording)return;
  const previous=recording;recording=null;document.getElementById('recording-overlay')?.remove();
  if(cancel||previous.cancel){toast('这次录音已取消。');return;}
  if(Date.now()-previous.started<500){toast('说话时间有点短，按住再说一次。');return;}
  transcribe();
}
function cancelTranscription(){if(transcribing){clearTimeout(transcriptionTimer);transcribing=false;}}
function transcribe(){
  transcribing=true;render();
  transcriptionTimer=setTimeout(()=>{
    transcribing=false;
    if(failTranscription){failTranscription=false;render();openSheet('这段话没转好','<p>还没有发送任何内容。可以重试这段转写，也可以换成文字继续说。</p>','<button class="button-secondary" data-action="voice-text-fallback">用文字输入</button><button class="button-primary" data-action="retry-transcription">重试转写</button>');return;}
    data.draft=(String(data.draft).trim()?data.draft+'\n':'')+'今天下班又去河边走了走，想跟你说说路上看到的事。';
    voiceMode=false;persist();render();document.getElementById('message-input')?.focus();toast('已转成文字。可以修改，确认后再发送。');
  },1000);
}

document.addEventListener('click',event=>{
  const reviewButton=event.target.closest('.review-nav [data-page]');if(reviewButton){navigate(reviewButton.dataset.page);return;}
  const button=event.target.closest('[data-action]');if(!button)return;
  const action=button.dataset.action,id=button.dataset.id;
  switch(action){
    case 'navigate':navigate(button.dataset.target);break;
    case 'about':showAbout();break;
    case 'close-modal':closeModal();break;
    case 'reload':scenario='normal';document.getElementById('scenario').value='normal';render();toast('已重新加载。');break;
    case 'retry-reply':if(failedReply&&!busy)startReply(failedReply);break;
    case 'memory-edit':editMemory(id);break;
    case 'memory-save':saveMemory();break;
    case 'memory-delete':deleteMemory(id);break;
    case 'confirm-memory-delete':{
      const deleting=modalState?.id;if(!deleting)break;
      data.memories=data.memories.filter(m=>m.id!==deleting);data.deletedMemoryIds.push(deleting);persist();closeModal();render();toast('这条记忆已删除，原始聊天仍保留。');break;
    }
    case 'memory-source':viewSource(id);break;
    case 'source-done':sourceFocus=null;render({forceBottom:true});break;
    case 'memory-info':openSheet('记得什么，由你决定','<p>这里保存对后续聊天有帮助的偏好、经历与重要细节。每条记忆都可以查看原始聊天、修改或删除。</p><p>删除记忆不会删除原始聊天。关闭记忆后，暂停新增与使用已有记忆，仍可查看和管理。</p>',doneButton);break;
    case 'toggle-memory':data.memoryEnabled=!data.memoryEnabled;persist();render();toast(data.memoryEnabled?'记忆已恢复。':'已暂停记忆的新增与使用。');break;
    case 'export':exportMessages();break;
    case 'clear-chat':openSheet('清空这段聊天？','<p>当前浏览器中的聊天记录将被清空，无法从这里恢复。已保存的记忆不会同时删除，你可以到记忆页单独管理。</p>',`${cancelButton}<button class="button-danger" data-action="confirm-clear-chat">清空聊天记录</button>`);break;
    case 'confirm-clear-chat':stopReply();cancelTranscription();failedReply=null;data.messages=[];delete data.pendingReplyId;sourceFocus=null;persist();closeModal();render();toast('聊天记录已清空，记忆仍保留。');break;
    case 'voice-mode':if(voiceMode){voiceMode=false;render();document.getElementById('message-input')?.focus();}else enableVoice();break;
    case 'voice-allow':voiceDemoAllowed=true;voiceMode=true;closeModal();render();break;
    case 'voice-text-fallback':voiceMode=false;closeModal();render();document.getElementById('message-input')?.focus();break;
    case 'retry-transcription':closeModal();transcribe();break;
    case 'reset-demo-confirm':stopReply();cancelTranscription();sandboxBackup=null;data=initialData();failedReply=null;scenario='normal';sourceFocus=null;chatScrollPosition=null;chatPinned=true;failReply=failSave=denyVoice=failTranscription=false;document.getElementById('scenario').value='normal';voiceMode=false;persist();closeModal();render({forceBottom:true});toast('已恢复初始示例。');break;
  }
});
document.addEventListener('submit',event=>{if(event.target.id==='chat-form'){event.preventDefault();sendMessage();}});
document.addEventListener('input',event=>{
  if(event.target.id==='message-input'){data.draft=event.target.value;persist();resizeInput();const send=document.getElementById('send-message');if(send)send.disabled=busy||transcribing||!data.draft.trim();}
});
document.addEventListener('compositionstart',event=>{if(event.target.id==='message-input')isComposing=true;});
document.addEventListener('compositionend',event=>{if(event.target.id==='message-input'){isComposing=false;data.draft=event.target.value;persist();if(renderPending){renderPending=false;render();}}});
document.addEventListener('scroll',event=>{if(event.target.id==='chat-scroll'){chatScrollPosition=event.target.scrollTop;chatPinned=event.target.scrollHeight-event.target.scrollTop-event.target.clientHeight<65;}},true);
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'){if(recording)endRecording(true);else closeModal();return;}
  if(event.target.id==='message-input'&&event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();sendMessage();}
  if(event.target.id==='voice-hold'&&(event.key===' '||event.key==='Enter')){event.preventDefault();if(!event.repeat)startRecording();}
  if(event.key==='Tab'&&modalRoot.querySelector('[role="dialog"]')){
    const focusable=Array.from(modalRoot.querySelectorAll('button,textarea,select,input')).filter(el=>!el.disabled);const first=focusable[0],last=focusable.at(-1);
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
  }
});
document.addEventListener('keyup',event=>{if(event.target.id==='voice-hold'&&(event.key===' '||event.key==='Enter')){event.preventDefault();endRecording();}});
document.addEventListener('pointerdown',event=>{if(event.target.closest('#voice-hold'))startRecording(event);});
document.addEventListener('pointermove',event=>moveRecording(event));
document.addEventListener('pointerup',()=>endRecording());
document.addEventListener('pointercancel',()=>endRecording(true));
document.addEventListener('visibilitychange',()=>{if(document.hidden){if(recording)endRecording(true);if(transcribing){cancelTranscription();render();}}});
document.getElementById('scenario').addEventListener('change',event=>setScenario(event.target.value));
function confirmReset(){openSheet('恢复初始示例？','<p>本次原型体验中新增的消息、记忆修改和草稿会被替换为初始示例。</p>',`${cancelButton}<button class="button-primary" data-action="reset-demo-confirm">恢复示例</button>`);}
document.getElementById('reset-demo').addEventListener('click',confirmReset);
document.getElementById('mobile-review').addEventListener('click',()=>{
  openSheet('原型状态预览',`<div class="state-tools"><label for="mobile-scenario">选择要查看的状态</label><select id="mobile-scenario">${document.getElementById('scenario').innerHTML}</select><button class="reset-demo" id="mobile-reset">恢复初始示例 ↺</button><small>聊天、转写、账号均为界面演示。示例改动仅保存在当前浏览器。</small></div>`,doneButton);
  modalRoot.querySelector('.modal-overlay').classList.add('review-mobile-sheet');
  const select=document.getElementById('mobile-scenario');select.value=scenario;select.addEventListener('change',event=>setScenario(event.target.value));
  document.getElementById('mobile-reset').addEventListener('click',confirmReset);
});
render();
