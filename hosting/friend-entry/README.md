# 我的一个许飞朋友：固定分享入口

独立部署的Sites Worker，只包含公共前端资源和受控HTTP转发。人物语料、聊天数据库、DeepSeek密钥及Python检索进程不在此源码或发布包内。

访客继续使用已有邀请与独立身份，所有个人记录访问由原后端网关校验。管理员登记接口只允许服务端BRIDGE_KEY；R2的ROUTES绑定只保存当前公网后端地址及180秒租约。租约失效或隧道出错时，返回明确离线状态，不把no tunnel当成产品页面。

`worker/assets.json`是当前前端生产构建中的公开HTML、JS、CSS快照。`node scripts/build.mjs`把快照嵌入单文件Worker，并复制hosting manifest；`node scripts/validate-artifact.mjs`检查发布格式。检查命令为`node --test tests/entry.test.mjs`。运行时密钥通过Sites环境变量管理，不写入源码。
