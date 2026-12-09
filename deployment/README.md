# 首轮云部署包

2026-12-03：已调整为开源展示，此目录保留历史云部署准备资料。默认运行看根README，无需购买服务器；本容器方案显式使用原私有材料模式，依赖原资料和模型，Linux/公网验收未完成。

目标：单台Linux x86_64服务器、小范围邀请内测。Node与Python检索在应用容器内；Caddy提供固定HTTPS入口；现阶段保留单实例PGlite文件数据库，不在这次迁移中重写存储。人物表达配置与55片段索引保持冻结。

当前验证边界：本机没有Docker或云服务器，容器构建、Linux检索数值一致性、证书签发和真实外网流程尚未执行。这个包是待部署交付物，不是已经上线的服务。官方镜像标签及Docker/Caddy语法已核对；服务器上仍须实测依赖下载和启动。

## 包里有什么

源码、Dockerfile、Compose、Caddy配置、明确列出的运行资料、原离线模型（约95MB）。`deployment-manifest.json`逐文件记录SHA-256；不带API密钥、账号、聊天数据库、访客凭据、旧导出或评分原件。人物资料放`deployment/private/data`，模型放`deployment/private/models`，均只读挂载且不会构建进公开镜像。不要把此部署包公开下载。

生成：在本机项目根目录运行`node scripts/prepare_deployment.mjs`。生成路径位于`runtime/private/deployment/`；包内Python依赖在Linux重新安装，不能复制Windows的site-packages。

## 服务器与启动

建议先按月购买2核4GB、60GB以上SSD的Linux x86_64实例；Ubuntu 24.04 LTS或Debian 13可用。这个规格是基于现有CPU检索与单实例数据库的工程起点，尚未压测为容量承诺。无需GPU，模型生成由DeepSeek API承担。建议先20人以内邀请试用，而非不限量推广。

在服务器安装Docker Engine和Compose插件，上传并解压本包，进入包内`deployment/`。配置域名A记录指向服务器，仅对外开放80/443，SSH限制运维来源；不要开放4174、4180或数据库目录。复制`.env.example`为`.env`，填写自己的域名；v0.7.0起不配置共享API key，由使用者在HTTPS设置页临时填写。执行：

```sh
mkdir -p private/runtime/private private/runtime/backups
sudo chown -R 1000:1000 private/runtime
chmod 700 private/runtime
chmod 600 .env
docker compose config --quiet
docker compose up -d --build
docker compose ps
docker compose logs --tail=80 app
```

`FRIEND_DOMAIN`必须与`PUBLIC_ORIGIN`一致。应用后端4174只在应用容器内loopback监听；4180仅容器网络可达，Caddy反代时保留浏览器Host。账号、游客和额度状态均写入挂载的runtime，容器更新不会因重建丢失这些文件。每个数据库仅运行一个实例，不能扩容为多个容器共享同一目录。

应用健康后Caddy才启动。应用内检索失效连续三次会退出并由容器策略重启；日志限制大小且不默认打印聊天原文、密码或Cookie。HTTPS自动签发需要正确DNS及80/443可达，可能受供应商网络影响。日志可以显示运行故障，但不能仅凭容器running标记功能通过。

邀请保存在`private/runtime/private/production-invite.json`，有效期7天，重复打开不会共享用户空间。默认20个游客、每身份每日30轮、全局200轮；已有账号登录不依赖邀请期限。新一轮邀请不能删除原state（会丢匿名映射），应先停止应用、备份并仅轮换state里的invite及inviteExpires，保留secret、guests和用量。首轮继续邀请制，未实现无限量公开注册。

## 旧账号与聊天迁移

默认从空业务库启动；旧电脑库完整保留。若要接续旧账号，应在电脑停止后端后生成一致性tar备份，传至服务器私有目录，用`node scripts/restore_chat.mjs <backup.tar> <新空数据库目录>`恢复。不能复制正在写入的数据库内部文件，不能覆盖已有数据库；PGlite版本须与锁文件一致。迁移时一并保留需要接续的分享映射文件，原电脑旧分享密钥不应公开。

当前离线全库审阅工具：`node scripts/export_all_chats.mjs [数据库目录]`，只在该库后端停止时执行。覆盖全部用户空间、会话、消息、生成记录和记忆，明确包含QA及未知匿名空间；不包含密码哈希、Cookie或恢复码哈希。

## 备份、升级与回滚

服务启动时做一次备份，之后每6小时自动备份，仅清理超过7天的`chat-auto-*`文件。升级前备份和人工备份不会自动清理；需按删除请求处理历史副本。服务器磁盘损坏仍会同时丢库和同盘备份，运营前应配置异机或对象存储备份；未配置时不宣称容灾完成。

改代码前记下当前Git tag与镜像，先备份，再构建升级。备份失败阻止启动。失败时停应用、保留失败库，在新的空目录恢复备份后切换挂载，再启动与备份匹配的版本；不删除原目录。恢复后必须核对备份之后的账号注销请求，避免复活已删除资料。

## 开放前的最后验收

1. 检查Linux冻结哈希与8个已有表达参考输入结果一致，不跑新模型调参。
2. 两个独立浏览器完成邀请→游客→注册→退出→登录；不同账号互相不能读历史。
3. 一次真实模型流式回复保存，刷新/重启容器后历史与显式记忆仍在。
4. 恢复码重设、全部导出、注销仅影响自己的账号；手机Safari及微信实际打开并聊天。
5. 试用额度、服务离线、磁盘写入失败提示正确；备份在新目录实际恢复成功。
6. 提供真实运营联系渠道，确认使用与数据说明；如要放开网站外层权限，在准备好服务后单独确认访问范围。

ASR仍未实现，首发建议明确为文字内测；不能宣传已支持语音。服务器、域名及API开销另计，本包不会自动购买。

依据：[Docker健康依赖](https://docs.docker.com/compose/how-tos/startup-order/)、[Caddy反向代理](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)、[官方Node镜像](https://hub.docker.com/_/node)、[官方Caddy镜像](https://hub.docker.com/_/caddy)。
