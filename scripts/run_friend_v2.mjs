import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {loadCorpus} from '../mvp/retrieval.mjs';
import {buildRound2Messages,REFERENCE_VERSION_V2} from '../mvp/round2-style-reference.mjs';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const runId='friend-ab-20261115-002',dir=path.join(root,'evals/runs',runId),oldDir=path.join(root,'evals/runs/friend-ab-20261115-001');
await mkdir(dir,{recursive:true});
try{process.loadEnvFile(path.join(root,'.env.local'));}catch(e){if(e.code!=='ENOENT')throw e;}
const key=process.env.DEEPSEEK_API_KEY;if(!key)throw new Error('Missing local credential');
const previous=JSON.parse(await readFile(path.join(oldDir,'results.json'),'utf8'));
const rawCases=await readFile(path.join(root,'evals/friend-chat-v1-20261115/dev.jsonl'),'utf8'),cases=rawCases.trim().split(/\r?\n/).map(JSON.parse);
const ref=JSON.parse(await readFile(path.join(dir,'retrieval.json'),'utf8'));
const guide=await readFile(path.join(root,'mvp/style-guide-v2.md'),'utf8'),corpus=await loadCorpus(root);
if(createHash('sha256').update(rawCases).digest('hex')!==ref.dataset_sha256)throw new Error('Dataset changed');
const config={run_id:runId,created_at_utc:new Date().toISOString(),model_requested:previous.config.model_requested,
  temperature:previous.config.temperature,max_tokens:previous.config.max_tokens,thinking:previous.config.thinking,web_enabled:false,
  dataset_sha256:ref.dataset_sha256,reference_version:REFERENCE_VERSION_V2,style_guide_sha256:createHash('sha256').update(guide).digest('hex'),
  comparison:'previous_connected_v1_vs_image_prioritized_literary_v2',baseline_run_id:previous.config.run_id,
  before_label:'上一轮接入后',before_detail:'你已评分的版本',after_label:'本轮文艺加强版',after_detail:'十图配文优先参考',
  comparison_note:'左边原样保留你上一轮评过的接入后回复；右边按你的反馈加强文艺感、关心与主见，重新生成一次。未替换正式聊天页，全部分数留空。',
  changed_components:['image-first reference selection','global editorial style guidance based on user preferences'],
  user_feedback_used_for_development:true,independent_evaluation:false,holdout_run:false,human_scores:null,
  source_rating_sha256:createHash('sha256').update(await readFile(path.join(oldDir,'用户评分原件.json'))).digest('hex')};
await writeFile(path.join(dir,'config.json'),JSON.stringify(config,null,2));
for(const [i,test] of cases.entries()){
 const prior=previous.results.find(r=>r.id===test.id).after;
 await writeFile(path.join(dir,`${test.id}.before.json`),JSON.stringify({...prior,condition:'before',reused_from:`${previous.config.run_id}/${test.id}.after.json`},null,2));
 const target=path.join(dir,`${test.id}.after.json`);
 try{const saved=JSON.parse(await readFile(target,'utf8'));if(saved.status==='complete'&&saved.reference_version===REFERENCE_VERSION_V2)continue;}catch(e){if(e.code!=='ENOENT')throw e;}
 const reference=ref.records.find(r=>r.id===test.id);
 const request={model:config.model_requested,messages:buildRound2Messages(corpus,test.messages,reference,guide),temperature:config.temperature,max_tokens:config.max_tokens,thinking:config.thinking,stream:false};
 const start=Date.now();const response=await fetch('https://api.deepseek.com/chat/completions',{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify(request),signal:AbortSignal.timeout(120000)});
 if(!response.ok){await response.body?.cancel();throw new Error(`HTTP ${response.status}; completed replies retained`);}
 const raw=await response.json(),choice=raw.choices?.[0],reply=choice?.message?.content;
 if(typeof reply!=='string'||!reply.trim()||choice.finish_reason!=='stop')throw new Error('Incomplete reply');
 await writeFile(target,JSON.stringify({id:test.id,condition:'after',status:'complete',reference_version:REFERENCE_VERSION_V2,dataset_sha256:ref.dataset_sha256,created_at_utc:new Date().toISOString(),request,model_actual:raw.model,response_id:raw.id,reply,finish_reason:choice.finish_reason,usage:raw.usage,elapsed_ms:Date.now()-start,selected_references:reference,human_improvement:null,human_after_score:null,human_comment:null},null,2));
 console.log(JSON.stringify({case:i+1,total:cases.length,new_real_reply_saved:true,human_scored:false}));
}
const results=[];for(const test of cases){results.push({id:test.id,category:test.category,messages:test.messages,before:JSON.parse(await readFile(path.join(dir,`${test.id}.before.json`),'utf8')),after:JSON.parse(await readFile(path.join(dir,`${test.id}.after.json`),'utf8'))});}
await writeFile(path.join(dir,'results.json'),JSON.stringify({config,completed_at_utc:new Date().toISOString(),actual_models:[...new Set(results.flatMap(r=>[r.before.model_actual,r.after.model_actual]))],results},null,2));
console.log(JSON.stringify({scenarios:results.length,new_api_replies:results.length,reused_v1_replies:results.length,human_scores:0}));
