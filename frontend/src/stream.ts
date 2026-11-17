export interface StreamEvent {event:string;data:Record<string,unknown>}
export async function readEvents(body:ReadableStream<Uint8Array>,receive:(event:StreamEvent)=>void){
  const reader=body.getReader(),decoder=new TextDecoder();let buffer='';
  const frame=(value:string)=>{
    const lines=value.split(/\r?\n/),raw=lines.filter(l=>l.startsWith('data:')).map(l=>l.slice(5).trimStart()).join('\n');
    if(!raw)return;
    const data:unknown=JSON.parse(raw);
    if(!data||typeof data!=='object'||Array.isArray(data))throw new Error('回复数据未能完整读取，请重试。');
    receive({event:lines.find(l=>l.startsWith('event:'))?.slice(6).trim()||'message',data:data as Record<string,unknown>});
  };
  try{
    while(true){const part=await reader.read();if(part.done)break;buffer+=decoder.decode(part.value,{stream:true});
      let boundary;while((boundary=buffer.search(/\r?\n\r?\n/))!==-1){const value=buffer.slice(0,boundary),separator=buffer.slice(boundary).match(/^\r?\n\r?\n/)![0];buffer=buffer.slice(boundary+separator.length);frame(value);}
    }
    buffer+=decoder.decode();if(buffer.trim())frame(buffer);
  }catch(error){await reader.cancel().catch(()=>{});throw error;}
  finally{reader.releaseLock();}
}
