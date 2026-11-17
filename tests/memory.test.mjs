import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {openChatStore} from '../mvp/storage/chat-store.mjs';
import {explicitMemory,selectMemories} from '../mvp/memory-service.mjs';
import {assembleContext} from '../mvp/context-assembler.mjs';
import {loadCorpus,retrieve} from '../mvp/retrieval.mjs';
import {loadFriendProfile} from '../mvp/friend-profile.mjs';

test('source-backed memory: cross-conversation, edit conflict, pause, tombstones and context exclusion',async()=>{
  const root=path.resolve('.'),directory=path.join(root,'tmp/memory-test-'+randomUUID(),'db');
  let store=await openChatStore({directory});
  try{
    const user=await store.identity('1'.repeat(64)),other=await store.identity('2'.repeat(64));
    const conv=await store.createConversation(user),newConv=await store.createConversation(user);
    const input={clientMessageId:randomUUID(),content:'请记住：我喜欢热茶，不喜欢咖啡。',configVersion:'test',model:'test'};
    assert.equal(explicitMemory(input.content),'我喜欢热茶，不喜欢咖啡。');
    assert.equal(explicitMemory('不要记住我说的事'),null);assert.equal(explicitMemory('我也许喜欢热茶'),null);
    const turn=await store.begin(user,conv.id,input);
    const record=await store.memory.save(user,turn.message.id,explicitMemory(input.content));
    const assistant=await store.complete(user,turn.generation.id,'记住了，你喜欢热茶，不喜欢咖啡。',{stats:{model:'test'}});
    await assert.rejects(store.memory.save(other,turn.message.id,'别人的来源'),{status:404});
    assert.equal((await store.memory.list(other)).items.length,0);
    await assert.rejects(store.memory.source(other,record.id),{status:404});
    const edited=await store.memory.edit(user,record.id,'我现在更喜欢白开水。',record.revision);
    await assert.rejects(store.memory.edit(user,record.id,'过期修改',record.revision),{status:409});
    const next=await store.begin(user,conv.id,{...input,clientMessageId:randomUUID(),content:'继续聊'});
    const context=await store.memory.context(user,conv.id,next.history);
    assert(context.blocked_ids.includes(turn.message.id));assert(context.blocked_ids.includes(assistant.id));
    assert.equal(context.items[0].content,'我现在更喜欢白开水。');
    const corpus=await loadCorpus(root),profile=await loadFriendProfile(root);
    const packet=assembleContext({corpus,profile,retrieval:retrieve(corpus,'',[],false),history:next.history,reference:{style_anchors:[],style_references:[],fact_references:[]},memory:context});
    assert(!JSON.stringify(packet.messages).includes('喜欢热茶'));assert(JSON.stringify(packet.messages).includes('喜欢白开水'));
    assert.equal(packet.messages.at(-1).content,'继续聊');
    const cross=await store.memory.context(user,newConv.id,[]);assert.equal(cross.items[0].id,record.id);
    assert.equal(selectMemories(cross.items,'白开水',1)[0].id,record.id);
    await store.memory.settings(user,false);
    const paused=await store.memory.context(user,newConv.id,[]);assert(!paused.enabled);assert.equal(paused.items.length,0);assert.equal(paused.archive.length,0);
    await assert.rejects(store.memory.save(user,next.message.id,'暂停时不能新增'),{status:409});
    await store.memory.settings(user,true);await store.memory.remove(user,record.id);
    assert.equal((await store.memory.list(user)).items.length,0);
    const tombstone=await store.memory.save(user,turn.message.id,'试图恢复原来源');assert.equal(tombstone.status,'deleted');assert.equal(tombstone.content,'');
    await assert.rejects(store.memory.edit(user,record.id,'恢复',edited.revision),{status:404});
    const deletedContext=await store.memory.context(user,conv.id,next.history);
    assert.equal(deletedContext.items.length,0);assert(deletedContext.blocked_ids.includes(turn.message.id));
    // Use a late window to ensure archived quotes cannot reintroduce an edited/deleted source.
    const archiveContext=await store.memory.context(user,conv.id,[{...next.message,seq:999999}]);
    assert(!archiveContext.archive.some(r=>r.id===turn.message.id));
    await store.fail(user,next.generation.id);
    await store.close();store=await openChatStore({directory});
    assert.equal((await store.memory.list(user)).items.length,0);
    assert.equal((await store.memory.save(user,turn.message.id,'重启后也不能恢复')).status,'deleted');
  }finally{await store.close();}
});
