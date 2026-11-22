import {mkdir,readdir,stat,unlink,rename} from 'node:fs/promises';
import path from 'node:path';
export function startMaintenance({store,directory,intervalMs=6*3600000,keepDays=7,onError=()=>{}}){
  let running=null,closed=false;
  async function backup(){
    if(closed)return;if(running)return running;
    running=(async()=>{
      await mkdir(directory,{recursive:true});
      const complete=path.join(directory,'chat-auto-'+new Date().toISOString().replace(/[:.]/g,'-')+'.tar');
      await store.backup(complete+'.partial');await rename(complete+'.partial',complete);
      // Prune only our own complete backups, and only after a successful backup.
      for(const name of await readdir(directory))if(/^chat-auto-\d{4}-[\dT-Z-]+\.tar$/.test(name)){
        const file=path.join(directory,name),info=await stat(file);
        if(info.mtimeMs<Date.now()-keepDays*86400000)await unlink(file);
      }
    })().finally(()=>{running=null;});return running;
  }
  const timer=setInterval(()=>{void backup().catch(onError);},intervalMs);timer.unref();
  return {backup,async close(){closed=true;clearInterval(timer);await running;}};
}
