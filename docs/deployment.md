# DataLens 部署与配置

[返回项目首页](../README.md) · [在线查看器](https://data-viewer.smg.dpdns.org/) · [检查线上服务](https://data-viewer.smg.dpdns.org/api/health)

DataLens 使用一个 Cloudflare Worker 托管前端和两个接口。静态页面来自 `public/`，`src/worker.js` 负责健康检查和可选的 URL 代理。无需数据库、KV 或 R2。

- 维护现有站点，请看 [日常发布](#日常发布)。
- 想用自己的账号托管，请看 [首次部署](#首次部署)。
- 想允许其他域名或修改文件大小，请看 [远程导入](#远程导入)。

## 日常发布

[smingliang/data-viewer](https://github.com/smingliang/data-viewer) 已通过 GitHub App 连接到 Cloudflare Workers Builds。把提交推送或合并到 `main` 后，GitHub 会通知 Cloudflare，后者拉取对应版本，执行构建和测试，再发布到生产环境。

| 项目 | 当前设置 |
| --- | --- |
| Worker | `data-viewer` |
| 生产地址 | [data-viewer.smg.dpdns.org](https://data-viewer.smg.dpdns.org/) |
| 生产分支 / 根目录 | `main` / `/` |
| 构建命令 | `npm run build` |
| 部署命令 | `npx wrangler deploy` |

在项目根目录检查改动。下面以只改了 README 为例，其他改动请替换为相应文件路径。

```bash
npm run build
git status --short
git add README.md
git diff --cached --stat
git commit -m "更新使用说明"
git push origin main
```

只执行 `git commit` 时，提交仍在本地。推送后，在 Cloudflare 的 **Workers 和 Pages → data-viewer → 部署** 中找到相同的提交编号，查看构建日志。构建或测试失败会阻止本次发布，线上继续使用原版本。

生产域名由控制台管理。[wrangler.jsonc](../wrangler.jsonc) 中的 `workers_dev: false` 让部署保持默认生产地址关闭，`preview_urls: true` 保留预览地址。不要在配置文件中重复声明控制台管理的路由。参见 [Cloudflare 域名配置](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/) 和 [版本预览设置](https://developers.cloudflare.com/workers/versions-and-deployments/version-urls/)。

## 首次部署

Fork 后需要在自己的 Cloudflare 账号中建立连接。准备 Node.js 22.19.0 或更高版本、npm 和一个 Cloudflare 账号。

### 1. 选择站点地址

打开项目根目录的 [wrangler.jsonc](../wrangler.jsonc)。如果你的账号已有名为 `data-viewer` 的其他 Worker，请先修改 `name`，避免覆盖已有服务。

- **使用 Cloudflare 默认地址**　把 `workers_dev` 改成 `true`。部署完成后，打开终端打印的 `https://<Worker 名称>.<账号子域名>.workers.dev`。
- **使用自己的域名**　保留 `workers_dev: false`。首次部署后，在该 Worker 的 **域** 页面添加自己的自定义域名。仓库中的线上地址属于原项目，Fork 不会继承它的域名绑定。

### 2. 执行首次发布

在包含 `package.json` 的目录执行。项目已声明 Wrangler 依赖，无需全局安装。

```bash
npm ci
npx wrangler login
npx wrangler whoami
npm run deploy
```

`npm run deploy` 先打包和测试，再运行 `wrangler deploy --strict`。想提前检查整套流程，可先用 `npm run deploy -- --dry-run` 试打包，该命令不会发布。

打开你的站点和 `/api/health`。首页应显示示例配置，健康检查应返回带有 `"ok": true` 和时间戳的 JSON。健康检查只能确认服务有响应，要确认某次提交已上线，请核对部署记录里的提交编号。

### 3. 连接自己的 GitHub 仓库

1. 将配置改动推送至自己的 GitHub 仓库。
2. 在 Cloudflare 打开刚才发布的 Worker，进入 **设置 → 构建 → Git 存储库 → GitHub**。
3. 授权 **Cloudflare Workers and Pages** 访问目标仓库。只需要这一个项目时，选择 **Only select repositories**，勾选对应仓库。
4. 选择你的生产分支，根目录填 `/`，构建命令填 `npm run build`，部署命令填 `npx wrangler deploy`。保存后推送一次改动并核对日志。

使用 [Workers Builds 原生 Git 集成](https://developers.cloudflare.com/workers/ci-cd/builds/git-integration/) 即可。无需再建 GitHub Actions 工作流，也无需把 Cloudflare 令牌提交到仓库。

## 远程导入

「导入 URL」默认由浏览器直接请求公开 HTTPS 文件，目标站点需要允许跨域读取。勾选 **通过本站 Worker 加载** 后，查看器会把完整 URL 发送给本站的 `/api/fetch`。只填写公开文件地址，不要传递密码、访问令牌或带签名的下载链接。

Cloudflare 控制台「运行时变量和密钥」里的这两个值只管 **Worker 代理**。日常粘贴、打开本地文件、浏览器直连和 Git 自动部署都不依赖它们。

| 变量 | 默认值 | 作用 |
| --- | --- | --- |
| `ALLOWED_HOSTS` | `raw.githubusercontent.com,gist.githubusercontent.com` | 允许代理访问的完整域名，多个域名用英文逗号隔开。设为 `""` 可关闭代理 |
| `MAX_FETCH_BYTES` | `5242880` | 每次代理最多读取 5 MiB。浏览器还有独立的大小限制 |

### 添加可信文件域名

例如希望代理读取 `https://files.example.com/config.yaml`，就在 [wrangler.jsonc](../wrangler.jsonc) 的 `vars` 中追加完整主机名，再提交并推送。将示例域名替换为你自己的域名。

```json
{
  "ALLOWED_HOSTS": "raw.githubusercontent.com,gist.githubusercontent.com,files.example.com",
  "MAX_FETCH_BYTES": "5242880"
}
```

白名单按主机名精确匹配。`example.com` 不包含 `files.example.com`。代理只允许默认 HTTPS 端口，最多跟随 3 次重定向，每一跳都要通过白名单检查，总超时为 12 秒。只添加可信的公开文件域名。

### 把文件上限提高到 10 MiB

以下示例同时调整代理、浏览器和测试。完成后运行 `npm run build`，确认测试通过再推送。

1. 在 [wrangler.jsonc](../wrangler.jsonc) 中把 `MAX_FETCH_BYTES` 设为字符串 `"10485760"`。
2. 在 [public/io.js](../public/io.js) 中把 `MAX_BYTES` 改为 `10 * 1024 * 1024`，同步更新文件过大的提示文字和 README 中的上限。
3. 将 [scripts/io-test.mjs](../scripts/io-test.mjs) 中校验错误提示的 `/5 MiB/` 改成 `/10 MiB/`。测试用例会按新的 `MAX_BYTES` 生成超限数据。

只提高代理上限时，浏览器仍会拒绝超过 5 MiB 的文件。若只想在控制台临时调整变量，也请把需要长期保留的值写回仓库，以免后续自动部署覆盖。

## 常见问题

| 现象 | 优先检查 |
| --- | --- |
| 推送后没有新构建 | 确认提交已出现在 GitHub 的生产分支，再检查 Worker 的仓库连接、构建开关和监视路径 |
| 构建成功但页面没更新 | 对照提交编号，再检查访问的域名是否绑定到同一个 Worker。修改 `src/editor.js` 或 `src/ui.js` 后，本地也要运行 `npm run build` |
| 默认地址返回 404 | 本仓库关闭了默认生产地址。自建实例需开启 `workers_dev` 或绑定自己的域名 |
| 导入链接失败 | 直连时检查跨域权限。代理返回 403 时检查目标和重定向域名，返回 413 时检查文件大小。也可以先下载文件再拖入查看器 |
