import {memo,useLayoutEffect,useRef,useState} from 'react';
import {store} from './store';
import type {Message,Retrieval} from './types';
import {day,Empty,ErrorNotice,Icon,Loading,Modal,time} from './ui';
type Snapshot=ReturnType<typeof store.snapshot>;
const safeUrl=(url:string)=>{try{const parsed=new URL(url);return ['https:','http:'].includes(parsed.protocol)?parsed.href:null;}catch{return null;}};
function MessageText({message}:{message:Message}){
  const local=message.retrieval?.paragraphs||[],web=message.retrieval?.web?.sources||[];
  return <>{message.text.split(/\[(SRC-\d{4}-P\d{3}|WEB-[A-Za-z0-9]{1,16})\]/g).map((part,i)=>{
    const paragraph=local.find(p=>p.id===part);if(paragraph)return <a key={i} className="citation" href={'/materials/article#'+part} target="_blank" rel="noopener" aria-label={'文章第'+paragraph.ordinal+'段'}>{paragraph.ordinal}</a>;
    const source=web.find(s=>s.id===part),url=source&&safeUrl(source.url);
    return url?<a key={i} className="citation" href={url} target="_blank" rel="noopener noreferrer" aria-label={'查看'+source!.title}>↗</a>:<span key={i}>{part}</span>;
  })}</>;
}
const MessageCard=memo(function MessageCard({message,streaming,canRemember,onReferences,highlight}:{message:Message;streaming:boolean;canRemember:boolean;onReferences:(data:Retrieval)=>void;highlight:boolean}){
  const references=(message.retrieval?.paragraphs?.length||0)+(message.retrieval?.web?.sources?.length||0);
  return <article className={'message '+message.role+(highlight?' message-highlight':'')} id={'msg-'+message.id}>
    {message.role==='assistant'&&<span className="message-avatar" aria-hidden="true">飞</span>}
    <div className="message-content"><div className="message-text">{message.text?<MessageText message={message}/>:<span className="thinking" role="status">正在想一想<span>…</span></span>}{streaming&&message.text&&<span className="stream-cursor" aria-hidden="true"/>}</div>
      <div className="message-meta"><time dateTime={message.createdAt}>{message.originalTime||time(message.createdAt)}</time>
        {message.role==='user'&&canRemember&&<button onClick={()=>void store.remember(message)} aria-label={'记住这句：'+message.text.slice(0,24)}>记住这句</button>}
        {message.role==='assistant'&&!streaming&&references>0&&<button onClick={()=>onReferences(message.retrieval!)}>参考 {references} 项 <span aria-hidden="true">↗</span></button>}
      </div>
    </div>
  </article>;
});
function References({data,onClose}:{data:Retrieval;onClose:()=>void}){
  return <Modal title="这次聊天的参考" onClose={onClose}><p className="muted small">结合原文阅读，可以更清楚地了解前后语境。</p>
    {(data.paragraphs||[]).map(p=><section className="reference" key={p.id}><a href={'/materials/article#'+p.id} target="_blank" rel="noopener">《少年去游荡》· 第{p.ordinal}段 ↗</a><p>{p.text}</p></section>)}
    {(data.web?.sources||[]).map(s=><section className="reference" key={s.id}>{safeUrl(s.url)?<a href={safeUrl(s.url)!} target="_blank" rel="noopener noreferrer">{s.title} ↗</a>:<strong>{s.title}</strong>}<p className="muted small">{s.source_label} · {s.evidence_kind==='page_content'?'网页正文':'搜索摘要'}</p><p>{s.text}</p></section>)}
    <p className="muted small">文章原始发布页仍待核实；报道、摘要与人物原话分别对待。</p>
  </Modal>;
}
export function ChatPage({state,active}:{state:Snapshot;active:boolean}){
  const list=useRef<HTMLDivElement>(null),input=useRef<HTMLTextAreaElement>(null);
  const pinned=useRef(true),lastId=useRef<string|null>(null),lastHighlight=useRef<string|null>(null),olderAnchor=useRef<{height:number;top:number}|null>(null);
  const [away,setAway]=useState(false),[references,setReferences]=useState<Retrieval|null>(null);
  const chat=state.chat,id=state.activeId;
  useLayoutEffect(()=>{const el=input.current;if(el){el.style.height='auto';el.style.height=Math.min(el.scrollHeight,136)+'px';}},[state.draft,active]);
  useLayoutEffect(()=>{
    const el=list.current;if(!el||!active||!id)return;
    if(!state.highlight)lastHighlight.current=null;
    if(state.highlight&&lastHighlight.current!==state.highlight){lastHighlight.current=state.highlight;lastId.current=id;const target=document.getElementById('msg-'+state.highlight);target?.scrollIntoView({block:'center'});pinned.current=false;return;}
    if(lastId.current!==id){lastId.current=id;const prior=store.scrollPosition(id);el.scrollTop=prior??el.scrollHeight;pinned.current=el.scrollHeight-el.scrollTop-el.clientHeight<100;}
    else if(olderAnchor.current&&chat.phase!=='loading'){const anchor=olderAnchor.current;el.scrollTop=anchor.top+el.scrollHeight-anchor.height;olderAnchor.current=null;}
    else if(pinned.current)el.scrollTop=el.scrollHeight;
    else {const prior=store.scrollPosition(id);if(prior!==undefined)el.scrollTop=prior;}
    setAway(!pinned.current);
  },[chat.messages,chat.phase,active,id,state.highlight]);
  const scroll=()=>{const el=list.current;if(!el||!id||!active)return;pinned.current=el.scrollHeight-el.scrollTop-el.clientHeight<100;setAway(!pinned.current);store.rememberScroll(id,el.scrollTop);};
  const bottom=()=>{const el=list.current;if(el){el.scrollTop=el.scrollHeight;pinned.current=true;setAway(false);if(id)store.rememberScroll(id,el.scrollTop);}};
  const send=()=>{pinned.current=true;store.send();input.current?.focus();};
  return <section className="chat-page" hidden={!active} aria-label="聊天">
    <div className="message-list" ref={list} onScroll={scroll}>
      {chat.phase==='loading'&&!chat.messages.length?<Loading text="正在打开这段聊天…"/>:null}
      {chat.phase==='error'?<ErrorNotice message={chat.error} retry={()=>void store.loadChat()}/>:null}
      {chat.olderCursor&&<button className="older-button" disabled={state.busy||state.actionBusy} onClick={()=>{const el=list.current;if(el)olderAnchor.current={height:el.scrollHeight,top:el.scrollTop};void store.loadChat(id,true);}}>查看更早的聊天 ↑</button>}
      {chat.phase==='ready'&&!chat.messages.length&&<div className="welcome"><span className="welcome-mark">— 飞 —</span><h1>今天，想从哪里说起？</h1><p>大事、小事，或者一句没想好的话。<br/>我们可以慢慢聊。</p><div className="suggestions">{['今天有一点累。','想跟你说件小事。','今天看到了很漂亮的云。'].map(text=><button key={text} onClick={()=>{store.setDraft(text);input.current?.focus();}}>{text}<span>↗</span></button>)}</div></div>}
      {chat.messages.map((m,i)=><div key={m.id}>{(i===0||day(m.createdAt)!==day(chat.messages[i-1].createdAt))&&<div className="day-divider">{day(m.createdAt)}</div>}<MessageCard message={m} streaming={state.busy&&m.role==='assistant'&&i===chat.messages.length-1} canRemember={m.role==='user'&&!m.pending&&m.text.length<=300&&state.memories.enabled&&!store.locked} onReferences={setReferences} highlight={state.highlight===m.id}/></div>)}
      {chat.remoteGeneration&&<Loading text="这段对话仍在回复，正在恢复…"/>}
      {chat.error&&chat.phase!=='error'&&<ErrorNotice message={chat.error} retry={store.failedMessage?store.retry:()=>void store.loadChat()}/>}
      {store.failedMessage&&!chat.error&&<div className="retry-row"><p>上一句话还没有收到完整回复。</p><button onClick={store.retry} disabled={store.locked}>重新接上这句话 ↻</button></div>}
      {!chat.messages.length&&chat.phase==='error'&&<Empty title="聊天还在这里">稍后重新连接，就可以继续。</Empty>}
    </div>
    {away&&chat.messages.length>4&&<button className="back-latest" onClick={bottom}>回到最新 ↓</button>}
    <form className="composer" onSubmit={e=>{e.preventDefault();send();}}>
      <div className="input-shell"><label className="sr-only" htmlFor="chat-input">聊天输入</label><textarea id="chat-input" ref={input} value={state.draft} maxLength={6000} rows={1} placeholder="想说什么，都可以。" disabled={state.phase!=='ready'||!id} onChange={e=>store.setDraft(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&window.matchMedia('(min-width:768px)').matches){e.preventDefault();send();}}}/>
        {state.busy||chat.remoteGeneration?<button className="stop-button" type="button" onClick={()=>void store.stop()} aria-label="停止回复"><span/></button>:<button className="send-button" type="submit" disabled={!state.draft.trim()||store.locked||!!store.failedMessage||chat.phase!=='ready'} aria-label="发送消息"><Icon name="send" size={20}/></button>}
      </div><p className="composer-note">AI角色模拟 · 回复不代表许飞本人<span className="desktop-only">Enter发送 · Shift+Enter换行</span></p>
    </form>
    {references&&<References data={references} onClose={()=>setReferences(null)}/>}
  </section>;
}
