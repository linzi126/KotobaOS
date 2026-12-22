# 同步到 KotobaOS 项目

> 应用里的入口已移除，现在固定同步到私有仓库（见 [数据库说明](DATABASE.md) 的「GitHub 同步文件」）。下面的内容只适用于 `services/` 里保留的授权服务。

设置页的「同步到 GitHub」固定使用 `linzi126/KotobaOS`、GitHub 返回的默认分支及根目录的 `kotoba-sync.json`。当前默认分支为 `KotobaApp`。只有 `linzi126` 可建立写入会话。应用在首次连接前展示公开提示，确认后才发起授权并开始同步。

JSON 覆盖场景、表达、学习记录和同步删除标记。项目和提交历史公开。设备各自登录一次，之后按原有逻辑自动同步，也可点按钮立即同步。会话凭证独立于备份和同步文件，GitHub 访问凭证只保存在授权服务的加密数据库里。只改 `kotoba-sync.json` 的提交会跳过 Pages 发布。

## 启用正式服务

1. 使用 `linzi126` 的 GitHub 账号在 GitHub Apps 创建应用，设置 Homepage URL 为ことば帖，并将 Callback URL 设为授权服务的 HTTPS 根地址加 `/auth/callback`。
2. Repository permissions 将 Contents 设为 **Read and write**，Metadata 保留只读。启用用户访问令牌过期。可关闭 Webhook。将 GitHub App 安装到且只选择 `linzi126/KotobaOS`。
3. 在一个长期可访问的 HTTPS 地址部署 Node.js 24 服务。用持久磁盘放 SQLite，并以单个服务实例运行 `npm run serve:sync`。运行依赖用 `npm ci --omit=dev` 安装。健康检查路径为 `/healthz`。
4. 在 GitHub 仓库的 **Settings → Secrets and variables → Actions → Variables** 设置公开变量 `GITHUB_SYNC_URL` 为服务的 HTTPS 根地址，重新运行 Pages 发布。

在授权服务设置这些环境变量：

| 变量 | 用途 |
| --- | --- |
| `SYNC_FRONTEND_URL` | `https://linzi126.github.io/KotobaOS/` |
| `SYNC_PUBLIC_URL` | HTTPS 服务的根地址，与 GitHub 回调一致 |
| `GITHUB_APP_CLIENT_ID` | App 的 Client ID |
| `GITHUB_APP_CLIENT_SECRET` | App 的 Client Secret |
| `SYNC_ENCRYPTION_KEY` | 用 `openssl rand -hex 32` 生成的加密密钥 |
| `SYNC_DATABASE` | 持久磁盘的 SQLite 文件路径 |
| `PORT` | 内部监听端口，默认 `8787` |

授权服务的密钥留在服务端。反向代理应避免记录回调查询串、认证请求头以及同步请求正文。在 GitHub 重新授权时可撤销此前的会话和应用权限。部署前可查阅 [GitHub App 授权流程](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app)。

未配置公开服务地址时，网页继续提供本地保存和原有手动同步设置。正式服务接入后，用样例词库在两台设备上验证授权和同步，再使用个人词库。

## 本地验收

`npm run test:sync-service` 使用 GitHub 模拟接口测试账户限制、授权回调、令牌更新、冲突和会话撤销。带 `VITE_GITHUB_SYNC_URL=http://127.0.0.1:8788` 运行 `npm run build` 与 `npm run test:e2e`，浏览器用例覆盖公开确认、免填令牌、用固定文件同步和停止同步。
