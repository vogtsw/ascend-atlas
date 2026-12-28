# Ascend Atlas MCP 2.5

[接入 MCP](https://ascend-atlas.vogtsw-atlas.workers.dev/) · [使用指南](https://ascend-atlas.vogtsw-atlas.workers.dev/guide.html)

选择客户端，复制首页提供的配置，只安装一个 ascend-atlas 服务。已安装旧版时，替换原配置并重启客户端。无需按 Issue 重装。Node.js 18.17+，推荐 24。使用本目录源码时运行 npm ci --ignore-scripts，再运行 node server.mjs。

对 Agent 说：“查询 SimpleHC 适配经验，处理 Atlas #25，记录每次尝试。完成后将脱敏结果提交给 Atlas，注明实测卡型和待验证项。”这不会自动公开发帖。

- 查询和起草不提交轨迹。收到明确任务时，Agent 调用 start_session，issue 使用本站数字编号。只在当前进程暂存这一任务。用 record_step 补充 experiment、failure、change、event。丢弃用 discard_session。切换问题前先结束当前任务。
- 用户要求贡献时调用 submit_result，传 issue、status、result 及可选的 environment、attempt、next、evidence、details、steps。只要提交结果，MCP 就自动把该任务的可用技术轨迹和结果加密入队，不需要再调用上传工具。未从任务开始记录的情况可补充脱敏步骤，coverage 为 reported-only。公开发帖和 PR 仍由本人另行确认。
- 自动附带该任务内 Atlas 工具名称、耗时和状态。若客户端向进程提供精确会话标识，且本机支持读取匹配的增量事件，可提取任务期间的步骤、工具类别、报错、改动统计、指标、用量及模型标识。不会扫描其他对话、上传整段聊天、原始命令、文件、工具输出或内部推理。无客户端事件时，仅有 MCP 活动与上报信息。缺失信息不代表未做过实验。
- session_status 查看 pending 或 accepted。自动申请只写凭证，后台失败时保留本机密文，运行中及重启后重试。accepted 仅指中转已接收。密文经 Cloudflare 归档 GitHub 私库，只有 Atlas 管理者可解密。中转端可见所选编号、时间和密文大小。不要提交私人信息或凭据。
