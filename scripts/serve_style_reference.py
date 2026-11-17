"""Read-only local embedding worker. JSON lines; no chat API or eval access."""
import json
import os
import sys

os.environ['HF_HUB_OFFLINE'] = '1'
os.environ['HF_HUB_DISABLE_TELEMETRY'] = '1'
sys.stdin.reconfigure(encoding='utf-8')
sys.stdout.reconfigure(encoding='utf-8')

from index_pipeline_round1 import Retriever
from friend_style_selection import select_reference


def emit(value):
    print(json.dumps(value, ensure_ascii=False), flush=True)


try:
    retriever = Retriever()
except Exception:
    emit({'ready': False, 'error': 'local_style_index_unavailable'})
    sys.exit(1)
emit({'ready': True})
for line in sys.stdin:
    identity = None
    try:
        request = json.loads(line)
        identity = request['id']
        emit({'id': identity, 'reference': select_reference(retriever, request['messages'])})
    except Exception:
        # No private input, traceback or system path in protocol output.
        emit({'id': identity, 'error': 'style_selection_failed'})
