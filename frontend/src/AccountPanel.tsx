import {useState} from 'react';
import {store} from './store';
import {errorText} from './api';
import {Modal,ErrorNotice} from './ui';
import type {AuthInfo} from './types';
export function AccountPanel({auth,canAuthenticate,locked}:{auth:AuthInfo;canAuthenticate:boolean;locked:boolean}){
  const [mode,setMode]=useState<'login'|'register'|'password'|null>(null),[username,setUsername]=useState(''),[password,setPassword]=useState(''),[nextPassword,setNextPassword]=useState('');
  const [adopt,setAdopt]=useState(false),[pending,setPending]=useState(false),[error,setError]=useState('');
  const close=()=>{if(pending)return;setMode(null);setPassword('');setNextPassword('');setError('');};
  const open=(value:'login'|'register'|'password')=>{setMode(value);setAdopt(value==='register');setPassword('');setNextPassword('');setError('');};
  const submit=async()=>{
    if(!mode)return;setPending(true);setError('');
    try{if(mode==='password')await store.changePassword(password,nextPassword);else await store.authenticate(mode,{username,password,adoptGuest:adopt});setMode(null);setPassword('');setNextPassword('');}
    catch(e){setError(errorText(e));}finally{setPending(false);}
  };
  return <section className="settings-group account-panel" aria-label="账号">
    <div className="identity-card"><span className="identity-avatar" aria-hidden="true">我</span><div><h2>{auth.kind==='account'?auth.username:'游客试用'}</h2><p>{auth.kind==='account'?'聊天和记忆保存在这个账号下。':'先聊一聊，注册后可以接着保存。'}</p></div><span className="status-badge">{auth.kind==='account'?'已登录':'游客'}</span></div>
    <p className="settings-caption">{auth.kind==='account'?'换设备后登录同一账号，即可接续已保存的聊天和记忆。':'游客按当前浏览器区分。注册或登录后，才能长期找回自己的记录。'}</p>
    {!canAuthenticate?<p className="soft-note small">请使用HTTPS入口登录账号；当前HTTP手机入口仅支持游客试用。</p>:<div className="account-actions">{auth.kind==='account'?<><button className="secondary-button" disabled={locked||pending} onClick={()=>open('password')}>修改密码</button><button className="text-button" disabled={locked||pending} onClick={()=>{setPending(true);setError('');void store.logout().catch(e=>setError(errorText(e))).finally(()=>setPending(false));}}>退出登录</button></>:<><button className="primary-button" disabled={locked||pending} onClick={()=>open('register')}>注册账号</button><button className="secondary-button" disabled={locked||pending} onClick={()=>open('login')}>登录已有账号</button></>}</div>}
    {error&&!mode&&<ErrorNotice message={error}/>}
    {mode&&<Modal title={mode==='register'?'注册账号':mode==='login'?'登录账号':'修改密码'} onClose={close}>
      <form className="account-form" onSubmit={event=>{event.preventDefault();void submit();}}>
        {mode!=='password'&&<label>用户名<input name="username" value={username} onChange={e=>setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" required autoFocus disabled={pending}/></label>}
        <label>{mode==='password'?'当前密码':'密码'}<input name="password" type="password" value={password} onChange={e=>setPassword(e.target.value)} autoComplete={mode==='register'?'new-password':'current-password'} required disabled={pending}/></label>
        {mode==='password'&&<label>新密码<input name="new-password" type="password" value={nextPassword} onChange={e=>setNextPassword(e.target.value)} autoComplete="new-password" required disabled={pending}/></label>}
        {mode!=='password'&&<label className="account-adopt"><input type="checkbox" checked={adopt} onChange={e=>setAdopt(e.target.checked)} disabled={pending}/><span>把当前游客试聊的已保存记录和记忆带入账号</span></label>}
        <p className="muted small">{mode==='register'?'不需要手机或邮箱验证。暂不支持自助找回密码，请保管好用户名和密码。':mode==='login'?'默认只恢复该账号原有记录；勾选后才转入当前游客试聊。':'修改后，其他设备的旧登录会话将失效。'}</p>
        {error&&<ErrorNotice message={error}/>}
        <div className="dialog-actions"><button type="button" className="secondary-button" disabled={pending} onClick={close}>取消</button><button className="primary-button" disabled={pending}>{pending?'正在处理…':mode==='register'?'注册并继续':mode==='login'?'登录':'保存新密码'}</button></div>
      </form>
    </Modal>}
  </section>;
}
