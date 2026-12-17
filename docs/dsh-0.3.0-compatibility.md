# DSH 0.3.0 适配记录

## Sidechain `0.3.0-rc.3`

支持 DSH `0.3.0-rc.1`、`0.3.0-rc.2` 和 `0.3.0-rc.3`。开发环境使用 DSH `0.3.0-rc.3`、Cordis `4.2.1` 和 Schemastery `3.20.1`。运行时使用宿主提供的 Cordis 和 React 19。

`/side` 和 `/btw` 都要求提供方声明 `continuable: true` 和 `inheritsParentContext: true`。插件预留子会话 ID，直接将 `parent` 和 `prompt` 传给 `startActivation`。父会话只拦截来自已登记侧会话的 `agent-message` 和 `subagent-settled` 消息。

## 验证

2026-12-17，`pnpm check` 通过服务端和客户端类型检查、44 项测试及构建。DSH 官方兼容检查接受三个目标版本，拒绝范围外的抽查版本。

将同一份 `pnpm pack` 产物分别安装到三个官方版本的独立 Web 配置，核对安装后的构建文件。在 Chromium 中使用本地模拟模型，验证命令菜单、`/btw` 上下文继承与只读、主输入草稿保留、`/side` 读文件与续聊、侧栏多标签、`/side list`、主日志隔离和刷新恢复。未测试 Desktop 或真实模型。
