import {useEffect,useState} from 'react';
import {errorText} from './api';
import {store} from './store';
import type {Memory,Source} from './types';
import {day,Empty,ErrorNotice,Icon,Loading,Modal} from './ui';
type Snapshot=ReturnType<typeof store.snapshot>;
function MemoryCard({item,disabled,onSource,onDelete}:{item:Memory;disabled:boolean;onSource:(item:Memory)=>void;onDelete:(item:Memory)=>void}){
  const [editing,setEditing]=useState(false),[draft,setDraft]=useState(item.content),[error,setError]=useState(''),[saving,setSaving]=useState(false);
  useEffect(()=>{if(!editing)setDraft(item.content);},[item.content,editing]);
  const save=async()=>{setSaving(true);setError('');try{await store.saveMemory(item,draft);setEditing(false);}catch(e){setError(errorText(e));}finally{setSaving(false);}};
  return <article className="memory-card"><div className="memory-card-top"><span className="eyebrow">你让我记住的</span><time dateTime={item.updated_at}>{day(item.updated_at)}</time></div>
    {editing?<><label className="sr-only" htmlFor={'memory-'+item.id}>修改记忆</label><textarea id={'memory-'+item.id} value={draft} maxLength={300} rows={4} onChange={e=>setDraft(e.target.value)} disabled={saving}/><span className="character-count">{draft.length}/300</span></>:<p className="memory-body">{item.content}</p>}
    {error&&<ErrorNotice message={error}/>}
    <div className="memory-card-actions">{editing?<><button onClick={()=>void save()} disabled={saving||disabled||!draft.trim()}>{saving?'正在保存…':'保存修改'}</button><button onClick={()=>{setDraft(item.content);setError('');setEditing(false);}} disabled={saving}>取消</button></>:<><button onClick={()=>onSource(item)}>查看来源 <span>↗</span></button><span className="action-spacer"/><button aria-label={'修改记忆：'+item.content.slice(0,20)} disabled={disabled} onClick={()=>{setError('');setEditing(true);}}>修改</button><button className="danger-text" aria-label={'删除记忆：'+item.content.slice(0,20)} disabled={disabled} onClick={()=>onDelete(item)}>删除</button></>}</div>
  </article>;
}
export function MemoryPage({state,active,onChat}:{state:Snapshot;active:boolean;onChat:()=>void}){
  const [source,setSource]=useState<Source|null>(null),[sourceLoading,setSourceLoading]=useState(false),[sourceError,setSourceError]=useState(''),[sourceOpen,setSourceOpen]=useState(false);
  const [deleting,setDeleting]=useState<Memory|null>(null),[deleteBusy,setDeleteBusy]=useState(false),[deleteError,setDeleteError]=useState('');
  const data=state.memories;
  const showSource=async(item:Memory)=>{setSourceOpen(true);setSource(null);setSourceError('');setSourceLoading(true);try{setSource(await store.source(item));}catch(e){setSourceError(errorText(e));}finally{setSourceLoading(false);}};
  const remove=async()=>{if(!deleting)return;setDeleteBusy(true);setDeleteError('');try{await store.deleteMemory(deleting);setDeleting(null);}catch(e){setDeleteError(errorText(e));}finally{setDeleteBusy(false);}};
  return <section className="content-page memory-page" hidden={!active} aria-label="记忆">
    <div className="page-intro"><span className="eyebrow">一点一点，记得你</span><h1>我记住的事</h1><p>你愿意留下的，我认真收好。<br/>也可以随时修改，或让它过去。</p></div>
    {!data.enabled&&<div className="soft-note"><Icon name="memory" size={18}/><p>长期记忆已暂停。暂不新增或调用，已有条目仍可管理。</p></div>}
    {data.phase==='loading'&&!data.items.length?<Loading text="正在翻开记忆…"/>:null}
    {data.phase==='error'&&<ErrorNotice message={data.error} retry={()=>void store.loadMemories()}/>}
    {data.phase==='ready'&&!data.items.length&&<Empty title="留一点，关于你的事">聊天时可以说“记住：我喜欢热茶”，也可以点自己消息下的“记住这句”。</Empty>}
    <div className="memory-list">{data.items.map(item=><MemoryCard key={item.id} item={item} disabled={store.locked} onSource={item=>void showSource(item)} onDelete={item=>{setDeleteError('');setDeleting(item);}}/>)}</div>
    <p className="page-footnote">只保存你明确选择的内容。删除记忆不会删除原聊天。</p>
    {sourceOpen&&<Modal title="记忆从这里来" onClose={()=>setSourceOpen(false)}>{sourceLoading?<Loading text="正在读取原话…"/>:null}{sourceError&&<ErrorNotice message={sourceError}/>} {source&&<><div className="source-label">你在 {day(source.created_at)} 说过</div><blockquote className="source-quote">{source.content}</blockquote><p className="muted small">更正记忆会更新以后使用的信息，原聊天仍保留。</p><button className="primary-button" disabled={store.locked} onClick={()=>void store.revealSource(source).then(()=>{setSourceOpen(false);onChat();}).catch(e=>setSourceError(errorText(e)))}>回到这段聊天 <Icon name="arrow" size={16}/></button>{store.locked&&<p className="muted small">等这段回复结束，就可以回看另一段聊天。</p>}</>}</Modal>}
    {deleting&&<Modal title="让这条记忆过去？" onClose={()=>{if(!deleteBusy)setDeleting(null);}}><p className="confirm-copy">这条内容将不再作为长期记忆使用，原始聊天仍会保留。</p><blockquote className="source-quote">{deleting.content}</blockquote>{deleteError&&<ErrorNotice message={deleteError}/>}<div className="dialog-actions"><button className="secondary-button" disabled={deleteBusy} onClick={()=>setDeleting(null)}>保留</button><button className="danger-button" disabled={deleteBusy} onClick={()=>void remove()}>{deleteBusy?'正在删除…':'删除记忆'}</button></div></Modal>}
  </section>;
}
