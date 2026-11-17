import {readFile,writeFile,mkdir,rename,appendFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {createShareGateway,newShareState,validateShareState} from '../mvp/share-gateway.mjs';
import {tunnelOrigin} from '../mvp/share-tunnel.mjs';
import {startShareHeartbeat} from '../mvp/share-heartbeat.mjs';
import {createEntryPublisher} from '../mvp/share-entry-publisher.mjs';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url))),privateDir=path.join(root,'runtime/private');
const configPath=path.join(privateDir,'friend-share-state.json'),infoPath=path.join(privateDir,'friend-share-link.json');
await mkdir(privateDir,{recursive:true});
const health=await fetch('http://127.0.0.1:4174/api/health',{signal:AbortSignal.timeout(5000)});if(!health.ok)throw new Error('请先启动本机聊天服务');
let state;try{state=JSON.parse(await readFile(configPath,'utf8'));validateShareState(state);}catch(error){if(error.code!=='ENOENT')throw error;state=newShareState();}
if(state.inviteExpires<=Date.now())throw new Error('邀请已到期，请先归档并移走runtime/private/friend-share-state.json，再开启新一轮内测。');
const persist=async value=>{await writeFile(configPath+'.tmp',JSON.stringify(value,null,2));await rename(configPath+'.tmp',configPath);};await persist(state);
let entryConfig=null,publishEntry=null;try{entryConfig=JSON.parse(await readFile(path.join(privateDir,'friend-entry-config.json'),'utf8'));publishEntry=createEntryPublisher(entryConfig);}catch(error){if(error.code!=='ENOENT')throw error;}
let origin=null,stopping=false,tunnel=null,startup=null,retryTimer=null,attempt=0,heartbeatFailures=0;
let information={active:false,url:null,origin:null,gateway_pid:process.pid,tunnel_pid:null,temporary:true};
let infoWrites=Promise.resolve();
const writeInfo=()=>{const body=JSON.stringify(information,null,2);infoWrites=infoWrites.catch(()=>{}).then(()=>writeFile(infoPath,body));return infoWrites;};
const gateway=createShareGateway({state,origin:()=>origin,persist,observe:event=>{void appendFile(path.join(privateDir,'friend-share-requests.jsonl'),JSON.stringify(event)+'\n').catch(()=>{});}});
await new Promise((resolve,reject)=>{gateway.once('error',reject);gateway.listen(4180,'127.0.0.1',resolve);});
const args=['-F','none','-T','-o','BatchMode=yes','-o','IdentitiesOnly=yes','-o','IdentityAgent=none','-o','PreferredAuthentications=none','-o','StrictHostKeyChecking=accept-new','-o',`UserKnownHostsFile=${path.join(privateDir,'share-known-hosts')}`,'-o','ExitOnForwardFailure=yes','-o','ConnectTimeout=15','-o','ServerAliveInterval=30','-o','ServerAliveCountMax=3','-R','80:127.0.0.1:4180','nokey@localhost.run'];
const heartbeat=startShareHeartbeat({getOrigin:()=>origin,onResult:async result=>{
  await writeFile(path.join(privateDir,'friend-share-heartbeat.json'),JSON.stringify(result,null,2));
  heartbeatFailures=result.ok?0:heartbeatFailures+1;
  if(result.ok)information.last_heartbeat_at=result.at;
  if(result.ok&&publishEntry&&result.origin===origin){try{await publishEntry(origin);information.entry_ready=true;await writeInfo();}catch{information.entry_ready=false;console.error('固定入口后端地址更新失败；将随下次保活重试。');await writeInfo();}}
  console.log(JSON.stringify({heartbeat:result.ok?'ok':'failed',at:result.at}));
  if(!result.ok&&heartbeatFailures>=2){console.error('公网HTTP连续两次不可达，重建隧道。');tunnel?.kill();}
}});
function connect(){
  if(stopping)return;
  const child=spawn('C:/Windows/System32/OpenSSH/ssh.exe',args,{windowsHide:true,stdio:['ignore','pipe','pipe']});tunnel=child;
  let buffer='',announced=false;
  information={...information,active:false,tunnel_pid:child.pid,reconnect_attempt:attempt};void writeInfo().catch(()=>stop(1));
  startup=setTimeout(()=>{if(!announced&&tunnel===child){console.error('公网隧道45秒内未建立，准备重试。');child.kill();}},45000);
  const received=async chunk=>{
    await appendFile(path.join(privateDir,'friend-share-tunnel.log'),chunk);
    if(stopping||tunnel!==child)return;buffer=(buffer+chunk.toString()).slice(-20000);
    const detected=tunnelOrigin(buffer);
    if(!detected||detected===origin)return;announced=true;origin=detected;clearTimeout(startup);attempt=0;heartbeatFailures=0;
    information={active:true,url:(entryConfig?.origin||origin)+'/invite/'+state.invite,origin:entryConfig?.origin||origin,backend_origin:origin,entry_ready:!publishEntry,expires_at:new Date(state.inviteExpires).toISOString(),gateway_pid:process.pid,tunnel_pid:child.pid,temporary:!entryConfig,requires_computer_online:true,heartbeat_interval_seconds:60,limits:{guests:20,per_guest_daily:30,total_daily:200}};
    try{await writeInfo();console.log(JSON.stringify(information));await heartbeat.probe();}catch{console.error('未能保存分享入口。');stop(1);}
  };
  child.stdout.on('data',chunk=>{void received(chunk).catch(()=>stop(1));});child.stderr.on('data',chunk=>{void received(chunk).catch(()=>stop(1));});
  const disconnected=()=>{
    if(stopping||tunnel!==child)return;clearTimeout(startup);tunnel=null;origin=null;information.active=false;information.disconnected_at=new Date().toISOString();void writeInfo().catch(()=>{});
    attempt++;const delay=Math.min(60000,1000*2**Math.min(attempt,6));
    console.error('公网隧道断开，将在'+delay+'ms后重连；临时域名可能变化。');retryTimer=setTimeout(connect,delay);
  };
  child.once('error',disconnected);child.once('exit',disconnected);
}
function stop(code=0){if(stopping)return;stopping=true;origin=null;information.active=false;clearTimeout(startup);clearTimeout(retryTimer);heartbeat.stop();tunnel?.kill();void writeInfo();gateway.close();gateway.closeAllConnections();process.exitCode=code;}
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>stop());
connect();
