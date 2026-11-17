"""Local Chinese embedding index and source-retrieval evaluation for round one.

This deliberately does not send user material to a chat API or alter the live app.
"""
from __future__ import annotations

import argparse
from collections import Counter
from datetime import datetime, timezone
import hashlib
import importlib.metadata
import json
import math
import os
from pathlib import Path
import re
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
RUNTIME = ROOT / "tmp/pipeline-runtime/site-packages"
CACHE = ROOT / "tmp/pipeline-runtime/models"
BATCH = "round1-2026-11-14"
PREPARED = ROOT / "data/02_整理工作区/批次结果" / BATCH
INDEX = ROOT / "data/03_RAG可用资料/索引" / BATCH
EVAL = ROOT / "evals/pipeline-round1-20261114"
MODEL = "BAAI/bge-small-zh-v1.5"
INSTRUCTION = "为这个句子生成表示以用于检索相关文章："
VERSION = "round1-local-bge-rrf-v1"


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def read_jsonl(path: Path) -> list[dict]:
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def write_json(path: Path, value) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def relative(path: Path) -> str:
    return path.relative_to(ROOT).as_posix()


def environment():
    if not RUNTIME.exists():
        raise RuntimeError("请先按本轮说明安装项目内fastembed运行库")
    sys.path.insert(0, str(RUNTIME))
    os.environ.setdefault("HF_HOME", str(ROOT / "tmp/pipeline-runtime/hf-home"))
    os.environ.setdefault("HF_HUB_DISABLE_IMPLICIT_TOKEN", "1")
    os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
    os.environ.setdefault("HF_HUB_DISABLE_PROGRESS_BARS", "1")
    from fastembed import TextEmbedding
    import numpy as np
    return TextEmbedding, np


def load_model():
    TextEmbedding, np = environment()
    model = TextEmbedding(model_name=MODEL, cache_dir=str(CACHE), threads=2,
                          providers=["CPUExecutionProvider"])
    return model, np


def tokenizer_check(texts: list[str]) -> dict:
    from tokenizers import Tokenizer
    candidates = sorted(CACHE.rglob("tokenizer.json"))
    if not candidates:
        raise RuntimeError("模型已加载但无法找到tokenizer，不能确认是否发生截断")
    tokenizer = Tokenizer.from_file(str(candidates[0]))
    tokenizer.no_padding()
    tokenizer.no_truncation()
    counts = [len(tokenizer.encode(text).ids) for text in texts]
    if any(count > 512 for count in counts):
        raise ValueError(f"片段超过模型512token上限，须按自然句重新分组：{[(i,n) for i,n in enumerate(counts) if n>512]}")
    return {"max_tokens": max(counts, default=0), "limit": 512, "silent_truncation": False}


def load_chunks():
    rows = read_jsonl(PREPARED / "chunks.jsonl")
    unique = {}
    for row in rows:
        identity = row.get("id") or row.get("chunk_id")
        if not identity or not row.get("text") or not row.get("source_id"):
            raise ValueError("片段缺少ID、来源或正文")
        if not row.get("experiment_index_allowed"):
            continue
        if row.get("uncertainty") or "[无法辨认]" in row["text"]:
            raise ValueError(f"不确定片段不能自动进入索引：{identity}")
        if identity in unique and unique[identity]["text"] != row["text"]:
            raise ValueError(f"重复片段ID对应不同内容：{identity}")
        unique[identity] = {**row, "id": identity}
    if not unique:
        raise ValueError("没有内部实验可用片段")
    return list(unique.values())


def model_files() -> list[dict]:
    return [{"path": relative(path), "bytes": path.stat().st_size, "sha256": sha(path)}
            for path in sorted(CACHE.rglob("*")) if path.is_file()
            and (path.suffix in {".onnx", ".json", ".txt"} or path.name.endswith(".onnx_data"))]


def build():
    started = time.monotonic()
    chunks = load_chunks()
    model, np = load_model()
    texts = [str(row.get("title") or row["source_id"])[:70] + "\n" + row["text"] for row in chunks]
    token_check = tokenizer_check(texts)
    vectors = np.asarray(list(model.embed(texts, batch_size=16)), dtype=np.float32)
    if vectors.shape != (len(chunks), 512) or not np.isfinite(vectors).all():
        raise ValueError(f"向量数量／维度／数值异常：{vectors.shape}")
    norms = np.linalg.norm(vectors, axis=1, keepdims=True)
    if not (norms > 0).all():
        raise ValueError("出现零向量")
    vectors = vectors / norms
    INDEX.mkdir(parents=True, exist_ok=True)
    np.save(INDEX / "embeddings.npy", vectors, allow_pickle=False)
    write_json(INDEX / "chunk_ids.json", [row["id"] for row in chunks])
    manifest = {
        "version": VERSION, "scope": "user_authorized_internal_round1_experiment",
        "formal_release": False, "built_at_utc": datetime.now(timezone.utc).isoformat(),
        "model_name": MODEL, "inference": "local_cpu", "dimension": 512,
        "query_instruction": INSTRUCTION, "chunk_count": len(chunks),
        "source_ids": sorted({row["source_id"] for row in chunks}),
        "input_chunks_path": relative(PREPARED / "chunks.jsonl"),
        "input_chunks_sha256": sha(PREPARED / "chunks.jsonl"),
        "vectors_path": relative(INDEX / "embeddings.npy"),
        "vectors_sha256": sha(INDEX / "embeddings.npy"),
        "chunk_ids_sha256": sha(INDEX / "chunk_ids.json"),
        "tokenization_check": token_check, "document_vectors_l2_normalized": True,
        "retrieval": {"dense": "cosine", "sparse": "character_bigrams_tfidf_cosine",
                      "fusion": "equal_weight_reciprocal_rank_fusion", "rrf_constant": 60,
                      "usage_filter": True, "scores_are_not_fact_confidence": True},
        "library_versions": {name: importlib.metadata.version(name) for name in ["fastembed", "onnxruntime", "tokenizers", "numpy"]},
        "model_files": model_files(), "script_sha256": sha(Path(__file__)),
        "elapsed_seconds": round(time.monotonic() - started, 2),
        "chat_api_calls": 0, "documents_uploaded_for_embedding": False,
        "evaluation_gold_in_index": False,
    }
    write_json(INDEX / "manifest.json", manifest)
    print(json.dumps({"built": relative(INDEX), "chunks": len(chunks), "dimension": 512,
                      "sources": manifest["source_ids"], "tokenization": token_check}, ensure_ascii=False))


def tokens(text: str) -> Counter:
    flat = re.sub(r"[^0-9a-z\u4e00-\u9fff]", "", text.lower())
    return Counter([flat[index:index+2] for index in range(len(flat)-1)]
                   + re.findall(r"[a-z0-9]+", text.lower()))


class Retriever:
    def __init__(self):
        self.manifest = json.loads((INDEX / "manifest.json").read_text(encoding="utf-8"))
        if sha(PREPARED / "chunks.jsonl") != self.manifest["input_chunks_sha256"]:
            raise ValueError("片段快照已变，须先重建向量索引")
        if sha(INDEX / "embeddings.npy") != self.manifest["vectors_sha256"]:
            raise ValueError("向量文件校验不一致")
        self.rows = load_chunks()
        ids = json.loads((INDEX / "chunk_ids.json").read_text(encoding="utf-8"))
        if ids != [row["id"] for row in self.rows]:
            raise ValueError("向量与片段ID顺序不一致")
        self.model, self.np = load_model()
        self.vectors = self.np.load(INDEX / "embeddings.npy", allow_pickle=False)
        self.counters = [tokens(str(row.get("title") or row["source_id"]) + " " + row["text"]) for row in self.rows]
        frequencies = Counter(term for counts in self.counters for term in counts)
        self.idf = {term: math.log((len(self.rows)+1)/(freq+1))+1 for term, freq in frequencies.items()}

    def search(self, query: str, *, top_k: int = 5, usage: str = "all") -> list[dict]:
        np = self.np
        tokenizer_check([INSTRUCTION + query])
        query_vector = np.asarray(list(self.model.embed([INSTRUCTION + query]))[0], dtype=np.float32)
        query_vector = query_vector / np.linalg.norm(query_vector)
        dense = self.vectors @ query_vector
        query_counts = tokens(query)
        query_weights = {term: (1+math.log(count))*self.idf.get(term, 0) for term, count in query_counts.items()}
        query_norm = math.sqrt(sum(weight*weight for weight in query_weights.values()))
        sparse = []
        for counts in self.counters:
            weights = {term: (1+math.log(count))*self.idf[term] for term, count in counts.items()}
            norm = math.sqrt(sum(weight*weight for weight in weights.values()))
            dot = sum(weight*weights.get(term, 0) for term, weight in query_weights.items())
            sparse.append(dot/(norm*query_norm) if norm and query_norm else 0)
        candidates = [i for i, row in enumerate(self.rows) if usage == "all" or usage in row.get("usage", [])]
        dense_ranks = {i: rank for rank, i in enumerate(sorted(candidates, key=lambda i: (-dense[i], i)), 1)}
        positive_sparse = [i for i in candidates if sparse[i] > 0]
        sparse_ranks = {i: rank for rank, i in enumerate(sorted(positive_sparse, key=lambda i: (-sparse[i], i)), 1)}
        fusion = {i: (0.5 if positive_sparse else 1)/(60+dense_ranks[i])
                  + (0.5/(60+sparse_ranks[i]) if i in sparse_ranks else 0) for i in candidates}
        ordered = sorted(candidates, key=lambda i: (-fusion[i], i))[:top_k]
        return [{"rank": rank, "id": self.rows[i]["id"], "source_id": self.rows[i]["source_id"],
                 "text": self.rows[i]["text"], "usage": self.rows[i].get("usage"),
                 "source_type": self.rows[i].get("source_type"), "locator": self.rows[i].get("locator"),
                 "source_path": self.rows[i].get("source_path"),
                 "quote_as_person_allowed": self.rows[i].get("quote_as_person_allowed", False),
                 "score": round(fusion[i], 8), "dense_score": round(float(dense[i]), 6),
                 "sparse_score": round(sparse[i], 6)} for rank, i in enumerate(ordered, 1)]


def evaluate(split: str):
    freeze = json.loads((EVAL / "freeze.json").read_text(encoding="utf-8"))
    filename = "dev.jsonl" if split == "dev" else "holdout.v1.jsonl"
    dataset_path = EVAL / filename
    expected = next(item for item in freeze["datasets"] if item["path"].endswith(filename))
    if sha(dataset_path) != expected["sha256"]:
        raise ValueError("评测文件与冻结hash不同")
    output = EVAL / "runs" / ("dev.retrieval.json" if split == "dev" else "holdout.v1.retrieval.json")
    if split == "holdout" and output.exists():
        raise ValueError("留出题已运行过，不重复运行或据此调整后复报同一版本")
    retriever = Retriever()
    records = []
    for case in read_jsonl(dataset_path):
        eligible = case.get("scoring_mode") == "auto_retrieval" and case.get("scoring", {}).get("retrieval", {}).get("eligible")
        if not eligible:
            records.append({"id": case["id"], "type": case["type"], "status": "not_run_requires_model_response_and_human_review"})
            continue
        query = next(message["content"] for message in reversed(case["messages"]) if message["role"] == "user")
        results = retriever.search(query, top_k=5, usage="fact" if case["type"] == "grounded_fact" else "all")
        found = {result["source_id"] for result in results}
        gold = set(case.get("expected_source_ids", []))
        hit = bool(gold & found) if case.get("expected_source_match_mode") != "all" else gold <= found
        records.append({"id": case["id"], "type": case["type"], "query": query,
                        "status": "retrieval_only", "hit_at_5": hit,
                        "expected_source_ids": sorted(gold), "retrieved_source_ids": sorted(found), "results": results,
                        "response_quality_scored": False})
    scored = [row for row in records if row.get("status") == "retrieval_only"]
    report = {"split": split, "run_at_utc": datetime.now(timezone.utc).isoformat(),
              "dataset_sha256": sha(dataset_path), "freeze_sha256": sha(EVAL / "freeze.json"),
              "index_manifest_sha256": sha(INDEX / "manifest.json"),
              "snapshot": retriever.manifest["input_chunks_sha256"], "version": VERSION,
              "metric": "source_hit_at_5_not_answer_accuracy", "eligible_cases": len(scored),
              "hits": sum(row["hit_at_5"] for row in scored),
              "hit_rate": sum(row["hit_at_5"] for row in scored)/len(scored) if scored else None,
              "manual_response_cases_not_run": len(records)-len(scored), "chat_api_calls": 0,
              "gold_used_for_scoring_only": True, "records": records}
    write_json(output, report)
    print(json.dumps({key: value for key, value in report.items() if key != "records"}, ensure_ascii=False))


def main():
    parser = argparse.ArgumentParser()
    modes = parser.add_mutually_exclusive_group(required=True)
    modes.add_argument("--prepare-model", action="store_true")
    modes.add_argument("--build", action="store_true")
    modes.add_argument("--query")
    modes.add_argument("--evaluate", choices=["dev", "holdout"])
    parser.add_argument("--usage", choices=["all", "style", "fact"], default="all")
    args = parser.parse_args()
    if args.prepare_model:
        load_model()
        print(json.dumps({"model_ready": MODEL, "cache": relative(CACHE)}, ensure_ascii=False))
    elif args.build:
        build()
    elif args.query:
        print(json.dumps(Retriever().search(args.query, usage=args.usage), ensure_ascii=False, indent=2))
    else:
        evaluate(args.evaluate)


if __name__ == "__main__":
    main()
