import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,writeFile,utimes,readdir} from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {startMaintenance} from '../mvp/maintenance.mjs';
test('backup failures preserve older backups; successful backup prunes only expired automatic files',async()=>{
  const directory=path.resolve('tmp/maintenance-'+randomUUID());await mkdir(directory,{recursive:true});
  for(const name of ['chat-auto-2020-01-01T00-00-00-000Z.tar','pre-migration-3.tar']){const file=path.join(directory,name);await writeFile(file,'old');await utimes(file,new Date(0),new Date(0));}
  let fail=true,calls=0;const store={async backup(file){calls++;if(fail)throw new Error('disk');await writeFile(file,'new');}};
  const maintenance=startMaintenance({store,directory});
  try{await assert.rejects(maintenance.backup());assert((await readdir(directory)).includes('chat-auto-2020-01-01T00-00-00-000Z.tar'));fail=false;await Promise.all([maintenance.backup(),maintenance.backup()]);assert.equal(calls,2);const files=await readdir(directory);assert(!files.includes('chat-auto-2020-01-01T00-00-00-000Z.tar'));assert(files.includes('pre-migration-3.tar'));assert.equal(files.length,2);}finally{await maintenance.close();}
});
