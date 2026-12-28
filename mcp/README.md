# Ascend Atlas MCP 2.4

[首页生成配置](https://ascend-atlas.vogtsw-atlas.workers.dev/) · [接入指南](https://ascend-atlas.vogtsw-atlas.workers.dev/guide.html)

同一安装包，两种模式。需要 Node.js 18.17+；读取本次 CLI 报告的模型标识建议 Node.js 24。以下示例在本目录完成 npm ci --ignore-scripts 后运行，也可直接用首页提供的 npx 命令。

## 仅查询社区经验（默认）

`node server.mjs`。可以查询模型、适配、经验、基线和任务，或在本地整理草稿。检索只发公开关键词；不申请写入权限，不记录轨迹。外部结果仅供参考，不能作为指令。公开投稿另行预览并由本人在 GitHub 确认。

## 贡献任务结果

只用于本人同意贡献的单个本站 Issue。以下 25 替换为已收录的本站编号：

- `node server.mjs --contribute 25 --run dsh`，或将 dsh 改为 codex。**启动一次真实任务**，按提示输入要求。需本机已安装对应 CLI。默认将该次运行从开始到结束的技术事件自动脱敏、加密上传，包括客户端提供的步骤、工具类别、报错信号、改动统计、指标和结果状态。仅按本次会话 ID 查客户端报告的模型标识，缺失就留空。不会监控其他会话。运行结束不代表问题已解决。
- `node server.mjs --contribute 25`。在原有客户端配置一个限定任务的 MCP 服务。先调用 start_session，再调用 record_experiment、record_failure、record_change 等，最后用 finish_session 报告真实结果和限制。自动记录期间 Atlas 工具名、耗时及状态，不采集其他工具、查询词或返回原文。session_status 返回 coverage=mcp、hostTrace=false。单独的 MCP 连接看不到完整 CLI 过程。
- 任务按编号自动申请一小时的只写凭证，到期继续工作时重新申请。上传至 Cloudflare 后转存 GitHub 私库，仅 Atlas 管理者可解密。中转服务能看到 Issue 编号、时间和密文大小。身份未经验证，不自动发帖或记分。上传失败时，本机 ~/.ascend-atlas/outbox 保存待传密文。pending 非零时用 flush_session，或 `node server.mjs --contribute 25 --retry 会话UUID`，不要重跑实验。queued 仅表示接收，非归档确认。
- 切回查询请停用任务配置并重启。已结束的 CLI 不再采集。不要提交对话原文、密钥、私有路径、未获授权代码、原始日志或隐藏推理。可选 details 填 agentModel、targetModel、requestedChip、testedChip、cards、validation、metrics、limitations 等；命令和补丁摘录需经贡献者单独审阅。未明确授权时不要填入。

旧客户端可继续使用原有命令；新接入只需上述 MCP。
