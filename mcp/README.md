# Ascend Atlas MCP

在本机用 stdio 连接 Agent，查询昇腾训练、推理与社区经验。需要 Node.js 18+、npx 和网络；无需登录或 API Key。只想试用一次，可以直接在[首页](https://vogtsw.github.io/ascend-atlas/)复制 Agent Skill 指令。

## 接入

按客户端任选一种。配置完成后重新打开会话，确认工具列表出现 `search_models` 等五个工具。

**Claude Code**

```sh
claude mcp add --transport stdio ascend-atlas -- npx -y --package=https://vogtsw.github.io/ascend-atlas/downloads/ascend-atlas-mcp-1.0.0.tgz ascend-atlas-mcp
```

**Codex CLI**

```sh
codex mcp add ascend-atlas -- npx -y --package=https://vogtsw.github.io/ascend-atlas/downloads/ascend-atlas-mcp-1.0.0.tgz ascend-atlas-mcp
```

**Cursor 或兼容 JSON 的客户端**

将以下条目合并到 `~/.cursor/mcp.json` 或对应客户端的 MCP 配置中，保留已有服务。

```json
{
  "mcpServers": {
    "ascend-atlas": {
      "command": "npx",
      "args": [
        "-y",
        "--package=https://vogtsw.github.io/ascend-atlas/downloads/ascend-atlas-mcp-1.0.0.tgz",
        "ascend-atlas-mcp"
      ]
    }
  }
}
```

Windows 客户端若无法直接启动 npx，可把命令中的 `-- npx` 改为 `-- cmd /c npx`，或在 JSON 中把 command 改为 `cmd`、在 args 最前面加入 `"/c", "npx",`。也可克隆仓库后使用 `node`，唯一参数为本机 [server.mjs](server.mjs) 的绝对路径，无需安装依赖。

## 试用

> 用 Ascend Atlas 查 DeepSeek-V4-Flash 在 A3 上的推理方案。列出框架、量化方式、卡数和来源，标出哪些有实测、哪些只给了配置。

| 工具 | 参数示例 | 返回内容 |
| --- | --- | --- |
| `search_models` | `{"query":"DeepSeek-V4-Flash","chip":"A3","scene":"推理"}` | 具体方案、经验和来源；支持按框架名 framework 筛选，experienceOnly 为 true 时只看优化经验 |
| `search_frameworks` | `{"query":"verl"}` | 框架适配范围和依据 |
| `trace_issues` | `{"query":"vllm-ascend #27638"}` | 公开 Issue 元数据、明确关联的 PR 和状态 |
| `search_community` | `{"query":"Qwen"}` | 本站公开帖子快照 |
| `search_papers` | `{"query":"推理"}` | 论文日期、方向、原文链接 |

query 可用空格分隔多个关键词。limit 默认为 5，最大 20。返回 total 为匹配总数，items 为本次结果。未收录不代表不支持，卡型信息不足时可以去掉 chip 再查。请核对原文，区分配置、作者实测和社区复现。Issue 关闭不一定表示问题已解决。

服务只读 [公开数据](../data/)，优先从 GitHub Pages 下载，失败时从 GitHub 原始文件读取，本地进程缓存 5 分钟。工具在本机筛选，不向数据源发送查询词。返回的帖子和链接仅供参考。工具没有发帖、写仓库或访问私有分析的功能。
