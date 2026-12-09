import {retrieve,checkCitations,PROMPT_VERSION} from './retrieval.mjs';
import {FRIEND_VERSION} from './friend-profile.mjs';
import {assembleContext} from './context-assembler.mjs';
import {uuid,problem} from './storage/chat-store.mjs';
import {explicitMemory,selectMemories,MEMORY_VERSION} from './memory-service.mjs';
import {runtimeConfig} from './runtime-config.mjs';

export function createChatHandler({store,corpus,profile,styleWorker,model,generate,search,retrieve:retrieveForRuntime=retrieve,assemble:assembleForRuntime=assembleContext,styleVersion='editorial-style-v2'}){
  const active=new Map();
  const friendVersion=profile?.manifest?.version||FRIEND_VERSION;
  const promptVersion=friendVersion===FRIEND_VERSION?PROMPT_VERSION:'open-example-context-v1';
  let starting=0;
  return {
    async stop(user,id){
      await store.generation(user,id);
      active.get(id)?.controller.abort();
      await store.fail(user,id,'cancelled');
    },
    async shutdown(){for(const item of active.values())item.controller.abort();},
    async handle(req,res,body,user,headers,options={}){
      const turnModel=options.model||model,turnGenerate=options.generate||generate,turnSearch=options.search||search;
      if(!body||!uuid(body.conversation_id)||!uuid(body.client_message_id)||typeof body.content!=='string'||!body.content.trim()||body.content.length>6000)throw problem(400,'会话或消息格式不正确');
      if(active.size+starting>=3)throw problem(429,'当前正在回复，请稍后再试');
      let turn;starting++;
      try{turn=await store.begin(user,body.conversation_id,{clientMessageId:body.client_message_id,content:body.content,configVersion:friendVersion,model:turnModel,recentMessages:runtimeConfig.context.recent_messages,maxChars:runtimeConfig.context.recent_max_chars});}
      finally{starting--;}
      const send=(event,data)=>{if(!res.destroyed)res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);};
      res.writeHead(200,{...headers,'Content-Type':'text/event-stream; charset=utf-8','Connection':'keep-alive','X-Accel-Buffering':'no'});
      if(turn.replay){
        send('context',{retrieval:turn.replay.meta.retrieval,request_id:turn.generation.id,conversation_id:body.conversation_id});
        send('delta',{text:turn.replay.content});send('done',{...turn.replay.meta.stats,replayed:true,assistant_message_id:turn.replay.id});res.end();return;
      }
      const id=turn.generation.id,controller=new AbortController(),started=Date.now();
      active.set(id,{user,controller});
      const timer=setTimeout(()=>controller.abort(),90000);
      res.on('close',()=>{if(!res.writableEnded)controller.abort();});
      if(res.destroyed)controller.abort();
      let completed=false;
      try{
        controller.signal.throwIfAborted();
        send('accepted',{request_id:id,conversation_id:body.conversation_id,user_message_id:turn.message.id});
        send('status',{text:'正在想一想…'});
        const history=turn.history;
        const saved=[];
        const explicit=explicitMemory(turn.message.content,runtimeConfig.memory.max_chars);
        if(explicit&&(await store.memory.list(user)).enabled){
          const record=await store.memory.save(user,turn.message.id,explicit,{maxChars:runtimeConfig.memory.max_chars,maxActive:runtimeConfig.memory.max_active});
          if(record.status==='active')saved.push(record.id);
        }
        const memory=await store.memory.context(user,body.conversation_id,history,{archiveCount:runtimeConfig.archive.max_excerpts,excerptChars:runtimeConfig.archive.excerpt_chars});
        memory.items=selectMemories(memory.items,turn.message.content,runtimeConfig.memory.top_k);memory.saved_ids=saved;
        const blocked=new Set(memory.blocked_ids);
        const visibleHistory=history.filter((m,i)=>i===history.length-1||!blocked.has(m.id));
        const retrieval=retrieveForRuntime(corpus,visibleHistory.at(-1).content,visibleHistory.slice(0,-1),turn.conversation.use_materials);
        const reference=await styleWorker.search(visibleHistory,controller.signal);
        retrieval.style={version:friendVersion,status:'ready',...reference};
        retrieval.web=await turnSearch(visibleHistory,turn.conversation.allow_web,controller.signal);
        controller.signal.throwIfAborted();
        const context=assembleForRuntime({corpus,retrieval,history,reference,profile,memory});
        send('context',{request_id:id,conversation_id:body.conversation_id,model:turnModel,prompt_version:promptVersion,style_version:styleVersion,friend_version:friendVersion,assembler_version:context.version,retrieval,memory:{enabled:memory.enabled,selected_ids:memory.items.map(r=>r.id),saved_ids:saved}});
        const result=await turnGenerate({messages:context.messages,signal:controller.signal,onDelta:text=>send('delta',{text})});
        controller.signal.throwIfAborted();
        const stats={...result.stats,request_id:id,conversation_id:body.conversation_id,prompt_version:promptVersion,style_version:styleVersion,friend_version:friendVersion,assembler_version:context.version,memory_version:MEMORY_VERSION,runtime_config_version:runtimeConfig.version,memory_ids:memory.items.map(r=>r.id),archive_source_ids:memory.archive.map(r=>r.id),web_status:retrieval.web.status,total_ms:Date.now()-started,...checkCitations(result.text,retrieval.paragraphs,retrieval.web.sources)};
        const assistant=await store.complete(user,id,result.text,{stats,retrieval});
        completed=true;send('done',{...stats,assistant_message_id:assistant.id,saved:true});res.end();
      }catch(error){
        // Persist status even when the browser has already disconnected.
        try{await store.fail(user,id,controller.signal.aborted?'cancelled':'failed');}catch{console.error('Unable to persist generation status');}
        if(!res.destroyed){
          const safe=error.publicMessage||(error.status?error.message:null)||(error.message?.includes('风格')?error.message:null);
          send('error',{error:safe||(controller.signal.aborted?'这次已停止或等待超时，可以重试。':'这次未能完整保存回复，请重试。')});res.end();
        }
      }finally{
        clearTimeout(timer);active.delete(id);
        if(!completed)await store.fail(user,id,controller.signal.aborted?'cancelled':'failed').catch(()=>{});
      }
    },
  };
}
