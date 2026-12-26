# 站内发帖

浏览器在本页保留草稿，在新窗口完成 GitHub App 授权。回调页校验流程使用随机 state、同源 BroadcastChannel 和 PKCE。只有点击「确认公开发布」才会把本次授权码、校验值和预览内容交给 Worker。Worker 在服务端交换令牌，以投稿者身份向固定仓库 `vogtsw/ascend-atlas` 创建 Issue，只返回编号和作者。每次投稿重新授权，不在浏览器保存令牌。讨论、认领和编辑仍在原帖。

## 首次配置

在项目根目录用交互式终端运行：

```powershell
py -X utf8 worker/setup.py --login
```

已登录 Wrangler 时省去 `--login`。需要 Node.js、npm、Python 3、Cloudflare 账号及启用的 workers.dev 子域名。脚本会部署 `ascend-atlas-posts` 并提示创建或使用现有 GitHub App。

1. 在 [GitHub Apps](https://github.com/settings/apps/new) 创建专用应用，Homepage 填 `https://vogtsw.github.io/ascend-atlas/`，Callback URL 填 `https://vogtsw.github.io/ascend-atlas/oauth.html`。关闭 Webhook、设备流和安装时授权。只开启 Repository permissions → Issues → Read and write（Metadata 默认只读）。
2. 限制为 Only on this account。Install App → Only select repositories → 仅选 `vogtsw/ascend-atlas`。使用 GitHub App 用户授权，不生成私钥，不需要 PAT。
3. 在本机终端按提示输入 Client ID 和生成的 Client secret。脚本通过标准输入写入 Worker Secrets；公开文件 `assets/publisher.json` 只能有 clientId 和 origin。不要在仓库、Pages、命令行参数或聊天中粘贴 secret。
4. 检查公开文件，提交并推送该文件。Pages 发布后在「问题与任务」预览，登录后确认回到原窗口。使用有真实发布需求的普通账号核对作者与帖子链接。

未配置时自动保留 GitHub 填写链接。若需停用，恢复 `assets/publisher.json` 为 `{}`，并停用对应 Worker 和 GitHub App。服务端凭据只存于 Worker Secrets，不要开启请求正文记录。
