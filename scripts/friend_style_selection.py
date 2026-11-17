"""Shared v2 selection policy for the review run and the local chat runtime."""

ANCHOR_IDS = ['RCV-20261114-001-C011', 'RCV-20261114-001-C012', 'RCV-20261114-001-C013']


def select_reference(retriever, messages):
    # Bound only the style search, never truncate the actual conversation sent to the model.
    text = ' '.join(m['content'] for m in messages if m['role'] == 'user')
    query = '适合回应这段日常聊天的写作表达：' + text[-360:]
    anchors = [next(r for r in retriever.rows if r['id'] == identity) for identity in ANCHOR_IDS]
    ranked = retriever.search(query, top_k=len(retriever.rows), usage='style')
    images = [r for r in ranked if r['source_id'] == 'RCV-20261114-001' and r['id'] not in ANCHOR_IDS][:2]
    other = [r for r in ranked if r['source_id'] != 'RCV-20261114-001'][:1]
    if len(images) != 2 or len(other) != 1:
        raise ValueError('Frozen style snapshot is incomplete')
    return {'query': query, 'style_anchors': anchors, 'style_references': images + other,
            'fact_references': []}
