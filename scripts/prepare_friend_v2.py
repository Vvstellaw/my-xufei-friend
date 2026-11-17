"""Prioritize the user's image captions and derive global style anchors, not answers."""
from pathlib import Path
import hashlib,json
from index_pipeline_round1 import Retriever
from friend_style_selection import select_reference, ANCHOR_IDS

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'evals/runs/friend-ab-20261115-002';OUT.mkdir(parents=True,exist_ok=True)
source=ROOT/'evals/friend-chat-v1-20261115/dev.jsonl'
cases=[json.loads(l) for l in source.read_text(encoding='utf8').splitlines() if l.strip()]
retriever=Retriever()
anchor_ids=ANCHOR_IDS
anchors=[next(r for r in retriever.rows if r['id']==identity) for identity in anchor_ids]
records=[]
for case in cases:
    records.append({'id':case['id'],**select_reference(retriever,case['messages']),
                    'selection_policy':'3 fixed image anchors + 2 image-caption retrievals + 1 supplementary retrieval; same policy for every case; no per-case scoring comments in model input'})
data={'version':'friend-style-context-v2','dataset_sha256':hashlib.sha256(source.read_bytes()).hexdigest(),
      'corpus_unchanged':True,'style_anchor_ids':anchor_ids,'per_case_judging_feedback_in_input':False,'records':records}
(OUT/'retrieval.json').write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps({'cases':len(records),'image_references_per_case':5,'supplementary_references_per_case':1,'embedding_index_rebuilt':False}))
