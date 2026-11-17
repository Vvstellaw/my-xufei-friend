"""Select style references from the actual local index; never read judging fields."""
from pathlib import Path
import json, hashlib
from index_pipeline_round1 import Retriever

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'evals/runs/friend-ab-20261115-001'
OUT.mkdir(parents=True,exist_ok=True)
source=ROOT/'evals/friend-chat-v1-20261115/dev.jsonl'
cases=[json.loads(line) for line in source.read_text(encoding='utf8').splitlines() if line.strip()]
retriever=Retriever()
records=[]
for case in cases:
    user_messages=[message['content'] for message in case['messages'] if message['role']=='user']
    query='适合回应这段日常聊天的写作表达：'+' '.join(user_messages[-2:])
    candidates=retriever.search(query,top_k=12,usage='style')
    selected=[];counts={};characters=0
    for row in candidates:
        sid=row['source_id']
        if counts.get(sid,0)>=2 or characters+len(row['text'])>800:continue
        selected.append(row);counts[sid]=counts.get(sid,0)+1;characters+=len(row['text'])
        if len(selected)==3:break
    records.append({'id':case['id'],'query':query,'style_references':selected,'fact_references':[],
                    'fact_routing_reason':'These eight user-centered everyday conversations do not request persona facts.'})
result={'version':'friend-style-context-v1','dataset_sha256':hashlib.sha256(source.read_bytes()).hexdigest(),
        'index_manifest_sha256':hashlib.sha256((ROOT/'data/03_RAG可用资料/索引/round1-2026-11-14/manifest.json').read_bytes()).hexdigest(),
        'judge_fields_read_for_retrieval':False,'records':records}
(OUT/'retrieval.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps({'prepared_scenarios':len(records),'style_reference_counts':[len(r['style_references']) for r in records],'chat_api_calls':0},ensure_ascii=False))
