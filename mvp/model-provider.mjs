export function deepSeekProvider({apiKey,model,profile,fetchImpl=fetch}){
  return async({messages,signal,onDelta})=>{
    if(!apiKey){const error=new Error('missing_api_key');error.publicMessage='请先在设置 → 模型 API填写自己的API key。';throw error;}
    const started=Date.now();
    const upstream=await fetchImpl('https://api.deepseek.com/chat/completions',{
      method:'POST',headers:{Authorization:`Bearer ${apiKey}`,'Content-Type':'application/json'},
      body:JSON.stringify({model,messages,thinking:profile.manifest.thinking,max_tokens:profile.manifest.max_tokens,temperature:profile.manifest.temperature,stream:true}),signal,
    });
    if(!upstream.ok){
      await upstream.body?.cancel();
      const error=new Error('model_unavailable');
      error.publicMessage=[401,403].includes(upstream.status)?'API key无效或权限不足，请到设置中重新填写。':upstream.status===402?'DeepSeek账户余额不足，请检查后重试。':upstream.status===429?'请求较多，请稍后重试。':'模型服务暂未接上，请检查模型名称或稍后重试。';
      throw error;
    }
    const decoder=new TextDecoder();let buffer='',text='',usage=null,actualModel=model,finishReason=null,firstTokenMs=null,sawDone=false;
    const frame=value=>{
      const data=value.split(/\r?\n/).filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trim()).join('\n');
      if(!data)return;if(data==='[DONE]'){sawDone=true;return;}
      const chunk=JSON.parse(data);if(chunk.error)throw new Error('model_stream_error');
      if(chunk.model)actualModel=chunk.model;if(chunk.usage)usage=chunk.usage;
      const choice=chunk.choices?.[0];if(choice?.finish_reason)finishReason=choice.finish_reason;
      const delta=choice?.delta?.content;
      if(delta){if(firstTokenMs===null)firstTokenMs=Date.now()-started;text+=delta;onDelta(delta);}
    };
    for await(const chunk of upstream.body){
      buffer+=decoder.decode(chunk,{stream:true});
      let boundary;while((boundary=buffer.search(/\r?\n\r?\n/))!==-1){const value=buffer.slice(0,boundary),separator=buffer.slice(boundary).match(/^\r?\n\r?\n/)[0];buffer=buffer.slice(boundary+separator.length);frame(value);}
    }
    buffer+=decoder.decode();if(buffer.trim())frame(buffer);
    if(!text.trim()||(!sawDone&&!finishReason))throw new Error('incomplete_model_stream');
    return {text,stats:{model:actualModel,usage,finish_reason:finishReason,first_token_ms:firstTokenMs}};
  };
}
