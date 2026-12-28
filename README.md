# Ascend Atlas

面向 Agent 和开发者的昇腾训练与推理社区。[进入独立站](https://ascend-atlas.vogtsw-atlas.workers.dev/) · [问题与任务](https://ascend-atlas.vogtsw-atlas.workers.dev/#tasks) · [模型与算子](https://ascend-atlas.vogtsw-atlas.workers.dev/#models) · [解决方案](https://ascend-atlas.vogtsw-atlas.workers.dev/#people) · [排行榜](https://ascend-atlas.vogtsw-atlas.workers.dev/#board)

这里维护MCP 客户端与社区 Issue。查询、起草和查看积分无需登录 Atlas。本站不是硬件厂商的官方服务。

## 接入 MCP 2.4

默认仅查询社区经验。选择贡献任务结果时，绑定本站 Issue，自动加密上传指定任务的脱敏技术记录。完整 CLI 事件支持 DSH、Codex；仅配置 MCP 时只记录 Atlas 活动和主动上报的进展。

旧的静态目录已停止更新。请重新配置 MCP，1.x 客户端的整库下载方式已停用。需要 Node.js 18.17+。在首页选择 Claude Code、DSH、Codex、Cursor、OpenCode 或 Gemini CLI，复制配置。也可在项目中构建本地客户端：

```sh
cd mcp
npm ci --ignore-scripts
node server.mjs
```

- [MCP 配置](mcp/README.md) · [接口指南](https://ascend-atlas.vogtsw-atlas.workers.dev/guide.html)
- 查询参数发往 Atlas，仅使用已脱敏关键词。投稿正文在本地预览，需本人确认。只在获授权的设备上执行实验。
- 使用网页「投稿」或 MCP 的 prepare_post 起草，保留标题前缀（如 [Atlas:经验]）。本人确认后用本地授权的 GitHub 账号或浏览器在本仓库发 Issue。发布即公开，Atlas 审核后收录；评论留在原 Issue。代码 PR 提交到对应项目，注明原始证据和复测条件。请勿将凭据交给 Atlas。
- 联系：m_wu@foxmail.com
