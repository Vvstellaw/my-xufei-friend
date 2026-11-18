# 本地数据维护脚本

账号版本固定入口资源更新：先在项目根目录运行`npm run build`，再运行`node scripts/sync_friend_entry_assets.mjs`。后者只复制公开HTML/JS/CSS到`hosting/friend-entry/worker/assets.json`；然后在入口项目中构建、校验并通过Sites原有私有发布流程更新。它不包含密钥或聊天库，也不改变网站访问权限。

第一轮新增 pipeline_round1.py（原件／已核对视觉转写到文字、定位与片段）和 index_pipeline_round1.py（本地中文向量、混合检索与开发来源评测）。输入、排除规则和复现命令见 [完成报告](../data/02_整理工作区/批次结果/round1-2026-11-14/完成报告.md)。项目内依赖和模型缓存在 tmp/pipeline-runtime/。

`collect_public_sources.mjs` 定向采集明确的公开地址，仅保存原始HTTP响应和请求日志，不清洗或导入RAG。配置放在 `data/04_管理记录/采集记录/批次/candidates.json`，每个目标指定 `storage_directory`，或使用 `原始材料目录.json` 中已有材料的位置。原件写入 `01_原始材料` 对应中文材料文件夹；请求日志写入其 `采集记录/attempt-编号`。重复采集生成新文件，不覆盖原件，不再创建inbox。

先做不联网、不写文件的配置检查：

```powershell
node scripts/collect_public_sources.mjs batch-2026-11-14-001 --check-config
```

实际采集去掉 `--check-config`。指定单项时在批次后加 `COL-编号`。历史日志字段按旧批次路径保留，新记录明确标注 `path_base=project_root`。

`build_material_catalog.py` 只读取 `data/02_整理工作区/阅读稿/*/metadata.json`，生成同工作区的 `资料目录.html` 和每篇阅读页。它不扫描原始材料、评测或整个项目，也不改原件或放行状态。

```powershell
python scripts/build_material_catalog.py
python scripts/validate_materials.py
node mvp/knowledge-check.mjs
```

Python可使用本机现有解释器或随应用提供的 `C:/Users/stellaw/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe`。以上检查不调用真实模型API。服务运行时可另执行 `node mvp/smoke.mjs`，不加 `--live`。

`reorganize_data_20261114.py` 是已执行的一次性目录迁移脚本，新材料不需要重跑。旧临时导入脚本 `tmp/article-ingest/finalize.py` 已停用，避免重建旧目录。
