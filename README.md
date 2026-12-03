# 我的一个许飞朋友

[![Checks](https://github.com/Vvstellaw/my-xufei-friend/actions/workflows/ci.yml/badge.svg)](https://github.com/Vvstellaw/my-xufei-friend/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

一个中文AI朋友的开源产品工程：React手机聊天界面、流式对话、可靠保存、显式长期记忆、账号及数据管理。

**v0.6.0 · 2026-12-03 · 开源展示版。** 项目从公网推广计划调整为个人开源学习与作品展示，不提供公共聊天服务。默认可本地离线运行，无需API密钥、Python、人物资料或云服务器。项目不是许飞本人或官方服务，开源示例均为原创虚构内容。

## 快速运行

需要Node.js **24.22.1或更新的24.x**及npm。

```sh
git clone https://github.com/Vvstellaw/my-xufei-friend.git
cd my-xufei-friend
npm ci --ignore-scripts
npm run build
npm start
```

打开 **http://127.0.0.1:4177/**。页面顶部和回复标明“离线演示”。固定回复用于体验流式、保存、记忆和账号流程，不代表大模型效果。默认不调用外部模型或搜索；首次安装依赖仍需联网。

1. 发送“今天有点累”，观察流式回复，刷新后查看保存记录。
2. 发送“记住：我喜欢热茶。”，到记忆页回查、更正、暂停或删除。
3. 在设置页注册并带入游客记录，退出后重新登录。
4. 导出全部记录、生成离线恢复码，或用密码和用户名确认注销。

演示数据库位于`runtime/private/demo-chat-db/`，与历史实验库分开。聊天与记忆按服务端user_id归属，草稿按用户空间存放在浏览器。账号密码策略为MVP实验版，只要求非空。

## 可选：自己的DeepSeek API

复制`.env.example`为`.env.local`，填写自己的`DEEPSEEK_API_KEY`，端口保留4177；停止离线服务后运行：

```sh
npm run start:api
```

API模式会将必要的当前消息、历史、记忆和原创示例参考发往DeepSeek，产生供应商计费；默认不调用公开搜索。密钥只放服务端，不能提交Git。此模式使用原创示例，数据库为`runtime/private/api-chat-db/`，不自动载入原人物资料或聊天。模型通过`DEEPSEEK_MODEL`配置，可用性与价格以[官方文档](https://api-docs.deepseek.com/quick_start/pricing/)为准。

## 已实现与边界

| 模块 | 能力 | 边界 |
| --- | --- | --- |
| 界面 | React/TypeScript/Vite；聊天、记忆、设置；流式、停止、重试、分页、草稿、来源 | 手机尺寸可体验，未承诺所有真机兼容 |
| runtime | 服务端权威历史、幂等、上下文组装、取消/失败、完整落盘后完成事件 | 离线示例与真实API明确分开 |
| 存储 | PGlite本地PostgreSQL引擎；用户、会话、消息、生成、记忆 | 单实例文件数据库，非托管PostgreSQL |
| 记忆 | 显式保存、来源、更正、删除、暂停、跨会话选择 | 无推测式自动提取或模型摘要 |
| 账号 | 注册/登录、游客接续、退出、改密、一次性恢复码、注销 | 简化密码策略，无手机/邮箱验证 |
| 数据 | 当前身份完整导出、离线全库审阅、自动备份、新目录恢复 | 备份副本不因注销立即清除 |
| 检索实验 | 原BGE/TFIDF/RRF与55片段索引设计 | 原件、OCR、向量、模型不公开；默认使用原创关键词示例 |
| 部署资料 | 旧网关、隧道、Sites Worker及Linux配置 | 历史研发记录；未完成正式托管验收 |

ASR、稳定公网运营、生产安全审计及商业化不在本次开源交付范围。`package.json`的`private: true`用于防止误发npm包，与GitHub可见性无关。

## 架构

![项目技术架构](docs/images/architecture-mvp-rag.png)

上图为历史MVP→RAG设计示意。实际后端为Node.js；开源模式复用对话、账号、记忆和存储，替换人物材料、检索和生成适配器。

```mermaid
flowchart LR
  UI[React聊天 / 记忆 / 设置] --> Runtime[Node对话runtime]
  Runtime --> DB[PGlite用户与历史]
  Runtime --> Memory[显式记忆与归属]
  Runtime --> Context[上下文组装]
  Examples[原创示例参考] --> Context
  Memory --> Context
  Context --> Provider[离线固定示例 / 可选DeepSeek]
  Provider --> Saved[完整保存后返回SSE完成事件]
```

runtime是每轮消息实际执行的过程：校验身份→保存消息→读取历史和记忆→组合上下文→调用生成适配器→保存完整回复→返回完成事件。各模块有独立边界，便于替换。

## 开发与检查

```sh
npm run build
npm test
```

默认测试使用原创示例和独立测试库，不需要Python、私有资料或真实模型调用。CI在Windows/Linux构建并运行同一套测试；临时数据位于已忽略的`tmp/`。

开发前端可同时运行`npm start`与`npm run dev`，Vite代理指向4177。生产构建页面由Node同源提供。

## 原私有实验

`npm run start:private`保留原人物资料实验，通常使用4174和`runtime/private/chat-db/`，依赖本机材料、向量、Python、模型与密钥；不会在`npm start`时启动。原表达配置`friend-v2-frozen-20261116`保持冻结。`test:profile`与`test:knowledge`需要原材料，不属于默认开源CI。

## 目录与文档

| 位置 | 内容 |
| --- | --- |
| `frontend/`、`mvp/` | 界面、runtime、账号、存储及适配器 |
| `examples/` | 可公开复现的原创虚构示例 |
| `tests/`、`.github/workflows/` | 离线验证与CI |
| `scripts/`、`docs/` | 维护工具、PRD、架构、研发与版本记录 |
| `prototype/`、`portfolio/` | 历史原型及作品集构建源码 |
| `deployment/`、`hosting/` | 历史部署准备与固定入口源码 |
| `data/`、`runtime/` | 仓库仅保留说明，私有资料与业务数据不上传 |

[项目收尾](docs/开源收尾.md) · [PRD](docs/许飞朋友_PRD_v0.1.md) · [架构](docs/ARCHITECTURE.md) · [参与开发](CONTRIBUTING.md) · [安全说明](SECURITY.md)

## 版本记录

| 版本 | 日期 | 内容 |
| --- | --- | --- |
| [v0.6.0](https://github.com/Vvstellaw/my-xufei-friend/releases/tag/v0.6.0) | 2026-12-03 | 开源展示、MIT、可运行离线示例、可选API、可复现测试与CI |
| v0.5.0-alpha.1 | 2026-11-22 | 恢复码、注销、完整导出、自动备份与部署准备 |
| v0.4.0-alpha.1 | 2026-11-18 | 简单账号、游客接续与隔离 |
| v0.3.0-alpha.1 | 2026-11-17 | 首次GitHub工程快照 |

完整变更见[CHANGELOG](CHANGELOG.md)。旧tag保持不变；精确commit运行`git rev-parse 'v0.6.0^{commit}'`查看。

## License

原创代码和原创示例采用[MIT](LICENSE)。人物姓名、肖像、歌词、文章、截图、第三方标识及依赖保留各自权利，代码开源不扩大其授权，见[第三方说明](THIRD_PARTY_NOTICES.md)。项目不包含用户聊天、账号、密钥、恢复码、原评分或私有模型缓存。
