import {useState} from 'react';
import {store} from './store';
import {api,errorText} from './api';
import {Modal,ErrorNotice} from './ui';
import type {AuthInfo} from './types';
export function AccountPanel({auth,canAuthenticate,locked}:{auth:AuthInfo;canAuthenticate:boolean;locked:boolean}){
  type Mode='login'|'register'|'password'|'recovery'|'recover'|'delete';
  const [mode,setMode]=useState<Mode|null>(null),[username,setUsername]=useState(''),[password,setPassword]=useState(''),[nextPassword,setNextPassword]=useState(''),[recovery,setRecovery]=useState(''),[issued,setIssued]=useState('');
  const [adopt,setAdopt]=useState(false),[pending,setPending]=useState(false),[error,setError]=useState('');
  const close=()=>{if(pending)return;setMode(null);setPassword('');setNextPassword('');setRecovery('');setIssued('');setError('');};
  const open=(value:Mode)=>{setMode(value);setAdopt(value==='register');setPassword('');setNextPassword('');setRecovery('');setIssued('');setUsername('');setError('');};
  const submit=async()=>{
    if(!mode)return;setPending(true);setError('');
    try{
      if(mode==='recovery'){const result=await api<{recovery_code:string}>('/api/auth/recovery-code','POST',{password});setIssued(result.recovery_code);setPassword('');return;}
      if(mode==='recover'){await api('/api/auth/recover','POST',{username,recoveryCode:recovery,newPassword:nextPassword});store.notify('密码已重设，请重新登录并生成新的恢复码。');open('login');return;}
      if(mode==='delete')await store.deleteAccount(password,username);
      else if(mode==='password')await store.changePassword(password,nextPassword);
      else await store.authenticate(mode,{username,password,adoptGuest:adopt});
      setMode(null);setPassword('');setNextPassword('');setRecovery('');
    }
    catch(e){setError(errorText(e));}finally{setPending(false);}
  };
  return <section className="settings-group account-panel" aria-label="账号">
    <div className="identity-card"><span className="identity-avatar" aria-hidden="true">我</span><div><h2>{auth.kind==='account'?auth.username:'游客试用'}</h2><p>{auth.kind==='account'?'聊天和记忆保存在这个账号下。':'先聊一聊，注册后可以接着保存。'}</p></div><span className="status-badge">{auth.kind==='account'?'已登录':'游客'}</span></div>
    <p className="settings-caption">{auth.kind==='account'?'换设备后登录同一账号，即可接续已保存的聊天和记忆。':'游客按当前浏览器区分。注册或登录后，才能长期找回自己的记录。'}</p>
    {!canAuthenticate?<p className="soft-note small">请使用HTTPS入口登录账号；当前HTTP手机入口仅支持游客试用。</p>:<div className="account-actions">{auth.kind==='account'?<><button className="secondary-button" disabled={locked||pending} onClick={()=>open('password')}>修改密码</button><button className="secondary-button" disabled={locked||pending} onClick={()=>open('recovery')}>生成恢复码</button><button className="text-button" disabled={locked||pending} onClick={()=>{setPending(true);setError('');void store.logout().catch(e=>setError(errorText(e))).finally(()=>setPending(false));}}>退出登录</button><button className="text-button" disabled={locked||pending} onClick={()=>open('delete')}>注销账号</button></>:<><button className="primary-button" disabled={locked||pending} onClick={()=>open('register')}>注册账号</button><button className="secondary-button" disabled={locked||pending} onClick={()=>open('login')}>登录已有账号</button><button className="text-button" disabled={locked||pending} onClick={()=>open('recover')}>忘记密码</button></>}</div>}
    {error&&!mode&&<ErrorNotice message={error}/>}
    {mode&&<Modal title={{register:'注册账号',login:'登录账号',password:'修改密码',recovery:'账号恢复码',recover:'用恢复码找回',delete:'注销账号'}[mode]} onClose={close}>
      {issued?<div className="account-form"><p>请离线保存这份恢复码，关闭后无法再次查看。它可以重设密码，不要发给他人。再次生成会废止旧码。</p><label>恢复码<textarea aria-label="恢复码" readOnly value={issued} onFocus={e=>e.target.select()} rows={4}/></label><button className="primary-button" onClick={close}>我已保存，关闭</button></div>:
      <form className="account-form" onSubmit={event=>{event.preventDefault();void submit();}}>
        {['login','register','recover','delete'].includes(mode)&&<label>{mode==='delete'?`输入用户名「${auth.username}」确认`:'用户名'}<input name="username" value={username} onChange={e=>setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" required autoFocus disabled={pending}/></label>}
        {mode!=='recover'&&<label>{mode==='password'?'当前密码':'密码'}<input name="password" type="password" value={password} onChange={e=>setPassword(e.target.value)} autoComplete={mode==='register'?'new-password':'current-password'} required disabled={pending}/></label>}
        {mode==='recover'&&<label>恢复码<input name="recovery-code" value={recovery} onChange={e=>setRecovery(e.target.value)} autoComplete="off" required disabled={pending}/></label>}
        {(mode==='password'||mode==='recover')&&<label>新密码<input name="new-password" type="password" value={nextPassword} onChange={e=>setNextPassword(e.target.value)} autoComplete="new-password" required disabled={pending}/></label>}
        {(mode==='login'||mode==='register')&&<label className="account-adopt"><input type="checkbox" checked={adopt} onChange={e=>setAdopt(e.target.checked)} disabled={pending}/><span>把当前游客试聊的已保存记录和记忆带入账号</span></label>}
        <p className="muted small">{{register:'不需要手机或邮箱验证。注册后请生成恢复码并离线保存。',login:'默认只恢复该账号原有记录；勾选后才转入当前游客试聊。',password:'修改后，其他设备旧登录与旧恢复码失效，请重新生成恢复码。',recovery:'验证密码后显示一次。新码会废止旧码，服务不会保存恢复码原文。',recover:'需要先前保存的恢复码；使用后该码和全部旧登录失效，不会自动登录。',delete:'这会永久删除在线库里的账号、全部聊天和记忆，撤销所有登录。请先导出记录。备份副本不会立即抹除，处理方式见数据说明。'}[mode]}</p>
        {error&&<ErrorNotice message={error}/>}
        <div className="dialog-actions"><button type="button" className="secondary-button" disabled={pending} onClick={close}>取消</button><button className="primary-button" disabled={pending}>{pending?'正在处理…':{register:'注册并继续',login:'登录',password:'保存新密码',recovery:'生成并显示',recover:'重设密码',delete:'确认注销并删除'}[mode]}</button></div>
      </form>}
    </Modal>}
  </section>;
}
