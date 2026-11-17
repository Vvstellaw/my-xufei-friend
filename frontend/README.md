# 手机三页前端

真实入口由同一Node服务提供：电脑 `http://127.0.0.1:4174/`；手机使用电脑生成的一次性Wi-Fi配对链接。旧诊断界面保留 `/lab/`。

## 结构与职责

- `src/App.tsx`：聊天、记忆、设置三页与历史入口，hash导航。
- `src/ChatPage.tsx`：消息、草稿、滚动位置、流式、停止、重试和来源查看。
- `src/MemoryPage.tsx`：记忆读取、更正、删除确认、来源原话与跳转。
- `src/SettingsPage.tsx`：开关、资料选项、导出、旧聊天主动导入和手机配对。
- `src/store.ts`：共享应用状态，页面切换不停止回复；处理发送ID、待确认消息、恢复与接口错误。
- `src/api.ts` / `stream.ts`：同源请求和SSE接收；`uuid.ts`适配局域网HTTP。
- `src/ui.tsx`：共用弹层、开关、错误与空状态；样式沿用既定暖白和深绿。

React 19.3.1、TypeScript 7.0.2、Vite 8.3.8与插件版本已锁定。编译检查是严格类型检查，不代替服务端输入校验。人设、资料pipeline与模型调用继续由既有后端负责。

## 构建与开发

在项目根目录运行 `npm run build`，输出 `frontend/dist/`，然后启动 `node mvp/server.mjs`。没有全局npm时可用 `node tmp/npm-cli/package/bin/npm-cli.js run build`。构建改变资源hash后需重启Node服务刷新静态白名单。

`npm run dev` 使用仅本机的Vite开发服务，API代理到4174；它不是手机内测入口。手机使用已构建应用的配对入口。

## 检查范围

已通过生产构建、类型检查、共享状态/传输/配对单测、静态资源及接口契约检查，并由实际LAN HTTP请求验证一次模型回复与记忆保存。初始桌面和390视口页面已观察。后续浏览器自动操作被工具中止，尚未完成所有可视交互、360视口和手机真机验收。详细记录见 `docs/verification/2026-11-16/手机三页接入验收.md`。
