import {readFile} from 'node:fs/promises';
import {openChatStore} from '../mvp/storage/chat-store.mjs';
const [archive,directory]=process.argv.slice(2);
if(!archive||!directory)throw new Error('用法: node scripts/restore_chat.mjs <backup.tar> <新的空数据库目录>');
const fs=await import('node:fs/promises');
try{await fs.stat(directory);throw new Error('目标已存在，不能覆盖；请选择新的空路径');}catch(error){if(error.code!=='ENOENT')throw error;}
const store=await openChatStore({directory,restoreBlob:new Blob([await readFile(archive)])});
try{const audit=await store.data.audit();console.log(JSON.stringify({restored:true,spaces:audit.spaces.length,messages:audit.spaces.reduce((n,s)=>n+s.messages.length,0)}));}finally{await store.close();}
