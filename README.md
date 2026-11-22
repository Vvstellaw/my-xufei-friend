# 我的一个许飞朋友

一个参考公开表达资料构建的中文 AI 朋友工程：文字聊天、文学表达、明确保存的用户记忆，以及独立的资料检索与对话运行层。

**当前版本：`v0.5.0-alpha.1` · 2026-11-22 · 部署准备Alpha。** 账号、数据管理与单机云部署包已实现；用户尚无服务器，Linux容器及公网最终验收未完成，当前不能声称已上线。AI回复不代表许飞本人。

## 当前特性

| 模块 | 已实现 | 当前边界 |
| --- | --- | --- |
| 聊天界面 | React + TypeScript三页：聊天、记忆、设置；历史、草稿、分页、流式、停止、重试和来源查看 | 完整手机交互仍待验收 |
| 对话runtime | Node编排、模型适配、统一上下文组装、失败处理和保存完成事件 | 真实生成调用DeepSeek API |
| 聊天存储 | PGlite本地PostgreSQL引擎；会话、消息、生成状态、归属校验、幂等与备份 | 不是已托管的服务端PostgreSQL |
| 用户记忆 | 显式保存、来源、更正、删除、暂停、跨会话调用 | 不进行推测式自动记忆提取 |
| 资料与表达 | 原本地资料pipeline、55片段索引、BGE/TFIDF/RRF风格检索；文章事实及按需公开搜索 | 私有资料与模型缓存不随仓库上传 |
| 身份 | 用户名/密码、游客接续、跨设备恢复、改密、一次性恢复码找回、密码确认注销 | 无手机/邮箱验证；30天登录会话；密码与恢复码均丢失时不能仅凭自称找回 |
| 分享入口 | 实验性HTTPS网关、保活、重连、域名轮换识别；固定Sites入口源码及私有部署 | **朋友侧出现过no tunnel；固定入口开放授权和网络连通未解决** |
| 工具 | 当前身份完整导出、离线全空间审阅、自动备份与新目录恢复、数据pipeline及评测 | 11月17日下午记录在已查三个库中仍未找到，不能凭导出恢复未落盘消息 |
| 云部署 | Linux Docker/Compose、Caddy固定HTTPS、私有挂载、健康检查与故障重启、部署包及文件哈希清单 | 尚无Docker/服务器，未构建容器或通过公网验收；默认20人邀请内测 |

角色表达配置单独冻结为`friend-v2-frozen-20261116`，不与应用版本混淆。现阶段不继续扩大人物资料或调参。

## 版本更新记录

| 版本 | 日期 | 主要内容 | 状态与commit对应 |
| --- | --- | --- | --- |
| [v0.5.0-alpha.1](https://github.com/Vvstellaw/my-xufei-friend/tree/v0.5.0-alpha.1) | 2026-11-22 | 恢复码、注销、全量导出、自动备份、全库补查、Linux部署包及购买建议 | 部署准备Alpha；精确commit由同名tag绑定 |
| [v0.4.0-alpha.1](https://github.com/Vvstellaw/my-xufei-friend/tree/v0.4.0-alpha.1) | 2026-11-18 | 简单账号、游客接续、跨账号隔离、跨设备登录、改密；PRD与上线检查 | Alpha；精确源码commit由同名tag绑定 |
| [v0.3.0-alpha.1](https://github.com/Vvstellaw/my-xufei-friend/tree/v0.3.0-alpha.1) | 2026-11-17 | 首次GitHub完整代码快照；React三页、对话持久化、显式记忆、上下文组装、检索与实验性分享入口 | Alpha；源码commit [41a65ed](https://github.com/Vvstellaw/my-xufei-friend/commit/41a65ed67b124f3a2e42256ff543d316a3daae7b) |

完整变更、历史本地研发记录和限制见[CHANGELOG](CHANGELOG.md)；本次特性、检查与上传范围见[版本快照说明](docs/releases/v0.3.0-alpha.1.md)。此前本地package版本`0.2.0`不是已发布的GitHub版本，本仓库没有补造历史commit或tag。

首版源码快照commit：`41a65ed67b124f3a2e42256ff543d316a3daae7b`。已有tag保持不变；本轮使用独立的`v0.5.0-alpha.1` tag。

查看精确commit：

```powershell
git rev-parse 'v0.5.0-alpha.1^{commit}'
git show --stat v0.5.0-alpha.1
```

## 技术链路

![许飞式朋友 AI 聊天产品技术架构：离线数据建设、在线对话与检索、生成与返回](docs/images/architecture-mvp-rag.png)

上图为整体设计示意。当前后端使用Node.js，GitHub归档代码与说明，人物原件和私有数据保存在本地；实际实现与待办见[架构说明](docs/ARCHITECTURE.md)。

```mermaid
flowchart LR
  A[React聊天页面] --> B[Node对话runtime]
  B --> C[用户空间与聊天存储]
  B --> D[显式记忆与历史选择]
  B --> E[资料检索与事实核对]
  D --> F[上下文组装]
  E --> F
  F --> G[DeepSeek适配器]
  G --> H[流式回复与完整保存]
```

人物资料、用户聊天和评测记录分开管理。用户聊天不会自动进入人物RAG资料库。

## 目录

| 目录 | 内容 |
| --- | --- |
| `frontend/` | React、TypeScript、Vite真实前端 |
| `mvp/` | runtime、模型适配、上下文、存储、记忆、检索、配对与分享网关 |
| `scripts/` | pipeline、导出、备份、验证与分享工具 |
| `tests/` | 存储、运行层、记忆、前端状态、流式、配对和分享检查 |
| `hosting/friend-entry/` | 独立Sites Worker固定入口源码；根仓库内作为普通源码保存 |
| `prototype/` | 使用模拟数据的可点击原型 |
| `portfolio/` | 项目作品集的模板、内容及构建代码；生成HTML不上传 |
| `docs/` | PRD、设计、架构、工程笔记及版本记录 |
| `data/` | 仓库仅保留目录说明，人物原件和索引仍在本地 |
| `runtime/` | 仓库保留说明；真实数据库、身份凭据和导出不上传 |

## 本地运行

需要Node.js **24.22.1或以上**。这是代码快照，不包含人物资料、向量索引、Python依赖、模型权重或私有验收输入。完整检索后端启动前，需在本地恢复原资料目录、`tmp/pipeline-runtime/`及模型缓存；冻结文件要求见`mvp/friend-profile.json`和[脚本说明](scripts/README.md)。缺少这些资料时，不应声称完整链路可直接运行。

安装依赖、构建前端：

```powershell
npm ci --ignore-scripts
npm run build
```

配置本地`.env.local`，只从[.env.example](.env.example)复制变量名并填写自己的密钥。真实密钥不能提交。

准备资料和Python运行库后启动：

```powershell
node mvp/server.mjs
```

默认电脑入口为`http://127.0.0.1:4174/`，旧诊断页为`/lab/`。业务数据库默认位于`runtime/private/chat-db/`，只允许一个后端打开；不要在运行中移动数据库内部文件。构建资源改变后需要重启后端刷新静态白名单。

进入**设置 → 注册账号/登录已有账号**即可测试。密码只要求填写，不设长度或复杂度策略。注册默认把当前游客已保存的聊天与记忆转入账号；登录已有账号默认不合并，需主动勾选。退出后进入新的游客空间，改密会使其他设备旧会话失效。账号在同一后端及稳定入口下跨设备恢复，不会自动找到旧匿名浏览器或其他临时域名的记录。

账号操作支持电脑localhost及可信HTTPS代理入口；旧Wi-Fi HTTP配对仅用于游客。登录后可生成离线恢复码，忘记密码时一次性重设；改密或使用恢复码都会废止旧恢复码。注销需密码及用户名确认，删除在线库中的当前账号数据，备份副本处理见[数据说明](frontend/public/privacy.html)。密码、会话与恢复码只存哈希，均不上传GitHub。

待应用003/004迁移前会自动备份。服务启动及每6小时生成自动备份，保留7天；升级前/人工备份单独管理。`node scripts/restore_chat.mjs <backup.tar> <新空目录>`用于不覆盖原库的恢复。服务器上仍需异机副本。

## 准备云部署

用户当前没有服务器，本轮只准备包与购买建议，不自动开通付费服务。执行`npm run deploy:prepare`，生成私有目录`runtime/private/deployment/`中的目录和tar.gz；含源码、冻结运行资料、离线模型与SHA-256清单，不含密钥、账号、旧聊天库或Windows Python依赖。包内`deployment/README.md`描述Linux构建、配置、旧库迁移、回滚与最后验收。

建议先按月购买Linux x86_64的2核4GB轻量实例和自己的域名；详见[购买建议](docs/服务器购买建议.md)和[部署说明](deployment/README.md)。本机没有Docker，不能把脚本语法检查当作Linux镜像构建通过。新方案直接使用自己的域名和服务器，不继续依赖临时SSH隧道；已有Sites入口仍保持私有。

只看模拟原型，无需API密钥：

```powershell
node prototype/server.mjs
```

作品集源码在`portfolio/`；`node portfolio/build.mjs`需要本地原始文档和验收材料，仓库未附带完整原件。旧本地运行细节保留在[历史说明](docs/本地运行与历史说明.md)，当前状态以本README和TODO为准。

## 检查

无需真实模型调用的独立检查：

```powershell
npm run build
npm run test:accounts
node --test tests/storage.test.mjs tests/frontend-store.test.mjs tests/frontend-stream.test.mjs tests/phone-access.test.mjs tests/share-gateway.test.mjs
node --test hosting/friend-entry/tests/entry.test.mjs
```

存储等检查使用`tmp/`中的独立测试数据库。记忆、完整runtime、冻结配置及资料检索检查还需要原本地资料：

```powershell
node --test tests/memory.test.mjs tests/chat-runtime.test.mjs
node mvp/friend-profile-check.mjs
node mvp/knowledge-check.mjs
```

`node mvp/smoke.mjs`需要后端已启动；加`--live`才进行真实模型调用。`scripts/check_friend_share.mjs`也会调用一次真实模型并创建测试访客；请先阅读脚本说明及当前分享状态。

## 当前不能直接推广的原因

1. 临时隧道会超时或轮换域名，朋友已经遇到无法访问。固定入口仍仅本人可访问，完整公开链路尚未验证成功；账号Cookie也需要稳定域名。
2. 全空间导出与三个已知库补查已完成，但11月17日下午记录仍未找到；不声称恢复了这批消息。
3. 恢复码、注销和数据说明已提供；公开运营的联系渠道、异机备份及真实手机完整流程仍须落实。
4. 后端尚未常驻托管，Linux构建/固定域名/证书/外网端到端待服务器后执行。ASR未交付，首发建议明确为纯文字邀请内测。

下一步是购买并配置服务器及域名，然后部署与最终验收；详见[上线前检查](docs/上线前检查.md)、[实施清单](TODO.md)和[实际架构](docs/ARCHITECTURE.md)。

## 上传与数据边界

此仓库用于保存代码版本，不替代本机完整备份。`.gitignore`排除了`.env`及密钥、`runtime/private/`、数据库和备份、访客身份和邀请、对话导出、用户评分原件、人物材料、模型缓存、依赖和生成产物。第三方内容没有因代码上传而自动获准公开发布。

原始数据保留在原本地目录；无需为本次上传搬动、删除或重新清洗。推广准备与下午数据核查继续跟进。
