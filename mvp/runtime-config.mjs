import {readFile} from 'node:fs/promises';
export const runtimeConfig=JSON.parse(await readFile(new URL('./runtime-config.json',import.meta.url),'utf8'));
for(const [value,min,max] of [[runtimeConfig.context.recent_messages,1,25],[runtimeConfig.context.recent_max_chars,6000,24000],[runtimeConfig.memory.top_k,1,10],[runtimeConfig.memory.max_active,1,100],[runtimeConfig.memory.max_chars,1,300],[runtimeConfig.archive.max_excerpts,0,5],[runtimeConfig.archive.excerpt_chars,1,500]]){
  if(!Number.isInteger(value)||value<min||value>max)throw new Error('运行配置超出允许范围');
}
