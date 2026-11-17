import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
const root=new URL('../',import.meta.url),read=async name=>JSON.parse((await readFile(new URL(name,root),'utf8')).replace(/^\uFEFF/,''));
const initial=await read('runtime/private/friend-share-link.json');assert(initial.active,'分享入口未在线');
const before=await read('tmp/share-reconnect-before.json');
assert.equal(initial.gateway_pid,before.gateway_pid,'网关应在断线时保持运行');assert.notEqual(initial.tunnel_pid,before.tunnel_pid,'SSH应已重新建立');
const started=Date.now(),duration=11*60000,heartbeats=new Set();let checks=0,lastMinute=-1;
console.log(JSON.stringify({check:'11-minute HTTP keepalive soak',origin:initial.origin,reconnect_verified:true,model_api_calls:0}));
while(Date.now()-started<duration){
  const info=await read('runtime/private/friend-share-link.json'),heartbeat=await read('runtime/private/friend-share-heartbeat.json');
  assert(info.active,'隧道离线');assert.equal(info.origin,initial.origin,'本次保活检查中域名发生变化');
  assert.equal(heartbeat.ok,true,'公网保活失败');assert(Date.now()-Date.parse(heartbeat.at)<95000,'保活已过期');
  heartbeats.add(heartbeat.at);checks++;
  const minute=Math.floor((Date.now()-started)/60000);if(minute!==lastMinute){lastMinute=minute;console.log(JSON.stringify({elapsed_minutes:minute,heartbeat_samples:heartbeats.size,online:true}));}
  await new Promise(resolve=>setTimeout(resolve,Math.min(15000,duration-(Date.now()-started))));
}
const response=await fetch(initial.origin+'/_share/live',{signal:AbortSignal.timeout(15000)});assert.equal(response.status,200);assert.equal((await response.json()).service,'xufei-friend-share');
const record={checked_at:new Date().toISOString(),origin:initial.origin,forced_ssh_disconnect_recovered:true,gateway_survived:true,same_origin_for_ms:Date.now()-started,heartbeat_samples:heartbeats.size,checks,final_public_http_status:200,model_api_calls:0,permanent_url_guaranteed:false};
assert(heartbeats.size>=10,'不足10个不同的保活回包');
const localDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const dir=new URL(`docs/verification/${localDate}/`,root);await mkdir(dir,{recursive:true});await writeFile(new URL('朋友隧道保活与恢复.json',dir),JSON.stringify(record,null,2));console.log(JSON.stringify(record));
