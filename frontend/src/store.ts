import {api,errorText,qa,requestHeaders} from './api';
import {readEvents} from './stream';
import {makeUuid} from './uuid';
import type {AuthInfo,Conversation,LegacySession,Memories,Memory,Message,MessagePage,MessageRow,Page,Phase,Preferences,Retrieval,Source,Stats} from './types';

interface ChatState {phase:Phase;messages:Message[];olderCursor:string|null;error:string;remoteGeneration:string|null}
interface State {
  page:Page;phase:Phase;error:string;notice:string;conversations:Conversation[];activeId:string|null;
  chat:ChatState;busy:boolean;actionBusy:boolean;status:string;draft:string;
  memories:Memories&{phase:Phase;error:string};highlight:string|null;phoneAvailable:boolean;phoneClient:boolean;guestClient:boolean;
  auth:AuthInfo;canAuthenticate:boolean;
  mode?:string;modeNotice?:string;
}
const emptyChat=():ChatState=>({phase:'loading',messages:[],olderCursor:null,error:'',remoteGeneration:null});
const key='friend-server-ui-v1'+(qa?'-qa':'');
const toMessage=(row:MessageRow):Message=>({id:row.id,clientId:row.client_message_id,role:row.role,text:row.content,createdAt:row.created_at,originalTime:row.meta?.original_time,stats:row.meta?.stats,retrieval:row.meta?.retrieval});
const uid=makeUuid;
function readPrefs(storageKey=key):Preferences {
  try{
    const raw=JSON.parse(localStorage.getItem(storageKey)||'{}');
    const drafts=Object.fromEntries(Object.entries(raw.drafts||{}).filter((entry):entry is [string,string]=>typeof entry[1]==='string'));
    const outbox:Preferences['outbox']={};for(const [id,entry] of Object.entries(raw.outbox||{})){const value=entry as {clientId?:unknown;content?:unknown};if(value&&typeof value.clientId==='string'&&typeof value.content==='string'&&value.content.length<=6000)outbox[id]={clientId:value.clientId,content:value.content};}
    const scrolls=Object.fromEntries(Object.entries(raw.scrolls||{}).filter((entry):entry is [string,number]=>typeof entry[1]==='number'&&Number.isFinite(entry[1])&&entry[1]>=0));
    return {active:typeof raw.active==='string'?raw.active:undefined,drafts,outbox,scrolls};
  }catch{return {drafts:{},outbox:{},scrolls:{}};}
}
export class FriendStore {
  private state:State={page:'chat',phase:'loading',error:'',notice:'',conversations:[],activeId:null,chat:emptyChat(),busy:false,actionBusy:false,status:'',draft:'',memories:{phase:'loading',error:'',enabled:true,items:[]},highlight:null,phoneAvailable:false,phoneClient:false,guestClient:false,auth:{kind:'guest',user_id:'initial'},canAuthenticate:location.protocol==='https:'||['localhost','127.0.0.1','[::1]'].includes(location.hostname)};
  private storageKey=key;
  private identityEpoch=0;
  private bootstrapId=0;
  private listeners=new Set<()=>void>();
  private prefs=readPrefs();
  private cache=new Map<string,ChatState>();
  private controller:AbortController|null=null;
  private generation:string|null=null;
  private loadId=0;
  private started=false;
  private poll:ReturnType<typeof setTimeout>|undefined;
  private noticeTimer:ReturnType<typeof setTimeout>|undefined;
  subscribe=(listener:()=>void)=>{this.listeners.add(listener);return()=>{this.listeners.delete(listener);};};
  snapshot=()=>this.state;
  private patch(part:Partial<State>){this.state={...this.state,...part};for(const notify of this.listeners)notify();}
  private chat(part:Partial<ChatState>){const chat={...this.state.chat,...part};if(this.state.activeId)this.cache.set(this.state.activeId,chat);this.patch({chat});}
  private persist(){try{localStorage.setItem(this.storageKey,JSON.stringify(this.prefs));}catch{this.notify('浏览器未能保存草稿，已保存的聊天不受影响。');}}
  notify=(notice:string)=>{clearTimeout(this.noticeTimer);this.patch({notice});this.noticeTimer=setTimeout(()=>this.patch({notice:''}),4500);};
  dismissError=()=>this.patch({error:''});
  refreshModelMode=async()=>{const epoch=this.identityEpoch,result=await api<{mode:string;notice:string}>('/api/bootstrap');if(epoch===this.identityEpoch)this.patch({mode:result.mode,modeNotice:result.notice});};
  navigate=(page:Page)=>{this.patch({page});if(page==='memory'&&this.state.memories.phase==='error')void this.loadMemories();};
  setDraft=(draft:string)=>{if(!this.state.activeId)return;this.prefs.drafts[this.state.activeId]=draft;this.patch({draft});this.persist();};
  scrollPosition=(id:string)=>this.prefs.scrolls?.[id];
  rememberScroll=(id:string,top:number)=>{this.prefs.scrolls||={};this.prefs.scrolls[id]=top;};
  flushPreferences=()=>this.persist();
  get current(){return this.state.conversations.find(c=>c.id===this.state.activeId);}
  get failedMessage(){return !this.state.chat.remoteGeneration&&this.state.chat.messages.at(-1)?.role==='user'?this.state.chat.messages.at(-1):null;}
  get locked(){return this.state.busy||this.state.actionBusy||!!this.state.chat.remoteGeneration;}

  private clearIdentityView(){this.identityEpoch++;this.bootstrapId++;this.loadId++;this.controller?.abort();this.controller=null;this.generation=null;this.cache.clear();clearTimeout(this.poll);this.patch({phase:'loading',conversations:[],activeId:null,chat:emptyChat(),draft:'',highlight:null,busy:false,memories:{phase:'loading',error:'',enabled:true,items:[]}});}
  private broadcastAuth(){try{localStorage.setItem(key+':auth-change',Date.now()+':'+uid());}catch{}}
  start=()=>{if(this.started)return;this.started=true;if(typeof window!=='undefined')window.addEventListener('storage',event=>{if(event.key===key+':auth-change'){this.clearIdentityView();void this.bootstrap();}});void this.bootstrap();};
  authenticate=async(mode:'login'|'register',values:{username:string;password:string;adoptGuest:boolean})=>{
    if(this.locked)throw new Error('请等待当前操作结束');this.patch({actionBusy:true});
    const carried=mode==='register'&&values.adoptGuest?this.prefs:undefined;
    try{const result=await api<{auth:AuthInfo}>('/api/auth/'+mode,'POST',values);this.clearIdentityView();this.patch({auth:result.auth});this.broadcastAuth();await this.bootstrap(carried?{prefs:carried,userId:result.auth.user_id}:undefined);this.notify(mode==='register'?'账号已注册，聊天已按你的选择保存。':'已登录。');}
    finally{this.patch({actionBusy:false});}
  };
  logout=async()=>{if(this.locked)throw new Error('请等待当前操作结束');this.patch({actionBusy:true});try{await api('/api/auth/logout','POST',{});this.clearIdentityView();this.patch({auth:{kind:'guest',user_id:'initial'}});this.broadcastAuth();await this.bootstrap();this.notify('已退出，账号里的记录仍会保留。');}finally{this.patch({actionBusy:false});}};
  changePassword=async(currentPassword:string,newPassword:string)=>{if(this.locked)throw new Error('请等待当前操作结束');this.patch({actionBusy:true});try{await api('/api/auth/password','POST',{currentPassword,newPassword});this.broadcastAuth();await this.refreshModelMode();this.notify('密码已修改，旧登录会话和临时API设置已失效。');}finally{this.patch({actionBusy:false});}};
  deleteAccount=async(password:string,confirmation:string)=>{
    if(this.locked)throw new Error('请等待当前操作结束');this.patch({actionBusy:true});
    try{await api('/api/auth/delete','POST',{password,confirmation});localStorage.removeItem(this.storageKey);this.clearIdentityView();this.patch({auth:{kind:'guest',user_id:'initial'}});this.broadcastAuth();await this.bootstrap();this.notify('账号及在线记录已删除。');}finally{this.patch({actionBusy:false});}
  };
  exportAll=async()=>{
    const epoch=this.identityEpoch,data=await api('/api/data/export');if(epoch!==this.identityEpoch)throw new Error('账号已变化，请重新导出');
    const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json;charset=utf-8'})),link=document.createElement('a');link.href=url;link.download='许飞朋友-全部记录-'+new Date().toISOString().slice(0,10)+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);this.notify('全部已保存记录已导出。');
  };
  bootstrap=async(transfer?:{prefs:Preferences;userId:string})=>{
    const sequence=++this.bootstrapId;
    this.patch({phase:'loading',error:''});
    try{
      await api('/api/health');const result=await api<{conversations:Conversation[];mode?:string;notice?:string;phone_available?:boolean;phone_client?:boolean;guest_client?:boolean;auth?:AuthInfo;can_authenticate?:boolean}>('/api/bootstrap');
      if(sequence!==this.bootstrapId)return;
      const auth=result.auth||{kind:'guest' as const,user_id:'legacy'},nextKey=result.auth?key+':'+auth.user_id:key;
      this.patch({auth,canAuthenticate:result.can_authenticate??this.state.canAuthenticate,mode:result.mode,modeNotice:result.notice});
      if(nextKey!==this.storageKey){this.identityEpoch++;this.loadId++;this.cache.clear();this.storageKey=nextKey;this.prefs=transfer?.userId===auth.user_id?transfer.prefs:readPrefs(nextKey);this.patch({conversations:[],activeId:null,chat:emptyChat(),draft:'',memories:{phase:'loading',error:'',enabled:true,items:[]}});}
      if(!Array.isArray(result.conversations))throw new Error('聊天列表未能读取，请重试。');
      let conversations=result.conversations;
      if(!conversations.length)conversations=[await api<Conversation>('/api/conversations','POST',{useMaterials:true,allowWeb:true})];
      if(sequence!==this.bootstrapId)return;
      const activeId=conversations.some(c=>c.id===this.prefs.active)?this.prefs.active!:conversations[0].id;
      this.patch({phase:'ready',conversations,activeId,draft:this.prefs.drafts[activeId]||'',auth,canAuthenticate:result.can_authenticate??this.state.canAuthenticate,phoneAvailable:result.phone_available===true,phoneClient:result.phone_client===true,guestClient:result.guest_client===true});
      this.prefs.active=activeId;this.persist();
      await Promise.all([this.loadChat(activeId),this.loadMemories()]);
    }catch(error){if(sequence===this.bootstrapId)this.patch({phase:'error',error:errorText(error)});}
  };
  loadChat=async(id=this.state.activeId,older=false)=>{
    if(!id)return;const sequence=++this.loadId;
    clearTimeout(this.poll);
    const prior=this.state.chat;
    this.chat({phase:older?'ready':'loading',error:''});
    try{
      const suffix=older&&prior.olderCursor?'?before='+prior.olderCursor:'';
      const page=await api<MessagePage>('/api/conversations/'+id+'/messages'+suffix);
      if(sequence!==this.loadId||id!==this.state.activeId)return;
      if(!Array.isArray(page.messages))throw new Error('这段聊天未能读取，请重试。');
      let messages=older?[...page.messages.map(toMessage),...prior.messages]:page.messages.map(toMessage);
      const outbox=this.prefs.outbox[id];
      if(outbox&&messages.some(m=>m.clientId===outbox.clientId&&!m.pending)){delete this.prefs.outbox[id];this.persist();}
      else if(outbox&&!messages.some(m=>m.clientId===outbox.clientId))messages=[...messages,{id:outbox.clientId,clientId:outbox.clientId,role:'user',text:outbox.content,createdAt:new Date().toISOString(),pending:true}];
      const remoteGeneration=page.generation?.status==='running'?page.generation.id:null;
      this.chat({phase:'ready',messages,olderCursor:page.older_cursor,error:'',remoteGeneration});
      this.patch({conversations:this.state.conversations.map(c=>c.id===id?page.conversation:c).sort((a,b)=>b.updated_at.localeCompare(a.updated_at))});
      if(remoteGeneration)this.poll=setTimeout(()=>{if(!this.state.busy&&id===this.state.activeId)void this.loadChat(id);},1500);
    }catch(error){if(sequence===this.loadId)this.chat({phase:prior.messages.length?'ready':'error',error:errorText(error)});}
  };
  select=async(id:string)=>{
    if(this.locked||id===this.state.activeId)return;
    if(!this.state.conversations.some(c=>c.id===id))return;
    this.prefs.active=id;this.persist();this.patch({activeId:id,chat:this.cache.get(id)||emptyChat(),draft:this.prefs.drafts[id]||'',highlight:null,error:''});
    await this.loadChat(id);
  };
  newConversation=async(options?:{useMaterials:boolean;allowWeb:boolean})=>{
    if(this.locked||this.state.phase!=='ready')return;
    this.patch({actionBusy:true,error:''});
    try{
      const row=await api<Conversation>('/api/conversations','POST',options||{useMaterials:this.current?.use_materials!==false,allowWeb:this.current?.allow_web!==false});
      clearTimeout(this.poll);this.loadId++;
      this.patch({conversations:[row,...this.state.conversations],activeId:row.id,chat:{...emptyChat(),phase:'ready'},draft:'',highlight:null});
      this.prefs.active=row.id;this.persist();
    }catch(error){this.patch({error:errorText(error)});}finally{this.patch({actionBusy:false});}
  };
  send=()=>{
    const text=this.state.draft.trim(),id=this.state.activeId;
    if(!text||!id||this.locked||this.failedMessage||this.state.chat.phase!=='ready')return;
    const clientId=uid(),message:Message={id:clientId,clientId,role:'user',text,createdAt:new Date().toISOString(),pending:true};
    this.prefs.outbox[id]={clientId,content:text};this.prefs.drafts[id]='';this.persist();
    this.patch({draft:'',highlight:null});this.chat({messages:[...this.state.chat.messages,message]});void this.generate(message,id);
  };
  retry=()=>{const message=this.failedMessage;if(message&&this.state.activeId&&!this.locked)void this.generate(message,this.state.activeId);};
  private async generate(user:Message,id:string){
    const assistant:Message={id:uid(),role:'assistant',text:'',createdAt:new Date().toISOString()};
    this.controller=new AbortController();const controller=this.controller;let done=false;
    this.patch({busy:true,status:'正在想一想…',error:''});this.chat({messages:[...this.state.chat.messages,assistant],error:''});
    const update=()=>this.chat({messages:this.state.chat.messages.map(m=>m===assistant||m.id===assistant.id?{...assistant}:m)});
    try{
      const response=await fetch('/api/chat',{method:'POST',headers:requestHeaders,body:JSON.stringify({conversation_id:id,client_message_id:user.clientId||user.id,content:user.text}),signal:controller.signal});
      if(!response.ok){const failure=await response.json().catch(()=>({}));throw new Error(failure.error||'这次没有接上，请重试。');}
      if(!response.body)throw new Error('回复未能读取，请重试。');
      await readEvents(response.body,({event,data})=>{
        if(event==='accepted'){this.generation=String(data.request_id);user.id=String(data.user_message_id);user.pending=false;delete this.prefs.outbox[id];this.persist();}
        if(event==='context'){assistant.retrieval=data.retrieval as Retrieval;this.generation=String(data.request_id);update();}
        if(event==='status'&&typeof data.text==='string')this.patch({status:data.text});
        if(event==='delta'&&typeof data.text==='string'){assistant.text+=data.text;update();}
        if(event==='done'){assistant.stats=data as Stats;done=true;delete this.prefs.outbox[id];this.persist();update();}
        if(event==='error')throw new Error(typeof data.error==='string'?data.error:'回复未完成，请重试。');
      });
      if(!done)throw new Error('回复没有完整接收，请重试。');
    }catch(error){
      this.chat({messages:this.state.chat.messages.filter(m=>m.id!==assistant.id),error:controller.signal.aborted?'已停止回复。可以重试这句话。':errorText(error)});
    }finally{
      const previousError=this.state.chat.error;
      this.controller=null;this.generation=null;this.patch({busy:false,status:''});
      await Promise.all([this.loadChat(id),this.loadMemories()]);
      if(previousError&&this.failedMessage)this.chat({error:previousError});
    }
  }
  stop=async()=>{
    const generation=this.generation||this.state.chat.remoteGeneration;this.controller?.abort();
    if(generation)try{await api('/api/generations/'+generation+'/stop','POST',{});}catch(error){this.patch({error:errorText(error)});}
    if(this.state.chat.remoteGeneration)await this.loadChat();
  };
  loadMemories=async()=>{
    const epoch=this.identityEpoch;
    this.patch({memories:{...this.state.memories,phase:'loading',error:''}});
    try{const result=await api<Memories>('/api/memories');if(epoch!==this.identityEpoch)return;if(!Array.isArray(result.items))throw new Error('记忆未能读取，请重试。');this.patch({memories:{...result,phase:'ready',error:''}});}
    catch(error){if(epoch===this.identityEpoch)this.patch({memories:{...this.state.memories,phase:'error',error:errorText(error)}});}
  };
  remember=async(message:Message)=>{
    if(this.locked||message.pending)return;
    try{const row=await api<{status:string}>('/api/memories','POST',{source_message_id:message.id,content:message.text});if(row.status==='deleted')throw new Error('这条来源的记忆已删除，不会自动重新保存。');await this.loadMemories();this.notify('记住了。你可以在记忆页查看和修改。');}
    catch(error){this.patch({error:errorText(error)});}
  };
  private async mutation(action:()=>Promise<void>){if(this.locked)throw new Error('请等当前操作完成后再试。');this.patch({actionBusy:true});try{await action();}finally{this.patch({actionBusy:false});}}
  saveMemory=(item:Memory,content:string)=>this.mutation(async()=>{await api('/api/memories/'+item.id,'PATCH',{content,revision:item.revision});await this.loadMemories();this.notify('记忆已更新。');});
  deleteMemory=(item:Memory)=>this.mutation(async()=>{await api('/api/memories/'+item.id,'DELETE');await this.loadMemories();this.notify('这条记忆已删除。');});
  setMemory=(enabled:boolean)=>this.mutation(async()=>{await api('/api/memory-settings','PATCH',{enabled});await this.loadMemories();this.notify(enabled?'长期记忆已开启。':'已暂停新增和调用长期记忆。');});
  source=(item:Memory)=>api<Source>('/api/memories/'+item.id+'/source');
  revealSource=async(source:Source)=>{
    if(this.locked)throw new Error('这段回复结束后，就可以回看另一段聊天。');
    this.patch({highlight:null});
    if(this.state.activeId!==source.conversation_id)await this.select(source.conversation_id);
    else await this.loadChat();
    while(!this.state.chat.messages.some(m=>m.id===source.id)&&this.state.chat.olderCursor&&!this.state.chat.error)await this.loadChat(source.conversation_id,true);
    if(!this.state.chat.messages.some(m=>m.id===source.id))throw new Error('原话已显示，聊天位置暂未找到。');
    this.patch({page:'chat',highlight:source.id});
  };
  legacySessions=():LegacySession[]=>{
    if(this.state.auth.kind==='account')return [];
    try{const legacy=JSON.parse(localStorage.getItem('xufei-live-mvp-v1'+(qa?'-qa':''))||'{}');return Array.isArray(legacy.sessions)?legacy.sessions.filter((s:LegacySession)=>Array.isArray(s.messages)&&s.messages.length&&!this.state.conversations.some(c=>c.legacy_import_id===s.id)):[];}catch{return [];}
  };
  importLegacy=async()=>{
    if(this.locked)return;this.patch({actionBusy:true});
    try{for(const old of this.legacySessions())await api('/api/import-legacy','POST',old);await this.bootstrap();this.notify('旧聊天已导入，浏览器原记录仍保留。');}
    finally{this.patch({actionBusy:false});}
  };
  exportConversation=async()=>{
    const conv=this.current;if(!conv)return;const messages:MessageRow[]=[];let cursor:string|null=null;
    do{const page:MessagePage=await api('/api/conversations/'+conv.id+'/messages'+(cursor?'?before='+cursor:''));messages.unshift(...page.messages);cursor=page.older_cursor;}while(cursor);
    const data={title:conv.title,exported_at:new Date().toISOString(),messages:messages.map(m=>({role:m.role,text:m.content,created_at:m.created_at,imported_time:m.meta?.original_time||null}))};
    const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json;charset=utf-8'}),url=URL.createObjectURL(blob),link=document.createElement('a');
    link.href=url;link.download='许飞朋友-聊天记录-'+new Date().toISOString().slice(0,10)+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);this.notify('聊天记录已导出。');
  };
}
export const store=new FriendStore();
