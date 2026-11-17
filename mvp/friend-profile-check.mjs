import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {startStyleWorker} from './style-worker.mjs';
import {loadCorpus,retrieve} from './retrieval.mjs';
import {loadFriendProfile,buildFriendMessages} from './friend-profile.mjs';

const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const profile=await loadFriendProfile(root),corpus=await loadCorpus(root);
const previous=JSON.parse(await readFile(path.join(root,'evals/runs/friend-ab-20261115-002/results.json'),'utf8'));
for(const key of ['temperature','max_tokens','thinking'])assert.deepEqual(profile.manifest[key],previous.config[key],key+' frozen generation parameter');
assert.equal(profile.manifest.model_default,previous.config.model_requested);
const worker=await startStyleWorker(root);
try{
  // These are mechanical parity checks against existing records, not new model replies or scores.
  for(const test of previous.results){
    const ref=await worker.search(test.messages);
    assert.deepEqual(ref.style_anchors,test.after.selected_references.style_anchors,test.id+' anchors');
    assert.deepEqual(ref.style_references,test.after.selected_references.style_references,test.id+' selection');
    const messages=buildFriendMessages(corpus,retrieve(corpus,'',[],false),test.messages,ref,profile);
    // Only the current-date system line is expected to change since the previous run.
    const normalize=items=>items.map(m=>({...m,content:m.content.replace(/当前日期（北京时间）：\d{4}-\d{2}-\d{2}/,'当前日期（北京时间）：DATE')}));
    assert.deepEqual(normalize(messages),normalize(test.after.request.messages),test.id+' model input');
  }
  const history=[{role:'user',content:'今天下班路上的云真好看。'}];
  const ref=await worker.search(history);
  const retrieval=retrieve(corpus,history[0].content,[],false);
  assert.equal(retrieval.paragraphs.length,0);
  assert.equal(ref.style_anchors.length+ref.style_references.length,6);
  const facts=retrieve(corpus,'跑完几次马拉松？');
  facts.web={status:'found',queries:[],sources:[{id:'WEB-12345678',text:'test fact'}]};
  const packet=buildFriendMessages(corpus,facts,history,ref,profile);
  const factSlot=packet.find(m=>m.content.startsWith('<application_fact_data>'));
  assert(factSlot.content.includes('SRC-0004-P018'));
  assert(factSlot.content.includes('WEB-12345678'));
  assert(!packet.find(m=>m.content.startsWith('<application_reference_data')).content.includes('test fact'));
  await assert.rejects(worker.search(history,AbortSignal.abort()),{name:'AbortError'});
  const long=await worker.search([{role:'user',content:'今晚不想说很多。'.repeat(500)}]);
  assert(long.query.length<400);
  console.log('PASS: frozen files; 8/8 reference and model-input parity; style without article; fact/web isolation; cancellation; bounded style query. Chat API calls: 0.');
}finally{worker.close();}
