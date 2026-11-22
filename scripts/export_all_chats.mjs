import {readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {openChatStore} from '../mvp/storage/chat-store.mjs';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const directory=path.resolve(process.argv[2]||path.join(root,'runtime/private/chat-db'));
const output=path.join(root,'runtime/private/exports','all-spaces-'+new Date().toISOString().replace(/[:.]/g,'-'));
await mkdir(output,{recursive:true});
const store=await openChatStore({directory,beforeMigration:async(db,version)=>{await mkdir(path.join(root,'runtime/backups'),{recursive:true});await writeFile(path.join(root,'runtime/backups','pre-audit-migration-'+version+'-'+Date.now()+'.tar'),Buffer.from(await(await db.dumpDataDir('none')).arrayBuffer()));}});
try{
  const report=await store.data.audit();report.database=path.relative(root,directory);report.identity_note='全部空间不等于真实人数，包含QA和开发测试。未知匿名空间不能推断姓名；本报告只覆盖所选数据库，未发送或未落盘内容无法恢复。';
  await writeFile(path.join(output,'完整记录.json'),JSON.stringify(report,null,2));
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const time=v=>new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',dateStyle:'medium',timeStyle:'medium'}).format(new Date(v));
  const html='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'"><title>全库对话审阅</title><style>body{font:16px/1.9 system-ui;background:#f7f5ef;color:#263e35}main{max-width:900px;margin:30px auto;padding:20px}details{background:white;padding:18px;margin:16px 0}article{white-space:pre-wrap;overflow-wrap:anywhere;border-top:1px solid #ddd;padding:15px 0}small{color:#666}</style><main><h1>全库对话审阅</h1><p>'+esc(report.identity_note)+'</p><p>数据库：'+esc(report.database)+'</p>'+report.spaces.filter(s=>s.messages.length).map(s=>'<h2>'+esc(s.label)+(s.account?.space==='qa'?'（QA）':'')+'</h2>'+s.conversations.map(c=>'<details open><summary>'+esc(c.title)+'</summary>'+s.messages.filter(m=>m.conversation_id===c.id).map(m=>'<article><small>'+esc(m.role)+' · '+esc(time(m.created_at))+'</small><br>'+esc(m.content)+'</article>').join('')+'</details>').join('')).join('')+'</main></html>';
  await writeFile(path.join(output,'完整浏览.html'),html);
  const summary={database:report.database,spaces:report.spaces.length,nonempty_spaces:report.spaces.filter(s=>s.messages.length).length,messages:report.spaces.reduce((n,s)=>n+s.messages.length,0),beijing_hours:report.beijing_hours,output};
  await writeFile(path.join(output,'范围与时间.json'),JSON.stringify(summary,null,2));console.log(JSON.stringify(summary));
}finally{await store.close();}
