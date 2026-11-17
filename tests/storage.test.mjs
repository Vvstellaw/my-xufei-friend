import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {openChatStore} from '../mvp/storage/chat-store.mjs';

test('PostgreSQL storage: ownership, idempotency, failures, restart, pagination and backup recovery',async()=>{
  const base=path.resolve('tmp/storage-test-'+randomUUID());await mkdir(base,{recursive:true});
  const directory=path.join(base,'db');let store=await openChatStore({directory});
  try{
    const alice=await store.identity('a'.repeat(64)),bob=await store.identity('b'.repeat(64));
    const conv=await store.createConversation(alice,{useMaterials:false,allowWeb:false});
    await assert.rejects(store.page(bob,conv.id),{status:404});
    await assert.rejects(openChatStore({directory}),/另一服务/);
    const input={clientMessageId:randomUUID(),content:'测试消息',configVersion:'test',model:'test'};
    const first=await store.begin(alice,conv.id,input);
    await assert.rejects(store.begin(alice,conv.id,input),{status:409});
    await assert.rejects(store.begin(bob,conv.id,input),{status:404});
    await store.fail(alice,first.generation.id,'cancelled');
    let page=await store.page(alice,conv.id);assert.equal(page.messages.length,1);assert.equal(page.generation.status,'cancelled');
    const second=await store.begin(alice,conv.id,input);assert.equal(second.generation.attempt,2);
    assert.equal(second.message.id,first.message.id);
    await store.complete(alice,second.generation.id,'完整回复',{stats:{model:'test',total_ms:1},retrieval:{paragraphs:[]}});
    const replay=await store.begin(alice,conv.id,input);assert.equal(replay.replay.content,'完整回复');
    assert.equal((await store.page(alice,conv.id)).messages.length,2);
    await assert.rejects(store.begin(alice,conv.id,{...input,content:'篡改内容'}),{status:409});
    const next={...input,clientMessageId:randomUUID(),content:'重启前的问题'};
    const interrupted=await store.begin(alice,conv.id,next);
    await store.close();store=await openChatStore({directory});
    assert.equal(await store.identity('a'.repeat(64)),alice);
    page=await store.page(alice,conv.id);assert.equal(page.messages.length,3);assert.equal(page.generation.status,'interrupted');
    assert.equal((await store.generation(alice,interrupted.generation.id)).status,'interrupted');
    const resumed=await store.begin(alice,conv.id,next);
    await store.complete(alice,resumed.generation.id,'恢复后的回复',{stats:{model:'test'}});
    // A malformed JSONB payload must roll back both assistant insertion and completion.
    const bad=await store.begin(alice,conv.id,{...input,clientMessageId:randomUUID(),content:'模拟存储失败'});
    const cyclic={};cyclic.self=cyclic;
    await assert.rejects(store.complete(alice,bad.generation.id,'不可保存',cyclic));
    assert.equal((await store.page(alice,conv.id)).messages.at(-1).role,'user');
    await store.fail(alice,bad.generation.id);
    const retry=await store.begin(alice,conv.id,{...input,clientMessageId:bad.message.client_message_id,content:'模拟存储失败'});
    await store.complete(alice,retry.generation.id,'保存成功',{stats:{model:'test'}});
    // Import is explicitly called here, idempotent and strips untrusted evidence metadata.
    const legacy={id:randomUUID(),messages:Array.from({length:110},(_,i)=>({role:i%2?'assistant':'user',text:'旧消息'+i,stats:i%2?{}:null}))};
    const imported=await store.importLegacy(alice,legacy);
    assert.equal((await store.importLegacy(alice,legacy)).id,imported.id);
    const newest=await store.page(alice,imported.id);assert.equal(newest.messages.length,100);assert(newest.older_cursor);
    const older=await store.page(alice,imported.id,newest.older_cursor);assert.equal(older.messages.length,10);
    assert(!older.messages.some(a=>newest.messages.some(b=>a.id===b.id)));
    const backup=path.join(base,'backup.tar');await store.backup(backup);
    await store.close();store=null;
    const restored=await openChatStore({directory:path.join(base,'restored'),restoreBlob:new Blob([await readFile(backup)])});
    try{
      assert.equal(await restored.identity('a'.repeat(64)),alice);
      assert.equal((await restored.page(alice,conv.id)).messages.length,6);
      await assert.rejects(restored.page(bob,conv.id),{status:404});
    }finally{await restored.close();}
  }finally{await store?.close();}
});
