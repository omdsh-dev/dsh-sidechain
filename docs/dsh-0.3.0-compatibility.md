# DSH 0.3.0 适配记录

## Sidechain `0.3.0-rc.5`

支持 DSH `0.3.0-rc.1` 至 `0.3.0-rc.5`。开发环境使用 DSH `0.3.0-rc.5`、Cordis `4.2.1` 和 Schemastery `3.20.1`。运行时使用宿主提供的 Cordis 和 React 19。

`/side` 和 `/btw` 都要求提供方声明 `continuable: true` 和 `inheritsParentContext: true`。插件预留子会话 ID，直接将 `parent` 和 `prompt` 传给 `startActivation`。父会话只拦截来自已登记侧会话的 `agent-message` 和 `subagent-settled` 消息。

## 验证

2026-12-24，`pnpm check` 通过服务端和客户端类型检查、46 项测试及构建。DSH rc.5 官方兼容检查接受五个目标版本，拒绝范围外的抽查版本。

将同一份 `pnpm pack` 产物安装到五个官方版本的独立 Web 配置。在 Chromium 中使用本地模拟模型，验证命令菜单、`/btw` 上下文继承与只读、主输入草稿保留、侧栏新建会话与续聊、读文件、多标签、`/side list`、主日志隔离和刷新恢复。

在 rc.5 中另行安装同版本的官方实验插件 Sidechat，验证官方 `/side` 和 Sidechain 的 `/sc` 分别创建各自的会话。rc.4 上由 Sidechain 创建的 `/side` 历史卡片仍可打开并续聊。未测试 Desktop 或真实模型。
