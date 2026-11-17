import {createHash} from 'node:crypto';

export const SEARCH_VERSION='public-persona-search-v1';
const cache=new Map();
const knownPerson=/厉娜|丽娜/;
const privateScene=/(?:我.{0,8}(?:朋友|同事|同学|女友|男友|姐姐|妹妹)|她叫|他叫).{0,12}(?:丽娜|厉娜)/;
const publicShow=text=>/后会友期/.test(text)||(/后会有期/.test(text)&&/许飞|厉娜|丽娜|节目|综艺|检索|搜索|查一下|《后会有期》/.test(text));
const publicTopic=text=>publicShow(text)||(!privateScene.test(text)&&knownPerson.test(text));

export function searchPlan(query,history=[],enabled=true){
  if(!enabled)return {version:SEARCH_VERSION,needed:false,reason:'disabled',queries:[]};
  const previous=history.filter(message=>message.role==='user').slice(-3).map(message=>message.content).reverse().find(text=>publicShow(text)||knownPerson.test(text))||'';
  const current=String(query);
  const contextual=/^(那|所以|后来|为什么|刚才|她|你们|你刚才|这件)/.test(current)||/检索|搜索|查一下|查查|查证|搜一下/.test(current);
  const publicContext=publicTopic(current);
  const followup=contextual&&!privateScene.test(current)&&publicTopic(previous);
  if(publicContext||followup){
    const terms=['许飞','厉娜','后会友期'];
    const subject=current+' '+(followup?previous:'');
    const detail=['道歉','争执','告密','友情','感情','关系','对话','近况'].filter(term=>subject.includes(term)).slice(0,3);
    if(!detail.length)detail.push('公开对话');
    return {version:SEARCH_VERSION,needed:true,reason:'public_program',normalized_entities:['许飞','厉娜','后会友期'],queries:[`${terms.join(' ')} site:mgtv.com`,`${terms.join(' ')} ${detail.join(' ')} 公开报道`]};
  }
  // Article-specific interpretation and time-bound questions already have local evidence.
  if(/少年去游荡|这篇文章|文中|这篇材料/.test(current)&&!/检索|搜索|查证|查一下|现在累计|截至今天/.test(current))return {version:SEARCH_VERSION,needed:false,reason:'article_question',queries:[]};
  const quoted=current.match(/[“「"]([^”」"]{8,90})[”」"]/);
  const publicAttribution=/许飞.{0,8}(?:原话|说过|写过|说的|写的)|(?:是|出自|归于)许飞|你的(?:原话|句子)|你(?:真的|以前|曾经|是否|有没有)?(?:说过|写过)/.test(current);
  if(quoted&&publicAttribution&&/原话|说过|出处|引用|真是/.test(current))return {version:SEARCH_VERSION,needed:true,reason:'quote_verification',queries:[`许飞 "${quoted[1].replace(/[\r\n]/g,' ')}" 出处`]};
  const explicit=/检索|搜索|查证|查一下|查查|搜一下|来源/.test(current);
  const personaFact=/许飞/.test(current)||/你.{0,12}(?:最近|新歌|新专辑|节目|采访|演唱会|作品|公开)/.test(current);
  if(personaFact&&(explicit||/最近|今年|最新|现在|这次|节目|采访/.test(current))){
    const nouns=['新歌','专辑','演唱会','节目','采访','近况','作品'].filter(term=>current.includes(term));
    return {version:SEARCH_VERSION,needed:true,reason:'public_persona_fact',queries:[`许飞 ${nouns.length?nouns.join(' '):'公开近况'} 最新 公开来源`]};
  }
  return {version:SEARCH_VERSION,needed:false,reason:'ordinary_conversation',queries:[]};
}

export function safeWebUrl(value){
  try{
    const url=new URL(value),host=url.hostname.toLowerCase();
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password)return null;
    if(host==='localhost'||host.endsWith('.local')||host.endsWith('.localhost')||host.includes(':')||/^(?:\d{1,3}\.){3}\d{1,3}$/.test(host))return null;
    url.hash='';for(const key of [...url.searchParams.keys()])if(key.startsWith('utm_'))url.searchParams.delete(key);
    return url.href;
  }catch{return null;}
}

export function normalizeResults(results){
  const normalized=[],seen=new Set();
  for(const result of results){
    const url=safeWebUrl(result.url);if(!url||seen.has(url))continue;seen.add(url);
    const combined=[result.title,result.content,result.summary,result.snippet].filter(Boolean).join('\n');
    if(/本文由\s*AI\s*生成|内容由\s*AI\s*生成|本[文篇]由人工智能生成|AI生成内容|以上内容由AI/.test(combined))continue;
    const host=new URL(url).hostname;
    const official=/(^|\.)mgtv\.com$/.test(host);
    const reporting=/(^|\.)(?:news\.cn|people\.com\.cn|gmw\.cn|chinanews\.com(?:\.cn)?|thepaper\.cn|bjnews\.com\.cn|china\.com)$/.test(host);
    const content=String(result.content||'').trim();
    normalized.push({id:'WEB-'+createHash('sha256').update(url).digest('hex').slice(0,8).toUpperCase(),title:String(result.title||host).slice(0,200),url,date:result.date||null,site_name:result.site_name||host,source_type:official?'official_program_page':reporting?'published_report':'web_report_or_repost',source_label:official?'节目官方页面':reporting?'媒体报道':'网页报道／转发',evidence_kind:content?'page_content':'search_summary',quote_verified:false,text:(content||result.summary||result.snippet||'').slice(0,3200),rank:(official?20:reporting?10:0)+(Number(result.rerank_score)||0)});
  }
  return normalized.filter(result=>result.text.trim()).sort((a,b)=>b.rank-a.rank);
}

export async function searchPublicWeb(plan,{apiKey,signal,fetchImpl=fetch}){
  if(!plan.needed)return {version:SEARCH_VERSION,status:plan.reason,queries:[],sources:[]};
  const start=Date.now(),all=[],searches=[];
  for(const query of plan.queries.slice(0,2)){
    if(signal?.aborted)throw signal.reason;
    const cached=cache.get(query);
    if(cached&&cached.expires>Date.now()){
      all.push(...cached.results);searches.push({query,status:'cached',results:cached.results.length});continue;
    }
    const timeout=AbortSignal.timeout(15000),combined=signal?AbortSignal.any([signal,timeout]):timeout;
    try{
      const response=await fetchImpl('https://api.deepseek.com/v1/tools/search',{method:'POST',headers:{Authorization:`Bearer ${apiKey}`,'Content-Type':'application/json'},body:JSON.stringify({query,count:5,need_content:true}),signal:combined});
      if(!response.ok){await response.body?.cancel();searches.push({query,status:'failed',http_status:response.status});if([400,401,402,403].includes(response.status))break;continue;}
      const payload=await response.json(),results=normalizeResults(Array.isArray(payload.results)?payload.results:[]);
      cache.set(query,{expires:Date.now()+15*60*1000,results});
      if(cache.size>30)cache.delete(cache.keys().next().value);
      all.push(...results);searches.push({query,status:'ok',results:results.length});
    }catch(error){if(signal?.aborted)throw error;searches.push({query,status:error.name==='TimeoutError'?'timeout':'failed'});}
  }
  const ids=new Set(),ranked=all.sort((a,b)=>b.rank-a.rank).filter(source=>!ids.has(source.id)&&ids.add(source.id));
  const official=ranked.filter(source=>source.source_type==='official_program_page'),other=ranked.filter(source=>source.source_type!=='official_program_page');
  const balanced=official.length&&other.length?[...official.slice(0,2),...other.slice(0,2)]:ranked.slice(0,4);
  const sources=balanced.map(({rank,...source})=>source);
  return {version:SEARCH_VERSION,status:sources.length?'found':searches.some(item=>['ok','cached'].includes(item.status))?'no_usable_results':'failed',queries:searches,sources,total_ms:Date.now()-start};
}
