import {PGlite} from '@electric-sql/pglite';
import {mkdir,readFile,writeFile,open,unlink} from 'node:fs/promises';
import {randomUUID,createHash} from 'node:crypto';
import path from 'node:path';
import {memoryRepository} from './memory-store.mjs';
import {accountRepository} from './account-store.mjs';
import {dataRepository} from './data-store.mjs';

export function problem(status,message){return Object.assign(new Error(message),{status});}
export const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const hash=value=>createHash('sha256').update(value).digest('hex');
const first=async(db,sql,params=[]) => (await db.query(sql,params)).rows[0];

async function lockDirectory(directory){
  await mkdir(path.dirname(directory),{recursive:true});
  const lock=directory+'.lock',token=randomUUID();
  for(let attempt=0;attempt<2;attempt++){
    try{
      const file=await open(lock,'wx');await file.writeFile(JSON.stringify({pid:process.pid,token}));await file.close();
      return async()=>{try{if(JSON.parse(await readFile(lock,'utf8')).token===token)await unlink(lock);}catch(error){if(error.code!=='ENOENT')throw error;}};
    }catch(error){
      if(error.code!=='EEXIST')throw error;
      const prior=JSON.parse(await readFile(lock,'utf8'));
      let alive=true;try{process.kill(prior.pid,0);}catch(e){if(e.code==='ESRCH')alive=false;}
      if(alive)throw new Error('聊天数据库已由另一服务打开，请先关闭旧服务。');
      await unlink(lock);
    }
  }
  throw new Error('无法取得聊天数据库锁');
}

export async function openChatStore({directory,restoreBlob,beforeAccountMigration,beforeMigration,authClock=Date.now}={}){
  const release=await lockDirectory(directory);
  let db;
  try{
    db=await PGlite.create(directory,restoreBlob?{loadDataDir:restoreBlob}:{});
    await db.exec(await readFile(new URL('./001_chat.sql',import.meta.url),'utf8'));
    await db.exec(await readFile(new URL('./002_memory.sql',import.meta.url),'utf8'));
    for(const [version,file] of [[3,'003_accounts.sql'],[4,'004_recovery.sql']])if(!await first(db,'SELECT version FROM schema_migrations WHERE version=$1',[version])){
      if(beforeMigration)await beforeMigration(db,version);
      else if(version===3&&beforeAccountMigration)await beforeAccountMigration(db);
      const sql=await readFile(new URL('./'+file,import.meta.url),'utf8');
      await db.transaction(tx=>tx.exec(sql));
    }
    await db.query("UPDATE generations SET status='interrupted',error_code='server_restarted',finished_at=now() WHERE status='running'");
  }catch(error){await db?.close();await release();throw error;}
  const owned=async(tx,user,conversation)=>{
    if(!uuid(conversation))throw problem(400,'会话编号不正确');
    const row=await first(tx,'SELECT * FROM conversations WHERE id=$1 AND user_id=$2',[conversation,user]);
    if(!row)throw problem(404,'对话不存在或不属于当前身份');return row;
  };
  return {
    kind:'pglite-postgresql-local',directory,
    memory:memoryRepository(db),
    accounts:accountRepository(db,{clock:authClock}),
    data:dataRepository(db),
    async identity(token){
      if(!/^[a-f0-9]{64}$/.test(token))throw problem(400,'本地身份格式不正确');
      const row=await first(db,'INSERT INTO users(id,token_hash) VALUES($1,$2) ON CONFLICT(token_hash) DO UPDATE SET token_hash=excluded.token_hash RETURNING id',[randomUUID(),hash(token)]);
      return row.id;
    },
    async createConversation(user,{useMaterials=true,allowWeb=true}={}){
      if(typeof useMaterials!=='boolean'||typeof allowWeb!=='boolean')throw problem(400,'资料选项格式不正确');
      return first(db,'INSERT INTO conversations(id,user_id,use_materials,allow_web) VALUES($1,$2,$3,$4) RETURNING *',[randomUUID(),user,useMaterials,allowWeb]);
    },
    async listConversations(user){return (await db.query('SELECT * FROM conversations WHERE user_id=$1 ORDER BY updated_at DESC,id',[user])).rows;},
    async generation(user,id){
      if(!uuid(id))throw problem(400,'生成编号不正确');
      const row=await first(db,'SELECT g.* FROM generations g JOIN conversations c ON c.id=g.conversation_id WHERE g.id=$1 AND c.user_id=$2',[id,user]);
      if(!row)throw problem(404,'生成记录不存在');return row;
    },
    async page(user,conversation,before=null){
      const item=await owned(db,user,conversation);
      if(before!==null&&!/^[0-9]{1,18}$/.test(String(before)))throw problem(400,'分页位置不正确');
      const rows=(await db.query('SELECT * FROM messages WHERE conversation_id=$1 AND ($2::bigint IS NULL OR seq<$2) ORDER BY seq DESC LIMIT 101',[conversation,before])).rows;
      const more=rows.length>100;if(more)rows.pop();rows.reverse();
      const generation=await first(db,'SELECT id,status,user_message_id FROM generations WHERE conversation_id=$1 ORDER BY created_at DESC,attempt DESC LIMIT 1',[conversation]);
      return {conversation:item,messages:rows,older_cursor:more?String(rows[0].seq):null,generation:generation||null};
    },
    async begin(user,conversation,{clientMessageId,content,configVersion,model,recentMessages=13,maxChars=22000}){
      if(!uuid(clientMessageId)||typeof content!=='string'||!content.trim()||content.length>6000)throw problem(400,'消息格式不正确或过长');
      return db.transaction(async tx=>{
        const item=await owned(tx,user,conversation);
        await tx.query('SELECT id FROM conversations WHERE id=$1 FOR UPDATE',[conversation]);
        let message=await first(tx,'SELECT * FROM messages WHERE conversation_id=$1 AND client_message_id=$2',[conversation,clientMessageId]);
        if(message){
          if(message.content!==content)throw problem(409,'同一消息编号不能修改内容');
          const last=await first(tx,'SELECT * FROM generations WHERE user_message_id=$1 ORDER BY attempt DESC LIMIT 1',[message.id]);
          if(last?.status==='complete')return {replay:await first(tx,'SELECT * FROM messages WHERE id=$1',[last.assistant_message_id]),generation:last,conversation:item};
        }
        if(await first(tx,"SELECT id FROM generations WHERE conversation_id=$1 AND status='running'",[conversation]))throw problem(409,'这段对话正在回复，请稍候');
        const tail=await first(tx,'SELECT * FROM messages WHERE conversation_id=$1 ORDER BY seq DESC LIMIT 1',[conversation]);
        if(message&&tail?.id!==message.id)throw problem(409,'只能重试这段对话的最后一条消息');
        if(!message&&tail?.role==='user')throw problem(409,'上一条还未回复，请先重试或新开对话');
        if(!message){
          message=await first(tx,"INSERT INTO messages(id,conversation_id,role,content,client_message_id) VALUES($1,$2,'user',$3,$4) RETURNING *",[randomUUID(),conversation,content,clientMessageId]);
          await tx.query("UPDATE conversations SET title=CASE WHEN title='新的对话' THEN $2 ELSE title END,updated_at=now() WHERE id=$1",[conversation,content.slice(0,24)]);
        }
        const count=await first(tx,'SELECT count(*)::int AS count FROM generations WHERE user_message_id=$1',[message.id]);
        const generation=await first(tx,"INSERT INTO generations(id,conversation_id,user_message_id,attempt,status,config_version,model) VALUES($1,$2,$3,$4,'running',$5,$6) RETURNING *",[randomUUID(),conversation,message.id,count.count+1,configVersion,model]);
        const rows=(await tx.query('SELECT id,seq,role,content FROM messages WHERE conversation_id=$1 ORDER BY seq DESC LIMIT $2',[conversation,recentMessages])).rows.reverse();
        while(rows[0]?.role==='assistant')rows.shift();
        while(rows.length>1&&rows.reduce((n,r)=>n+r.content.length,0)>maxChars){rows.splice(0,2);}
        return {conversation:item,message,generation,history:rows};
      });
    },
    async complete(user,generationId,content,meta){
      if(!content.trim())throw problem(400,'不能保存空回复');
      return db.transaction(async tx=>{
        const gen=await first(tx,'SELECT g.* FROM generations g JOIN conversations c ON c.id=g.conversation_id WHERE g.id=$1 AND c.user_id=$2 FOR UPDATE',[generationId,user]);
        if(!gen||gen.status!=='running')throw problem(409,'这次生成已经结束');
        const assistant=await first(tx,"INSERT INTO messages(id,conversation_id,role,content,meta) VALUES($1,$2,'assistant',$3,$4) RETURNING *",[randomUUID(),gen.conversation_id,content,JSON.stringify(meta)]);
        await tx.query("UPDATE generations SET status='complete',assistant_message_id=$2,finished_at=now() WHERE id=$1",[generationId,assistant.id]);
        await tx.query('UPDATE conversations SET updated_at=now() WHERE id=$1',[gen.conversation_id]);
        return assistant;
      });
    },
    async fail(user,generationId,status='failed'){
      if(!['failed','cancelled'].includes(status))throw problem(400,'生成状态不正确');
      await db.query("UPDATE generations g SET status=$3,error_code=$3,finished_at=now() FROM conversations c WHERE g.id=$1 AND c.id=g.conversation_id AND c.user_id=$2 AND g.status='running'",[generationId,user,status]);
    },
    async importLegacy(user,legacy){
      if(!legacy||!uuid(legacy.id)||!Array.isArray(legacy.messages)||legacy.messages.length>500)throw problem(400,'旧记录格式不正确或过多');
      for(const m of legacy.messages)if(!m||!['user','assistant'].includes(m.role)||typeof m.text!=='string'||m.text.length>6000)throw problem(400,'旧消息格式不正确');
      return db.transaction(async tx=>{
        const prior=await first(tx,'SELECT * FROM conversations WHERE user_id=$1 AND legacy_import_id=$2',[user,legacy.id]);if(prior)return prior;
        const conv=await first(tx,'INSERT INTO conversations(id,user_id,title,use_materials,allow_web,legacy_import_id) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',[randomUUID(),user,legacy.messages.find(m=>m.role==='user')?.text.slice(0,24)||'导入的对话',legacy.useMaterials!==false,legacy.allowWeb!==false,legacy.id]);
        for(const m of legacy.messages){
          if(m.role==='assistant'&&!m.stats)continue;
          if(!m.text.trim())continue;
          const meta={imported:true,original_time:typeof m.time==='string'?m.time.slice(0,20):null};
          if(m.role==='assistant')meta.stats={model:'浏览器历史导入',total_ms:0,cited_ids:[],invalid_ids:[]};
          await tx.query('INSERT INTO messages(id,conversation_id,role,content,client_message_id,meta) VALUES($1,$2,$3,$4,$5,$6)',[randomUUID(),conv.id,m.role,m.text,m.role==='user'?randomUUID():null,JSON.stringify(meta)]);
        }
        return conv;
      });
    },
    async backup(destination){await writeFile(destination,Buffer.from(await (await db.dumpDataDir('none')).arrayBuffer()));},
    async close(){try{await db.close();}finally{await release();}},
  };
}
