export const MEMORY_VERSION='explicit-source-memory-v1';
const grams=text=>{const chars=[...text];return new Set(chars.slice(0,-1).map((c,i)=>c+chars[i+1]));};
export function explicitMemory(text,maxChars=300){
  const match=text.trim().match(/^(?:请(?:你)?)?(?:帮我)?记住(?:一下)?[：:，,\s]*(.+)$/u);
  return match&&match[1].length<=maxChars?match[1].trim():null;
}
export function selectMemories(items,query,topK){
  const q=grams(query);
  return items.map((item,index)=>({item,index,score:[...grams(item.content)].filter(g=>q.has(g)).length}))
    .sort((a,b)=>b.score-a.score||a.index-b.index).slice(0,topK).map(r=>({id:r.item.id,content:r.item.content,source_message_id:r.item.source_message_id,revision:r.item.revision}));
}
