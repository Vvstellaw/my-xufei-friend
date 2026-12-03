import {spawn} from 'node:child_process';
import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createShareGateway,newShareState,validateShareState} from '../mvp/share-gateway.mjs';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url))),base='http://127.0.0.1:4174';
const origin=process.env.PUBLIC_ORIGIN,domain=process.env.FRIEND_DOMAIN;
if(!origin||!domain||new URL(origin).origin!==origin||new URL(origin).protocol!=='https:'||new URL(origin).hostname!==domain||domain.endsWith('.example.com'))throw new Error('请配置自己的FRIEND_DOMAIN及匹配的HTTPS PUBLIC_ORIGIN');
if(!process.env.DEEPSEEK_API_KEY||process.env.DEEPSEEK_API_KEY==='replace_with_your_key')throw new Error('缺少模型密钥');
const positive=(key,fallback)=>{const v=Number(process.env[key]||fallback);if(!Number.isSafeInteger(v)||v<1)throw new Error('Invalid limit: '+key);return v;};
const limits={guests:positive('FRIEND_MAX_GUESTS',20),perGuest:positive('FRIEND_DAILY_PER_USER',30),total:positive('FRIEND_DAILY_TOTAL',200)};
const directory=path.join(root,'runtime/private');await mkdir(directory,{recursive:true});
const stateFile=path.join(directory,'production-share-state.json');let state;
try{state=JSON.parse(await readFile(stateFile,'utf8'));validateShareState(state);}catch(error){if(error.code!=='ENOENT')throw error;state=newShareState();}
const persist=async value=>{await writeFile(stateFile+'.tmp',JSON.stringify(value),{mode:0o600});await rename(stateFile+'.tmp',stateFile);};await persist(state);
await writeFile(path.join(directory,'production-invite.json'),JSON.stringify({url:origin+'/invite/'+state.invite,expires_at:new Date(state.inviteExpires).toISOString(),limits},null,2),{mode:0o600});
let stopping=false,gateway,watchdog,bad=0,checking=false;
const child=spawn(process.execPath,['mvp/server.mjs','--private'],{cwd:root,stdio:'inherit',windowsHide:true,env:{...process.env,PHONE_HOST:'',MVP_PORT:'4174'}});
async function stop(code){
  if(stopping)return;stopping=true;clearInterval(watchdog);gateway?.close();child.kill('SIGTERM');
  const deadline=setTimeout(()=>{child.kill('SIGKILL');process.exit(code);},40000);deadline.unref();
  child.once('exit',()=>process.exit(code));
}
child.on('error',()=>{console.error('Backend start failed');process.exit(1);});
child.on('exit',code=>{if(!stopping){gateway?.close();process.exit(code||1);}});
for(const s of ['SIGINT','SIGTERM'])process.on(s,()=>{void stop(0);});
for(let attempt=0;attempt<90;attempt++){
  if(stopping)break;
  const ready=await fetch(base+'/api/health',{signal:AbortSignal.timeout(2000)}).then(r=>r.ok).catch(()=>false);
  if(ready){gateway=createShareGateway({state,origin:()=>origin,upstream:base,persist,limits});await new Promise((resolve,reject)=>{gateway.once('error',reject);gateway.listen(4180,'0.0.0.0',resolve);});break;}
  await new Promise(resolve=>setTimeout(resolve,1000));
}
if(!gateway){console.error('Backend readiness timed out');await stop(1);}
else{
  console.log('HTTPS gateway ready; invite stored in private runtime file.');
  watchdog=setInterval(async()=>{if(checking||stopping)return;checking=true;try{const ok=await fetch(base+'/api/health',{signal:AbortSignal.timeout(5000)}).then(r=>r.ok).catch(()=>false);bad=ok?0:bad+1;if(bad>=3){console.error('Backend unhealthy; restarting application container');await stop(1);}}finally{checking=false;}},30000);
}
