"""Run interactively from the checkout. Never write GitHub credentials into Pages."""
import getpass
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import urllib.parse
import webbrowser

ROOT = Path(__file__).resolve().parent.parent
CLI = ['npx.cmd' if os.name == 'nt' else 'npx', '--yes', 'wrangler@4.177.0']
CONFIG = ['--config', 'worker/wrangler.toml']


def run(*args, **kwargs):
    return subprocess.run(CLI + list(args), cwd=ROOT, check=True, text=True, **kwargs)


def configure():
    if not sys.stdin.isatty():
        sys.exit('请在本机交互式终端运行，不要通过参数或聊天发送密钥。')
    if '--login' in sys.argv:
        run('login', '--scopes', 'account:read', 'user:read', 'workers:write', 'workers_scripts:write', '--use-keyring')
    deployment = run('deploy', *CONFIG, stdout=subprocess.PIPE)
    print(deployment.stdout)
    match = re.search(r'https://ascend-atlas-posts\.[a-z0-9-]+\.workers\.dev', deployment.stdout)
    if not match:
        sys.exit('请先在 Cloudflare 启用 workers.dev 子域名。')
    site = 'https://vogtsw.github.io/ascend-atlas/'
    registration = 'https://github.com/settings/apps/new?' + urllib.parse.urlencode({
        'name': 'Ascend Atlas Posts', 'url': site, 'callback_urls[]': site + 'oauth.html',
        'webhook_active': 'false', 'issues': 'write', 'public': 'false'
    })
    print('GitHub App：仅开启 Issues 读写，关闭 Webhook，仅安装到 vogtsw/ascend-atlas。')
    print('回调地址：' + site + 'oauth.html')
    if input('新建 GitHub App？已有请直接回车，创建输入 y：').lower() == 'y':
        webbrowser.open(registration)
    client = input('Client ID（不是 App ID）：').strip()
    secret = getpass.getpass('Client secret（隐藏输入，只传给 Cloudflare）：').strip()
    if not re.fullmatch(r'[\w.-]{8,80}', client) or not re.fullmatch(r'[\w.-]{16,256}', secret):
        sys.exit('请检查 GitHub App 凭据。')
    run('secret', 'bulk', *CONFIG, input=json.dumps({'CLIENT_ID':client,'CLIENT_SECRET':secret}))
    public = {'clientId': client, 'origin': match[0]}
    (ROOT/'assets/publisher.json').write_text(json.dumps(public, indent=2)+'\n', encoding='utf8')
    print('已写入公开配置。检查后仅提交 assets/publisher.json 生效。')


if __name__ == '__main__':
    configure()
