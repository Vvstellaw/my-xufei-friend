import {mkdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {openChatStore} from '../mvp/storage/chat-store.mjs';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const destination=path.join(root,'runtime/backups');await mkdir(destination,{recursive:true});
const store=await openChatStore({directory:path.join(root,'runtime/private/chat-db')});
try{
  const file=path.join(destination,'chat-'+new Date().toISOString().replace(/[:.]/g,'-')+'.tar');
  await store.backup(file);console.log('备份完成：'+file);
}finally{await store.close();}
