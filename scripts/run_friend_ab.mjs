import {readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {loadCorpus,retrieve,buildMessages,PROMPT_VERSION,STYLE_VERSION} from '../mvp/retrieval.mjs';
import {buildRound1Messages,REFERENCE_VERSION} from '../mvp/round1-style-reference.mjs';

const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dir=path.join(root,'evals/runs/friend-ab-20261115-001');
await mkdir(dir,{recursive:true});
try{process.loadEnvFile(path.join(root,'.env.local'));}catch(e){if(e.code!=='ENOENT')throw e;}
const key=process.env.DEEPSEEK_API_KEY,model=process.env.DEEPSEEK_MODEL||'deepseek-flash';
if(!key)throw new Error('Missing local model credential');
const corpus=await loadCorpus(root);
const dataset=await readFile(path.join(root,'evals/friend-chat-v1-20261115/dev.jsonl'),'utf8');
const cases=dataset.trim().split(/\r?\n/).map(JSON.parse);
const references=JSON.parse(await readFile(path.join(dir,'retrieval.json'),'utf8'));
if(createHash('sha256').update(dataset).digest('hex')!==references.dataset_sha256)throw new Error('Dataset changed after reference selection');
const config={run_id:'friend-ab-20261115-001',created_at_utc:new Date().toISOString(),model_requested:model,
  temperature:0.8,max_tokens:1000,thinking:{type:'disabled'},web_enabled:false,prompt_version:PROMPT_VERSION,
  style_version:STYLE_VERSION,reference_version:REFERENCE_VERSION,dataset_sha256:references.dataset_sha256,
  comparison:'existing_single_article_configuration_vs_round1_style_reference_candidate',
  changed_components:['reference selection and reference usage instructions'],
  unchanged_components:['chat model request name','base role rules','editorial style guide','sampling settings','user messages'],
  note:'One sample per condition. Stochastic outputs; no improvement claim or model self-rating. Candidate is used in this experiment, not yet switched into live chat.',
  human_scores:null,case_count:cases.length};
await writeFile(path.join(dir,'config.json'),JSON.stringify(config,null,2));

for(const [position,test] of cases.entries()){
  const reference=references.records.find(r=>r.id===test.id);
  if(!reference)throw new Error('Missing reference selection');
  const prior=retrieve(corpus,test.messages.at(-1).content,test.messages.slice(0,-1),true);
  const packets={before:buildMessages(corpus,prior,test.messages),after:buildRound1Messages(corpus,test.messages,reference)};
  const order=position%2===0?['before','after']:['after','before'];
  for(const condition of order){
    const target=path.join(dir,`${test.id}.${condition}.json`);
    try{const saved=JSON.parse(await readFile(target,'utf8'));if(saved.status==='complete'&&saved.dataset_sha256===config.dataset_sha256)continue;}catch(e){if(e.code!=='ENOENT')throw e;}
    const request={model,messages:packets[condition],temperature:config.temperature,max_tokens:config.max_tokens,thinking:config.thinking,stream:false};
    const started=Date.now();
    const response=await fetch('https://api.deepseek.com/chat/completions',{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify(request),signal:AbortSignal.timeout(120000)});
    if(!response.ok){await response.body?.cancel();throw new Error(`Model request failed with HTTP ${response.status}; completed cases retained`);}
    const raw=await response.json(),choice=raw.choices?.[0],reply=choice?.message?.content;
    if(typeof reply!=='string'||!reply.trim()||choice.finish_reason!=='stop')throw new Error('Incomplete model reply; completed cases retained');
    const record={id:test.id,condition,status:'complete',dataset_sha256:config.dataset_sha256,created_at_utc:new Date().toISOString(),request,
      model_actual:raw.model,response_id:raw.id,reply,finish_reason:choice.finish_reason,usage:raw.usage,elapsed_ms:Date.now()-started,
      selected_references:condition==='before'?prior:reference,human_improvement:null,human_after_score:null,human_comment:null};
    await writeFile(target,JSON.stringify(record,null,2));
  }
  console.log(JSON.stringify({case:position+1,total:cases.length,id:test.id,status:'both_real_replies_saved',human_rated:false}));
}
const results=[];
for(const test of cases){const before=JSON.parse(await readFile(path.join(dir,`${test.id}.before.json`),'utf8'));const after=JSON.parse(await readFile(path.join(dir,`${test.id}.after.json`),'utf8'));results.push({id:test.id,category:test.category,messages:test.messages,before,after});}
await writeFile(path.join(dir,'results.json'),JSON.stringify({config,completed_at_utc:new Date().toISOString(),actual_models:[...new Set(results.flatMap(r=>[r.before.model_actual,r.after.model_actual]))],results},null,2));
console.log(JSON.stringify({completed_scenarios:results.length,real_replies:results.length*2,human_scores_filled:0}));
