import {useEffect,useState} from 'react';
import {api,errorText} from './api';
import {store} from './store';
import {ErrorNotice} from './ui';
type Config={configured:boolean;model:string;expires_at:string|null};
export function ModelSettings({locked,secure,active,revision}:{locked:boolean;secure:boolean;active:boolean;revision?:string}){
  const [config,setConfig]=useState<Config|null>(null),[key,setKey]=useState(''),[model,setModel]=useState('deepseek-flash');
  const [pending,setPending]=useState(false),[error,setError]=useState('');
  useEffect(()=>{if(!active){setKey('');return;}let live=true;void api<Config>('/api/model-config').then(value=>{if(live){setConfig(value);setModel(value.model);}}).catch(e=>{if(live)setError(errorText(e));});return()=>{live=false;};},[active,revision]);
  const update=async(clear=false)=>{
    setPending(true);setError('');
    try{const value=await api<Config>('/api/model-config',clear?'DELETE':'PUT',clear?undefined:{api_key:key,model});setKey('');setConfig(value);await store.refreshModelMode();store.notify(clear?'API key已清除。':'已启用自己的API，下一条消息开始生效。');}
    catch(e){setKey('');setError(errorText(e));}finally{setPending(false);}
  };
  return <section className="settings-group" aria-label="模型 API"><h2>模型 API</h2><div className="settings-card">
    <p className="setting-note" role="status">{config?.configured?'已启用自己的 DeepSeek API':'尚未设置自己的 API key'}</p>
    <p className="setting-note">消息、必要历史和记忆会发送到 DeepSeek，费用由你的 API 账户承担。密钥只临时保留在服务内存，不写入数据库或浏览器存储，8小时后、退出登录或服务重启后需重新填写。请只在自己运行或信任的服务中填写。</p>
    {!secure?<p className="soft-note">请使用本机或 HTTPS 入口设置密钥。</p>:<form className="account-form" onSubmit={event=>{event.preventDefault();void update();}}>
      <label>DeepSeek API key<input type="password" name="model-api-key" autoComplete="off" autoCapitalize="none" spellCheck={false} value={key} onChange={event=>setKey(event.target.value)} placeholder={config?.configured?'填写新key以替换':'填写你自己的API key'} required maxLength={512} disabled={locked||pending}/></label>
      <label>模型名称<input value={model} onChange={event=>setModel(event.target.value)} autoComplete="off" spellCheck={false} required maxLength={80} disabled={locked||pending}/></label>
      <div className="account-actions"><button className="primary-button" disabled={locked||pending||!config}>{pending?'正在处理…':'保存并启用自己的 API'}</button><button type="button" className="secondary-button" disabled={locked||pending||!config?.configured} onClick={()=>void update(true)}>清除 API key</button></div>
      {config?.expires_at&&<p className="setting-note">临时有效至 {new Date(config.expires_at).toLocaleString()}。保存不会发起付费测试。</p>}
    </form>}{error&&<ErrorNotice message={error}/>}
  </div></section>;
}
