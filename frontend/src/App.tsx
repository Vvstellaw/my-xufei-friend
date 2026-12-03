import {useEffect,useState,useSyncExternalStore} from 'react';
import {ChatPage} from './ChatPage';
import {MemoryPage} from './MemoryPage';
import {SettingsPage} from './SettingsPage';
import {store} from './store';
import type {Page} from './types';
import {day,ErrorNotice,Icon,Loading,Modal} from './ui';
const pages:{id:Page;label:string;icon:string}[]=[{id:'chat',label:'聊天',icon:'chat'},{id:'memory',label:'记忆',icon:'memory'},{id:'settings',label:'设置',icon:'settings'}];
function fromHash():Page{const page=location.hash.slice(1);return page==='memory'||page==='settings'?page:'chat';}
export default function App(){
  const state=useSyncExternalStore(store.subscribe,store.snapshot),[history,setHistory]=useState(false);
  const navigate=(page:Page)=>{if(location.hash!=='#'+page)location.hash=page;store.navigate(page);};
  useEffect(()=>{
    const change=()=>store.navigate(fromHash());change();store.start();
    const flush=()=>store.flushPreferences();window.addEventListener('hashchange',change);window.addEventListener('pagehide',flush);
    return()=>{window.removeEventListener('hashchange',change);window.removeEventListener('pagehide',flush);};
  },[]);
  useEffect(()=>{setHistory(false);},[state.auth.user_id]);
  const newChat=async()=>{const before=state.activeId;await store.newConversation();if(store.snapshot().activeId!==before){setHistory(false);navigate('chat');}};
  return <div className="workspace"><aside className="brand-rail"><div className="brand-eyebrow"><span/>一段可以慢慢说的话</div><h1>我的一个<br/>许飞朋友</h1><p>从日常，聊到心里。</p><div className="rail-stroke"/><p className="rail-foot">话不用一次说完。<br/>我们可以慢慢聊。</p></aside>
    <main className="app-shell"><header className="app-header"><button className="icon-button" aria-label="打开聊天记录" onClick={()=>setHistory(true)} disabled={state.phase!=='ready'}><Icon name="history"/></button><div className="header-identity"><span className="avatar" aria-hidden="true">飞</span><div><h2>{state.page==='chat'?'我的一个许飞朋友':state.page==='memory'?'记忆':'设置'}</h2><p><span className={'connection-dot '+(state.phase==='ready'?'connected':'')}/>{state.phase==='error'?'暂时未连接':state.phase==='loading'?'正在连接…':state.busy?'正在听你说':'把话，慢慢说'}</p></div></div><button className="icon-button" aria-label="开始新聊天" onClick={()=>void newChat()} disabled={store.locked||state.phase!=='ready'}><Icon name="plus"/></button></header>
      {state.modeNotice&&<p className="runtime-notice" role="status">{state.modeNotice}</p>}
      {state.error&&state.phase!=='error'&&<div className="global-error" role="alert"><p>{state.error}</p><button className="icon-button" onClick={store.dismissError} aria-label="关闭提示"><Icon name="close" size={17}/></button></div>}
      <div className="app-body">{state.phase==='loading'&&!state.activeId?<Loading text="把聊天慢慢打开…"/>:state.phase==='error'&&state.page!=='settings'?<div className="connection-error"><Icon name="leaf" size={36}/><h1>暂时没有接上</h1><ErrorNotice message={state.error} retry={()=>void store.bootstrap()}/><button className="primary-button" onClick={()=>navigate('settings')}>登录账号</button><p className="muted small">已经保存的聊天会留在这里。</p></div>:null}
        <ChatPage key={'chat-'+state.auth.user_id} state={state} active={state.page==='chat'&&state.phase!=='error'&&!!state.activeId}/>
        <MemoryPage key={'memory-'+state.auth.user_id} state={state} active={state.page==='memory'&&state.phase!=='error'&&!!state.activeId} onChat={()=>navigate('chat')}/>
        <SettingsPage key={'settings-'+state.auth.user_id} state={state} active={state.page==='settings'}/>
      </div>
      <nav className="bottom-nav" aria-label="主要页面">{pages.map(page=><a key={page.id} href={'#'+page.id} aria-current={state.page===page.id?'page':undefined} onClick={()=>navigate(page.id)}><Icon name={page.icon} size={21}/><span>{page.label}</span>{page.id==='memory'&&state.memories.items.length>0&&<i aria-label={state.memories.items.length+'条记忆'}>{state.memories.items.length}</i>}</a>)}</nav>
      {state.notice&&<div className="toast" role="status">{state.notice}</div>}
    </main>
    {history&&<Modal title="聊过的那些话" onClose={()=>setHistory(false)} wide><div className="history-top"><p className="muted small">每一段，都可以接着说。</p><button className="text-button" onClick={()=>void newChat()} disabled={store.locked}><Icon name="plus" size={16}/>新聊天</button></div>{store.locked&&<p className="soft-note small">等这段回复结束，就可以切换另一段聊天。</p>}<div className="history-list">{state.conversations.map(conv=><button key={conv.id} className={conv.id===state.activeId?'selected':''} disabled={store.locked} onClick={()=>void store.select(conv.id).then(()=>{setHistory(false);navigate('chat');})}><span><strong>{conv.title}</strong><small>{day(conv.updated_at)}{conv.id===state.activeId?' · 当前聊天':''}</small></span><Icon name="arrow" size={17}/></button>)}</div></Modal>}
  </div>;
}
