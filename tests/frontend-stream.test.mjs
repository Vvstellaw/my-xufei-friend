import test from 'node:test';
import assert from 'node:assert/strict';
import {readEvents} from '../frontend/src/stream.ts';
const encode=new TextEncoder();
test('SSE handles split UTF-8 characters, CRLF boundaries and multiple events',async()=>{
  const bytes=encode.encode('event: delta\r\ndata: {"text":"你好，热茶。"}\r\n\r\nevent: done\ndata: {"saved":true}\n\n');
  const stream=new ReadableStream({start(controller){for(let i=0;i<bytes.length;i+=2)controller.enqueue(bytes.slice(i,i+2));controller.close();}});
  const events=[];await readEvents(stream,event=>events.push(event));assert.deepEqual(events,[{event:'delta',data:{text:'你好，热茶。'}},{event:'done',data:{saved:true}}]);
});
test('SSE rejects malformed payload and cancels the transport',async()=>{
  let cancelled=false;
  const stream=new ReadableStream({start(c){c.enqueue(encode.encode('event: delta\ndata: {broken}\n\n'));},cancel(){cancelled=true;}});
  await assert.rejects(readEvents(stream,()=>{}));assert(cancelled);
});
