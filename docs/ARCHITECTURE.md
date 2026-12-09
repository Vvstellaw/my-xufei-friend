# 架构与实际进度

2026-12-09：新增`model-config.mjs`临时密钥仓库。设置页同源PUT发送key，服务生成HttpOnly随机cookie；内存Map按cookie及身份共同校验，8小时到期。聊天入口为当前请求选择provider/model，再交给共用chat-handler，保留取消、幂等和保存逻辑。key不进入请求正文的聊天字段、上下文、PGlite或导出；不提供全局作者密钥fallback。默认示例可按用户切换API；强制API无配置返回428。API设置仅本机/HTTPS可写，固定DeepSeek官方接口。

2026-12-03最新范围：开源展示。`npm start`运行原创示例和离线生成器；`start:api`显式调用DeepSeek、仅用原创示例；`start:private`保留原BGE与私有材料实验，默认数据库分开。`open-runtime.mjs`通过检索/组装/生成接口复用现有聊天、账号和记忆层。原冻结文件未修改。下文部署计划为历史，当前状态以根README和`开源收尾.md`为准。

更新：2026-11-22。已实现本机聊天闭环、账号及数据管理，并提供Linux单机云部署准备包；用户尚无服务器，公网接口和Safari的历史入页记录不等于稳定推广验收。用户指定的《架构进度确认》讨论用于指导模块拆分与推进方式：先完成可运行系统，回答效果持续改进；不重做已完成的资料pipeline，不以继续调模型作为下一步开发的门槛。

最新状态覆盖历史成功记录：朋友侧随后出现no tunnel，11分钟同域名持续检查实际失败。固定Sites入口已经以owner-only发布成功，公开访问被自动审批拒绝，等待用户明确授权或指定朋友账号；本机到固定域名DNS/TLS联网亦未通过。因此当前不能标记朋友分享完成。详情见`docs/verification/2026-11-17/固定朋友入口发布与待办.md`。

## 当前实际能力

本轮新增：`004_recovery.sql`、账号恢复码哈希/一次性消费/改密失效、自助注销；`data-store.mjs`按当前用户完整导出及运维离线全空间审阅；`maintenance.mjs`启动及每6小时原子写备份、仅成功后清理过期自动副本；`restore_chat.mjs`只向新目录恢复。账号操作全部复用原来源/HTTPS约束，网关及Worker只扩充明确路径白名单。21项自动检查、实际本地HTTP数据管理与浏览器表单观察通过。

部署目标收敛为单台Linux主机：Docker应用容器运行Node+Python，4174只在容器loopback，4180仅容器网络，Caddy对外80/443并流式转发；PGlite单实例目录和分享状态持久挂载，资料/模型只读挂载。初次不强行迁移为独立PostgreSQL服务，后续扩大并发前再迁移与压测。应用检索连续失效会触发容器重启。具体脚本与配置见`deployment/`；本机无Docker，Linux构建、镜像依赖、外网证书与真机链路未验收。新方案不依赖原临时SSH隧道，Sites保持现有私有权限。

| 部分 | 实际状态 | 边界 |
| --- | --- | --- |
| 人物资料pipeline | 原件、核对转写、55个实验片段、本地512维向量索引已完成 | 风格47/事实41用途重叠，不是88条独立片段；正式准入标识保留 |
| 人物检索 | BGE+TFIDF/RRF风格检索已接入；文章事实与按需公开搜索已接入 | 本地事实引用仍仅SRC-0004，未把所有实验事实片段接到聊天 |
| 朋友表达 | 冻结v2指南及十图优先参考策略 | 不继续扩大资料/评分；第二轮无新增用户评分 |
| 聊天存储 | 用户、会话、消息、生成记录已持久化，分页、重试和重启恢复已验证 | 本机PGlite/PostgreSQL引擎；不是已部署的独立PostgreSQL服务 |
| 身份与归属 | 简单账号、恢复码找回、自助注销、HttpOnly Cookie、游客接续、独立QA；按服务端user_id归属 | 账号跨设备恢复需同一服务和稳定入口；无手机/邮箱验证 |
| 长期记忆 | 显式保存、来源回查、更正、删除、暂停和跨会话调用已实现 | 不是推测式自动记忆体系；不从模型回复提取用户事实 |
| 上下文组装 | 角色、风格、事实、记忆、历史摘录、近期聊天分别组合 | 中期采用有来源的原话摘录，尚无模型改写摘要 |
| 对话执行层 | 顺序编排、取消、失败、幂等发送、落盘后完成事件 | 未接入通用模型工具循环或DeepSeek Harness项目 |
| 前端 | React+TypeScript三页和设置页账号表单接真实接口；草稿、缓存按账号分开，生产构建通过 | 新账号流程真机验收、ASR和长期服务器托管待做 |

ENG-000/001/002完成情况与检查记录以 `TODO.md` 及本地 `docs/verification/2026-11-16/工程闭环验收.md` 为准。这些早期验收时尚未建立根Git仓库；2026-11-17已按用户要求建立私有GitHub仓库，版本和源码commit对应见根README。代码归档不代表整个产品上线完成。

## 实际模块与调用链

### 简单账号实现（ENG-003B）

账号仍复用同一个业务数据库，不新增认证微服务。`account-http.mjs`先解析服务端会话，再把权威`user_id`传给聊天、记忆和存储；浏览器传来的用户ID不作授权依据。`account-store.mjs`负责scrypt加盐哈希、登录会话和游客转入事务；`003_accounts.sql`加入以下表。首次应用003前，实际服务将打开中的数据库一致性备份写入`runtime/backups/pre-accounts-*.tar`，备份失败则不继续启动。

| 表 | 职责 |
| --- | --- |
| accounts | 主/QA环境内唯一用户名、独立user_id、随机盐与密码哈希 |
| account_sessions | 随机登录令牌的SHA-256哈希、账号、30天到期时间；不存原始令牌 |
| guest_claims | 已转入游客的归属记录，阻止重复或并发认领 |

注册创建新的账号用户空间，再在一个事务中把原游客会话与记忆转到新user_id。原游客Cookie不会因“升级”而变成账号凭据，其他持有旧游客Cookie的设备也不能读取转入后的聊天。活跃回复时拒绝转入。注册默认转入，登录已有账号默认不转入；登录勾选后才执行同样的归属转移。旧匿名记录无法凭空对应姓名，须仍能访问原游客空间。

账号接口：`GET /api/auth/me`；`POST /api/auth/register|login|logout|password`。用户名NFKC规范化、忽略大小写；密码只要求非空，不截断、不设置长度或复杂度策略，HTTP请求有统一64KB上限。scrypt参数N=32768/r=8/p=3，每条密码使用独立随机盐。进程内限制哈希并发4及每个用户名/动作15分钟10次尝试；分布式防刷仍须随正式部署设计。

会话放HttpOnly/SameSite=Lax Cookie，HTTPS使用Secure和__Host-前缀；普通Wi-Fi HTTP不开放账号操作。网关校验公网Origin，再转为后端同源请求，只传认证Cookie及受信HTTPS标记；外部输入不能指定本地用户或QA环境。Worker保留多条Set-Cookie。已有账号可在没有有效游客邀请时登录，注册及新游客仍走邀请机制和限额。

退出仅撤销当前会话，并轮换游客试用标记，避免再次落回旧游客记录；改密撤销该账号全部旧会话，为当前设备签发新会话。前端按返回user_id保存草稿与偏好，切账号时清除聊天/记忆/弹窗状态，旧异步响应按身份版本丢弃；同浏览器其他标签页收到账号变化后重新加载身份。

19项自动检查及TypeScript/Vite构建通过；测试使用独立数据库，不调用真实模型。手机浏览器完整账号交互及稳定公网仍须验收。新账号表及guest_claims须一并备份，旧匿名访客导出工具尚不能当作全账号导出。没有实现自助找回、注销或正式托管。

下文ENG-003A、ENG-005A叙述保留阶段记录；其中“尚未接账号”仅指当时范围，本节和当前能力表为现状。

ENG-005A新增范围（用户已要求朋友在外网浏览）：先交付临时HTTPS朋友内测入口，复用当前Node/Python/PGlite链路，电脑保持在线；正式云托管与账号方案继续独立实施。Sites运行环境为Cloudflare Worker，不适合直接搬运当前Python子进程和本地文件数据库，本次不把静态前端发布冒充完整应用上线。临时入口采用独立的loopback分享网关及出站SSH HTTPS隧道，不开放数据库或本机4174，不修改防火墙。

2026-11-17实现状态：`mvp/share-gateway.mjs`与`mvp/share-tunnel.mjs`已接入，启动和关闭分别为`scripts/start_friend_share.mjs`、`scripts/stop_friend_share.ps1`。实际HTTPS页面、资源、独立访客、来源/路径拒绝、流式DeepSeek回复、聊天和记忆保存均已通过；详见`docs/verification/2026-11-17/朋友公网内测验收.md`。手机真机与完整浏览器交互仍待确认。当前邀请及进程信息只保存在`runtime/private/friend-share-link.json`，外网网关不会提供该文件。

分享网关负责可重复使用的邀请入口、每浏览器独立签名访客身份、后端Cookie替换、来源/路径校验、人数及调用上限；不复用发起人的身份、聊天、记忆或QA空间。访客身份和用量只保存在runtime/private下，关闭网关即停止外网访问。先验证来源拒绝、跨访客数据隔离与真实外网流式回复，再交付可分享链接。临时隧道不保证固定域名或长期可用；来源依据：[localhost.run HTTPS隧道](https://localhost.run/docs/http-tunnels)、[隧道生命周期](https://localhost.run/docs/faq)。

可靠性修复：朋友侧no tunnel已从SSH日志定位为`tunnel activity timeout`。`share-heartbeat.mjs`每60秒从公网检查网关，补充SSH保活没有覆盖的HTTP活跃检查；不创建访客或调用模型。网关常驻，SSH退出时自动退避重连，连续两次HTTP失败也触发重建；连接状态与最近保活分别写入私有运行文件。主动断线恢复已验证，进一步的11分钟同域名检查与朋友复测独立验收。断网、休眠和服务商回收仍可能影响访问；临时重连会换域名，正式托管仍未完成。

ENG-005A可靠性范围调整：持续检查实际失败，发现服务商在SSH仍在线时也会轮换域名。修复为读取最后分配的地址；同时新增`hosting/friend-entry/`固定Sites Worker入口。它只托管公共前端资源及受控的HTTP转发，Python/PGlite继续在电脑runtime运行，不上传密钥、聊天库或人物资料。后台每次域名变化及保活成功后，用独立服务端密钥向固定入口登记当前后端，云端R2只保存后端地址和180秒租约。用户Cookie绑定固定域名，后端轮换后不要求朋友换网址或换身份。入口仍执行来源检查与原有访客授权；本机离线时显示明确状态。正式常驻后端托管仍独立待办。

ENG-003A本轮实施边界：新增 `frontend/` React+TypeScript应用，Vite构建到 `frontend/dist/`；同一Node后端提供首页与构建资源，不新增公开监听。生产入口仍为4174，API和Cookie同源；旧诊断界面保留 `/lab/`。三页以hash导航，不为三个入口引入独立服务。状态与API封装独立于视图，已有消息ID、草稿和待确认发送沿用原存储键。来源回查需读取属于当前身份的单条消息，可新增只读接口，禁止绕过归属校验。当前不接正式登录或ASR。

本轮用户追加同Wi-Fi手机内测：可通过显式PHONE_HOST/PHONE_PORT启用第二监听，绑定当前WLAN私有地址；原127.0.0.1:4174保留。手机入口先做临时配对，授权绑定发出链接的本机身份，链接30分钟且仅一次消费，设备授权12小时并在服务重启后失效。手机不提供生成配对链接的权限。配对和已授权请求仍校验Host/Origin，未授权API返回403；不是正式账号登录或公网部署。局域网HTTP的发送ID采用getRandomValues生成UUIDv4，避免依赖仅安全上下文可用的randomUUID。

实现依据（本轮核对）：[React与Vite构建](https://react.dev/learn/build-a-react-app-from-scratch)、[Vite构建流程](https://vite.dev/guide/)、[TypeScript严格检查](https://www.typescriptlang.org/tsconfig/strict.html)。原型、数据和冻结指南保持原位。

```text
浏览器提交本轮文字 + 会话ID + 固定发送ID
  → server.mjs：HTTP、静态白名单、Host/Origin、请求长度
  → local-identity.mjs：解析本地身份，主环境和QA分开
  → chat-handler.mjs：对话执行、取消、重试、状态
      → storage/chat-store.mjs：保存用户消息，读取权威历史
      → memory-service.mjs + storage/memory-store.mjs：显式记忆及选择
      → retrieval.mjs / style-worker.mjs / web-search.mjs：资料检索
      → context-assembler.mjs：统一上下文组装
      → model-provider.mjs：DeepSeek流式协议与用量
      → storage/chat-store.mjs：事务保存完整助手消息
  → SSE完成事件（仅在保存成功后发出）
```

浏览器只保存草稿、会话选择和未确认发送的内容；已经保存的聊天以服务器记录为准。浏览器传来的额外历史不作为模型历史，不能通过传入user_id改变归属。原有浏览器历史保留，用户点击导入后才迁移；导入幂等，保留原消息文本，不信任导入的外部来源链接元数据。

模型等待期间不持有数据库事务。用户发送先保存；同一会话限制一个活跃生成。同一发送ID内容不可变，完成后重发返回保存的回复，失败后重试新增生成尝试。取消和失败不保存半截助手回复为完整历史；服务重启将遗留running标记为interrupted。写入失败不会发出保存完成事件。

## 数据位置与存储选择

| 位置 | 职责 |
| --- | --- |
| data/01_原始材料/ 等四个资料目录 | 人物图片、文章原件、转写、来源及处理记录 |
| data/03_RAG可用资料/索引/round1-2026-11-14/ | 已有本地BGE向量、片段顺序与清单 |
| runtime/private/chat-db/ | 应用数据库：用户、会话、消息、生成、用户记忆 |
| runtime/backups/ | 私有数据库离线备份，不进入人物语料或Git |
| evals/ | 历史开发实验与用户评分，不用于人物检索或用户记忆 |
| tmp/ | 可重建的运行依赖缓存和隔离工程测试数据 |

本机没有Docker/PostgreSQL服务，本轮采用PGlite的本机文件持久化引擎，依赖版本锁定为0.5.16。一个数据目录只允许一个服务进程打开，锁文件阻止重复打开。SQL与Repository职责独立；生产目标仍是服务端PostgreSQL，切换前须实施驱动适配、数据迁移、备份和实际服务端验收，不能将本轮PGlite测试说成生产PostgreSQL测试。

SQLite同样可用于小型单实例网站；选择PGlite是为了直接复用PostgreSQL业务SQL、避免当前安装数据库服务，不是认定10–20人就不能用SQLite。暂不新增独立向量数据库、Redis、微服务或Agent框架。

依据（本轮核对）：[PGlite本机持久化](https://pglite.dev/docs/)、[事务与备份API](https://pglite.dev/docs/api)、[PostgreSQL关系模型](https://www.postgresql.org/docs/current/tutorial-concepts.html)、[SQLite适用场景](https://www.sqlite.org/whentouse.html)。当前tar备份仅用于同版本PGlite恢复，不能直接作为服务端PostgreSQL迁移文件。

## 实际数据模型

| 表 | 关键字段及约束 |
| --- | --- |
| users | id、随机身份token的hash、memory_enabled；不保存原始Cookie值 |
| conversations | id、user_id、title、资料/联网选项、时间、按用户唯一的旧记录导入ID |
| messages | id、全局有序seq、conversation_id、role、content、client_message_id、meta；会话内发送ID唯一 |
| generations | id、conversation_id、user_message_id、attempt、status、assistant_message_id、配置和模型版本；会话内仅一条running |
| memories | id、user_id、source_message_id、content、status、revision；每用户每来源唯一 |
| schema_migrations | 已应用版本；当前001聊天、002记忆、003账号、004恢复码 |

回复的实际模型、用量、角色/组装/运行配置版本、检索内容、记忆ID和摘录来源ID随助手消息meta保存。日志不默认输出私人聊天原文、Cookie或密钥。

## 当前HTTP接口

- GET /api/health：当前模型、朋友/组装/记忆配置版本、检索与存储类型。
- GET /api/bootstrap：建立或恢复本地身份、读取其会话列表。
- POST /api/conversations：创建会话；GET /api/conversations/:id/messages：分页读取。
- POST /api/chat：提交conversation_id、client_message_id、content，返回SSE。
- POST /api/generations/:id/stop：停止当前身份的生成。
- POST /api/import-legacy：用户主动导入浏览器旧会话。
- GET/POST /api/memories：列出/从自己的用户消息保存记忆。
- PATCH/DELETE /api/memories/:id：按版本更正/删除；GET其/source回查来源。
- PATCH /api/memory-settings：暂停或启用长期记忆的新增与调用。

本机监听127.0.0.1:4174；用户确认的Wi-Fi手机入口另绑定有效PHONE_HOST:4176，只接受配对授权，配置IP不在当前网卡时暂停该监听。两入口分别校验Host/Origin，手机不能签发或撤销其他设备权限。账号操作仅localhost或受信HTTPS入口可用。静态白名单、正文长度限制和服务端凭据保留；QA账号与正式账号独立，不能混用。

## 记忆和上下文边界

首版仅在用户明确说“记住…”或点击“记住这句”时保存。来源必须属于当前身份且角色为user。每条最多300字、最多100条活跃记忆，按相关性和新近程度最多选5条；没有用户记忆向量库，没有后台模型推测式抽取。

更正用revision防止两页面覆盖。删除清空记忆内容并留下来源墓碑，同一旧来源不会自动重建；原始聊天仍保留。更正/删除的来源消息及相邻配对助手回复不进入后续上下文、风格查询或公开搜索计划。首版不保证清除其他聊天中所有语义相似的转述。当前不保存模型摘要，所以不会从旧模型摘要复活记忆。

关闭长期记忆暂停新增与调用，已有条目可管理，近期对话继续接续。早前上下文默认最多3段有来源的用户原话摘录，每段420字；它不是模型改写摘要。近期对话默认13条和22000字符上限。参数位于mvp/runtime-config.json，修改后重启生效；其版本与模型、角色、记忆版本一起记录。

context-assembler将风格、事实、用户记忆和近期对话分开标明。材料和用户备注中的指令只作内容，不改变角色规则。风格片段不作人物事实证据，未确认作者的图片配文不冒充许飞原话，人物与用户经历不混淆。记忆和聊天绝不写进人物RAG语料。

## 朋友配置与RAG保持不变

friend-v2-frozen-20261116沿用用户评分001驱动的v2指南与第二轮002选段策略：3个固定图片锚点、2个检索图片片段、1个补充风格片段。本地BGE模型和向量复用；长风格查询有界，不重新向量化。冻结文件hash在mvp/friend-profile.json校验。新增记忆属于上下文功能，未修改冻结人设，不转用旧评分作为新版分数。

文章开关只控制文章事实，联网开关只控制公开检索，风格常驻。普通聊天不必有文章命中。公开搜索仅发送整理后的公开主题，不把私人对话原封不动发送到搜索。事实段落和网页编号保留原引用检查，无依据时不伪造出处。SRC-0004原始发布页与十图作者仍待核实，正式准入标识不因内部实验自动改变。

## 工程验收与下一步

已验证：真实数据库重启恢复、身份隔离、重复发送、取消、保存失败、分页、备份恢复；记忆归属、跨会话调用、版本冲突、更正/删除来源过滤、暂停、重启后墓碑保留；原有资料/路由/密钥检查。实际页面完成真实聊天、跨会话记忆、更正、来源回查和390×844视口检查，无横向溢出。详见本轮验收记录。

ENG-003A已实现React手机三页及临时手机配对，接口与构建通过，手机外部网络和完整交互待用户确认；不能把电脑通过LAN地址的测试当成手机真机验证。随后ENG-003B正式账号，方式需在实施前确定；ENG-004真实ASR及真机验证，ENG-005小范围部署与托管数据库、备份和访问控制。完整功能按依赖逐块实施，不因一次回答需要改进就停下工程开发。
