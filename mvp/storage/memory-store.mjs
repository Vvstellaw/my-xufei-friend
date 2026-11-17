import {randomUUID} from 'node:crypto';
import {problem,uuid} from './chat-store.mjs';
const first=async(tx,sql,args=[]) => (await tx.query(sql,args)).rows[0];
export function memoryRepository(db){
  const ownedMemory=async(user,id)=>{
    if(!uuid(id))throw problem(400,'记忆编号不正确');
    const row=await first(db,'SELECT * FROM memories WHERE id=$1 AND user_id=$2 AND status=\'active\'',[id,user]);
    if(!row)throw problem(404,'记忆不存在');return row;
  };
  return {
    async list(user){
      const settings=await first(db,'SELECT memory_enabled FROM users WHERE id=$1',[user]);
      const items=(await db.query('SELECT r.*,m.conversation_id FROM memories r JOIN messages m ON m.id=r.source_message_id WHERE r.user_id=$1 AND r.status=\'active\' ORDER BY r.updated_at DESC,r.id',[user])).rows;
      return {enabled:settings.memory_enabled,items};
    },
    async settings(user,enabled){
      if(typeof enabled!=='boolean')throw problem(400,'记忆开关格式不正确');
      await db.query('UPDATE users SET memory_enabled=$2 WHERE id=$1',[user,enabled]);return {enabled};
    },
    async save(user,sourceId,content,{maxChars=300,maxActive=100}={}){
      if(!uuid(sourceId)||typeof content!=='string'||!content.trim()||content.length>maxChars)throw problem(400,'记忆需为1到'+maxChars+'字');
      return db.transaction(async tx=>{
        const settings=await first(tx,'SELECT memory_enabled FROM users WHERE id=$1 FOR UPDATE',[user]);
        if(!settings.memory_enabled)throw problem(409,'长期记忆已暂停，暂不新增');
        const source=await first(tx,"SELECT m.* FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE m.id=$1 AND c.user_id=$2 AND m.role='user'",[sourceId,user]);
        if(!source)throw problem(404,'记忆来源不存在');
        const prior=await first(tx,'SELECT * FROM memories WHERE user_id=$1 AND source_message_id=$2',[user,sourceId]);
        if(prior)return prior; // Includes deletion tombstones; never recreate from the same source.
        const count=await first(tx,"SELECT count(*)::int AS count FROM memories WHERE user_id=$1 AND status='active'",[user]);
        if(count.count>=maxActive)throw problem(409,'记忆已满，请先整理已有记忆');
        return first(tx,'INSERT INTO memories(id,user_id,source_message_id,content) VALUES($1,$2,$3,$4) RETURNING *',[randomUUID(),user,sourceId,content.trim()]);
      });
    },
    async edit(user,id,content,revision,maxChars=300){
      await ownedMemory(user,id);
      if(typeof content!=='string'||!content.trim()||content.length>maxChars||!Number.isInteger(revision))throw problem(400,'记忆内容或版本不正确');
      const row=await first(db,"UPDATE memories SET content=$3,revision=revision+1,updated_at=now() WHERE id=$1 AND user_id=$2 AND revision=$4 AND status='active' RETURNING *",[id,user,content.trim(),revision]);
      if(!row)throw problem(409,'记忆已在其他页面修改，请重新读取后再编辑');return row;
    },
    async remove(user,id){
      await ownedMemory(user,id);
      await db.query("UPDATE memories SET content='',status='deleted',revision=revision+1,updated_at=now() WHERE id=$1 AND user_id=$2",[id,user]);
    },
    async source(user,id){
      const row=await ownedMemory(user,id);
      return first(db,'SELECT id,conversation_id,role,content,created_at FROM messages WHERE id=$1',[row.source_message_id]);
    },
    async context(user,conversation,history,{archiveCount=3,excerptChars=420}={}){
      const settings=await first(db,'SELECT memory_enabled FROM users WHERE id=$1',[user]);
      const blocked=(await db.query("SELECT r.source_message_id AS id FROM memories r WHERE r.user_id=$1 AND (r.status='deleted' OR r.revision>1) UNION SELECT a.id FROM memories r JOIN messages s ON s.id=r.source_message_id JOIN messages a ON a.conversation_id=s.conversation_id AND a.seq=(SELECT min(n.seq) FROM messages n WHERE n.conversation_id=s.conversation_id AND n.seq>s.seq) AND a.role='assistant' WHERE r.user_id=$1 AND (r.status='deleted' OR r.revision>1)",[user])).rows.map(r=>r.id);
      const all=settings.memory_enabled?(await this.list(user)).items:[];
      const firstSeq=history[0]?.seq;
      const archive=settings.memory_enabled&&firstSeq?(await db.query("SELECT m.id,m.content,m.created_at FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE c.user_id=$1 AND m.conversation_id=$2 AND m.seq<$3 AND m.role='user' AND NOT EXISTS(SELECT 1 FROM memories r WHERE r.user_id=$1 AND r.source_message_id=m.id AND (r.status='deleted' OR r.revision>1)) ORDER BY m.seq DESC LIMIT $4",[user,conversation,firstSeq,archiveCount])).rows.reverse().map(r=>({...r,content:r.content.slice(0,excerptChars)})):[];
      return {enabled:settings.memory_enabled,items:all,blocked_ids:blocked,archive};
    },
  };
}
