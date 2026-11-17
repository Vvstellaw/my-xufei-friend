import {useEffect,useRef} from 'react';
import type {ReactNode} from 'react';
export function Icon({name,size=22}:{name:string;size?:number}){
  const paths:Record<string,ReactNode>={
    chat:<><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l-3 3v-9.5A7.5 7.5 0 0 1 9.5 5h3A7.5 7.5 0 0 1 20 11.5Z"/></>,
    memory:<><path d="M5 3h14v18l-7-4-7 4V3Z"/><path d="M9 8h6M9 11h4"/></>,
    settings:<><path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="10" cy="18" r="2"/></>,
    plus:<path d="M12 5v14M5 12h14"/>,history:<><path d="M4 5v5h5M4 10a8 8 0 1 1 1 8"/><path d="M12 8v5l3 2"/></>,
    send:<><path d="M12 19V5M6 11l6-6 6 6"/></>,close:<path d="m6 6 12 12M6 18 18 6"/>,
    arrow:<path d="m9 5 7 7-7 7"/>,download:<><path d="M12 3v12m-5-5 5 5 5-5M5 17v4h14v-4"/></>,
    leaf:<><path d="M20 4C10 2 3 7 5 14s13 7 15-10Z"/><path d="M5 20 15 9"/></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]||paths.chat}</svg>;
}
export function Modal({title,children,onClose,wide=false}:{title:string;children:ReactNode;onClose:()=>void;wide?:boolean}){
  const ref=useRef<HTMLDialogElement>(null),close=useRef(onClose);close.current=onClose;
  useEffect(()=>{
    const prior=document.activeElement as HTMLElement|null,dialog=ref.current!;dialog.showModal();
    const cancel=(event:Event)=>{event.preventDefault();close.current();};dialog.addEventListener('cancel',cancel);
    return()=>{dialog.removeEventListener('cancel',cancel);dialog.close();prior?.focus();};
  },[]);
  return <dialog ref={ref} className={'modal '+(wide?'modal-wide':'')} aria-labelledby="modal-title" onClick={event=>{if(event.target===event.currentTarget){const box=event.currentTarget.getBoundingClientRect();if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)onClose();}}}>
    <div className="modal-heading"><h2 id="modal-title">{title}</h2><button className="icon-button" aria-label="关闭弹窗" onClick={onClose}><Icon name="close"/></button></div>{children}
  </dialog>;
}
export function Loading({text='正在读取…'}:{text?:string}){return <div className="loading" role="status"><span className="loading-dot"/>{text}</div>;}
export function ErrorNotice({message,retry}:{message:string;retry?:()=>void}){return <div className="error-notice" role="alert"><p>{message}</p>{retry&&<button onClick={retry}>再试一次</button>}</div>;}
export function Switch({label,description,checked,disabled,onChange}:{label:string;description?:string;checked:boolean;disabled?:boolean;onChange:(value:boolean)=>void}){
  return <label className="switch-row"><span><strong>{label}</strong>{description&&<small>{description}</small>}</span><input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={e=>onChange(e.target.checked)}/></label>;
}
export function Empty({title,children}:{title:string;children:ReactNode}){return <div className="empty-state"><span className="empty-mark"><Icon name="leaf" size={28}/></span><h2>{title}</h2><p>{children}</p></div>;}
export const time=(date:string)=>new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit'}).format(new Date(date));
export const day=(date:string)=>new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'long',day:'numeric'}).format(new Date(date));
