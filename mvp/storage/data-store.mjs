import {createHash} from 'node:crypto';
const first=async(db,sql,args=[]) => (await db.query(sql,args)).rows[0];
export function dataRepository(db){
  async function exportUser(tx,user){
    const profile=await first(tx,'SELECT id,created_at,memory_enabled FROM users WHERE id=$1',[user]);
    const account=await first(tx,'SELECT username,space,created_at FROM accounts WHERE user_id=$1',[user]);
    const conversations=(await tx.query('SELECT id,title,use_materials,allow_web,created_at,updated_at FROM conversations WHERE user_id=$1 ORDER BY created_at,id',[user])).rows;
    const messages=(await tx.query('SELECT m.id,m.conversation_id,m.seq,m.role,m.content,m.meta,m.created_at FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE c.user_id=$1 ORDER BY m.seq',[user])).rows;
    const generations=(await tx.query('SELECT g.id,g.conversation_id,g.user_message_id,g.status,g.attempt,g.assistant_message_id,g.model,g.error_code,g.created_at,g.finished_at FROM generations g JOIN conversations c ON c.id=g.conversation_id WHERE c.user_id=$1 ORDER BY g.created_at',[user])).rows;
    const memories=(await tx.query('SELECT id,source_message_id,content,status,revision,created_at,updated_at FROM memories WHERE user_id=$1 ORDER BY created_at,id',[user])).rows;
    return {profile,account:account||null,conversations,messages,generations,memories};
  }
  return {
    async exportUser(user){return db.transaction(async tx=>({version:1,exported_at:new Date().toISOString(),...await exportUser(tx,user)}));},
    async audit(){return db.transaction(async tx=>{
      const users=(await tx.query('SELECT u.id,a.username,a.space FROM users u LEFT JOIN accounts a ON a.user_id=u.id ORDER BY u.created_at,u.id')).rows;
      const spaces=[];for(const u of users)spaces.push({label:u.username||'匿名空间 '+createHash('sha256').update(u.id).digest('hex').slice(0,10),...await exportUser(tx,u.id)});
      const days=(await tx.query("SELECT to_char(m.created_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD HH24') AS beijing_hour,count(*)::int AS messages FROM messages m GROUP BY 1 ORDER BY 1")).rows;
      return {version:1,exported_at:new Date().toISOString(),scope:'all users in this database, including QA and unknown anonymous spaces',spaces,beijing_hours:days};
    });},
    async clearUser(tx,user){
      if(await first(tx,"SELECT g.id FROM generations g JOIN conversations c ON c.id=g.conversation_id WHERE c.user_id=$1 AND g.status='running' LIMIT 1",[user]))throw Object.assign(new Error('还有对话正在回复，请结束后重试'),{status:409});
      await tx.query('DELETE FROM memories WHERE user_id=$1',[user]);
      await tx.query('DELETE FROM generations WHERE conversation_id IN (SELECT id FROM conversations WHERE user_id=$1)',[user]);
      await tx.query('DELETE FROM messages WHERE conversation_id IN (SELECT id FROM conversations WHERE user_id=$1)',[user]);
      await tx.query('DELETE FROM conversations WHERE user_id=$1',[user]);
    },
  };
}
