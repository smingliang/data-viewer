# DataLens · 在线数据查看器

把 YAML 或 JSON 粘贴到左侧，右侧会显示可搜索、可折叠的数据树。也可以拖入本地文件、导入公开 URL、切换表格或预览 Markdown。

项目使用 Cloudflare Workers 和静态资源托管。解析库与编辑器随站点发布，无需数据库、KV、R2 或第三方 CDN。粘贴内容和本地文件只在当前浏览器处理。

![DataLens 查看 YAML 配置的桌面截图](./preview.png)

## 通过 GitHub 发布

代码仓库为 [smingliang/data-viewer](https://github.com/smingliang/data-viewer)，生产分支为 `main`。自动部署以推送到 GitHub 为触发条件。只在本地执行 `git commit` 不会发布。

初次克隆仓库后运行 `npm ci` 安装依赖。日常更新时，在项目根目录先构建并测试，再检查变更内容。选择要上传的文件，最后推送到 `main`。

```bash
npm run build
git status --short
git add -p
git diff --cached --stat
git commit -m "更新数据查看器"
git push origin main
```

新增文件先用 `git add 文件路径` 暂存。通过合并 Pull Request 更新 `main` 也会触发部署。请勿提交真实配置文件、API 令牌或私有样例。发布完成后，访问站点的 `/api/health` 检查服务状态。

### 自动部署配置

本项目使用 [Cloudflare Workers Builds 的 Git 集成](https://developers.cloudflare.com/workers/ci-cd/builds/git-integration/)。GitHub 仓库更新后由 Cloudflare 拉取代码，不需要额外配置 GitHub Actions 或在仓库中保存 Cloudflare 令牌。

| Cloudflare 设置 | 当前值 |
| --- | --- |
| Worker | `data-viewer` |
| Git 存储库 | `smingliang/data-viewer` |
| 生产分支 | `main` |
| 根目录 | `/` |
| 构建命令 | `npm run build`，构建前端并执行自动化测试 |
| 部署命令 | `npx wrangler deploy` |

如果打包或测试失败，本次构建会停止，线上仍保留原版本。可在 GitHub 对应提交的检查结果中查看状态，或在 Cloudflare 的 **Workers 和 Pages → data-viewer → 部署** 中查看日志。修复后重新推送即可。

如需在另一个账号复用项目，先创建与 `wrangler.jsonc` 中 `name` 同名的 Worker，再到 **设置 → 构建 → Git 存储库** 连接自己的 GitHub 仓库，并使用上表中的构建和部署命令。详细选项见 [Workers Builds 配置](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/)。

## 手动部署到 Cloudflare

准备一个 Cloudflare 账号和 Node.js 22.19.0 或更高版本。在有 `package.json` 的项目目录中执行以下命令。项目自带 Wrangler，无需全局安装。

```bash
npm ci
npx wrangler login
npm run deploy
```

1. 在浏览器中登录 Cloudflare 并完成授权。已授权的电脑可以跳过登录，用 `npx wrangler whoami` 确认账号。
2. 发布前检查 `wrangler.jsonc` 的 `name`。默认值为 `data-viewer`。如果账号里已有同名的其他 Worker，请先改名，以免更新已有服务。
3. `npm run deploy` 会先构建前端并执行测试，再运行 `wrangler deploy --strict`。首次使用 Workers 时，按终端提示设置 `workers.dev` 子域名。
4. 发布成功后，打开终端打印的 `https://data-viewer.<你的子域名>.workers.dev` 地址。访问该地址下的 `/api/health` 可以检查 Worker，正常时返回 `{"ok":true,"time":"…"}`。

手动部署包含 `public/` 和 `src/worker.js`，请勿把真实配置、密钥、令牌或私有样例放进 `public/`。站点默认公开访问。

部署原理见 [Cloudflare 静态资源快速入门](https://developers.cloudflare.com/workers/static-assets/get-started/) 和 [Wrangler 发布命令](https://developers.cloudflare.com/workers/wrangler/commands/workers/)。

## 本地运行

首次使用先执行 `npm ci`。在项目根目录启动本地 Worker，无需登录或发布。

```bash
npm run dev
```

打开终端显示的地址，默认是 [http://localhost:8787](http://localhost:8787)。使用 `Ctrl+C` 停止服务。请通过本地服务访问，以便加载 JavaScript 模块和 Worker 接口。

| 命令 | 用途 |
| --- | --- |
| `npm run build` | 重新生成浏览器依赖和第三方许可说明，然后执行自动化测试 |
| `npm run check` | 在 Node.js 中测试解析、导入、分享、代理和健康检查，无需 Cloudflare 账号 |
| `npm run dry-run` | 用 Wrangler 检查当前 Worker 打包与绑定，不发布 |
| `npm run deploy -- --dry-run` | 完整演练构建、测试和部署打包，不发布 |
| `npm run deploy` | 构建、测试并正式发布 |

## 日常使用

- **打开内容**　默认显示 `config.yaml` 示例。直接在未修改的示例里粘贴会替换整份示例。也可选择“打开文件”、拖入文件或清空后输入。识别优先使用文件名，内容有歧义时可手动选择“输入格式”。
- **查找配置**　在右侧“树形”中搜索键或值，例如 `port`。用 Enter 或 Shift+Enter 切换匹配项。选中节点后，底部显示类似 `$.server.port` 的路径，点旁边的图标即可复制。行末的复制按钮只复制当前值。
- **转换格式**　切换到“代码”，从“输出格式”选择 JSON、YAML 等目标格式，再复制或下载。转换保留左侧原文。左侧的“格式化”和“压缩”会直接重写编辑器内容，可撤销。
- **检查错误**　解析失败时查看左下角提示。有行列信息时，点击提示跳到错误位置。自动识别把错误内容识别为纯文本时，手动选定格式即可重新校验。
- **保存内容**　左侧下载当前源数据。右侧树形导出整份 JSON，表格导出所有页的 CSV，代码导出所选格式，预览导出源文本。编辑器使用 UTF-8 和 LF 换行，其他文件后缀可能会在下载时追加 `.txt`。
- **调整布局**　拖动中间分隔条改变宽度，双击复位。点击面板右上角可单独放大，Esc 恢复。窄屏自动上下排列。主题偏好保存在本机。

### 示例操作

把下面的配置粘贴到编辑区，在右侧搜索 `port`，选中结果后复制路径。切到“代码”并选择 JSON，即可下载转换结果。

```yaml
server:
  host: localhost
  port: 8080
  debug: false
```

```json
{
  "server": {
    "host": "localhost",
    "port": 8080,
    "debug": false
  }
}
```

### 支持的格式

| 格式 | 特性和注意事项 |
| --- | --- |
| YAML / YML | 支持多文档、锚点、别名与 `<<` 合并键。多文档按数组展示，原格式导出保留 `---` 分隔。压缩使用 YAML 流式写法 |
| JSON / JSONC | 支持注释和尾逗号，可格式化或压缩成单行 |
| JSON Lines / NDJSON | 每个非空行是一条 JSON 记录，原格式导出保持逐行记录 |
| TOML | 支持对象配置。转换为 TOML 时，顶层需为对象且不能包含 `null` |
| XML | 支持属性和嵌套元素，叶子值保留为字符串。拒绝自定义实体声明 |
| CSV / TSV | 首行为表头，保留前导零。按页显示，重复列名自动加序号 |
| Markdown / 纯文本 | 支持 Markdown 表格、任务列表和代码块。预览会过滤脚本、样式、图片和嵌入内容 |

**先保留原文件。** 格式化和转换会重新序列化，可能删除注释、改变引号和锚点名称。XML 混合内容、表格嵌套值或不同格式的类型也可能发生变化。支持 `JSON.parse` 原文和 `JSON.rawJSON` 的现代浏览器可保留超大整数字面量。小数和科学计数法按 JavaScript Number 处理，精确编号建议存为字符串。

### 快捷键

| 操作 | macOS | Windows / Linux |
| --- | --- | --- |
| 打开文件 | ⌘ O | Ctrl O |
| 下载源数据 | ⌘ S | Ctrl S |
| 格式化 | ⌘ Shift F | Ctrl Shift F |
| 搜索数据树 | ⌘ K | Ctrl K |
| 搜索编辑器 | ⌘ F | Ctrl F |
| 编辑器内撤销 | ⌘ Z | Ctrl Z |
| 树中移动、展开、折叠 | ↑ ↓ → ← | ↑ ↓ → ← |
| 复制选中节点的值 | ⌘ C | Ctrl C |

## 隐私和远程导入

**本地文件**　页面没有上传接口或文档存储。关闭或刷新页面前请下载需要保留的内容。请勿在不信任的站点打开敏感配置。

**分享链接**　点击“分享链接”会把完整源文本压缩后写入 URL 的 `#data=` 片段。浏览器请求页面时不会把片段发给 Worker。压缩没有加密，任何持有链接的人都能还原内容。链接可能留在聊天记录、浏览器历史或剪贴板中，没有撤销或过期机制。请勿分享敏感配置。内容过长时请改用文件。

**导入 URL**　只使用公开 HTTPS 地址。默认由浏览器直连，目标站点需要允许跨域读取。支持把常见 GitHub 文件页面、Gist 页面转换为原始内容链接。需要代理时，在导入对话框中勾选“通过本站 Worker 加载”。此时 Worker 会收到完整 URL，并从上游读取文本。不要填写带令牌、签名或密码的地址。

### Worker 设置

在 `wrangler.jsonc` 的 `vars` 中更改配置后重新部署。

| 变量 | 默认值 | 用途 |
| --- | --- | --- |
| `ALLOWED_HOSTS` | `raw.githubusercontent.com,gist.githubusercontent.com` | 代理允许的完整域名，英文逗号分隔。留空关闭代理。该设置不影响浏览器直连 |
| `MAX_FETCH_BYTES` | `5242880` | 每次代理请求的最大字节数。浏览器另有独立的 5 MiB 上限 |

代理接口为 `GET /api/fetch?url=<编码后的 HTTPS 地址>`，只访问默认 HTTPS 端口。每次跳转都会重新核对域名，最多跟随 3 次跳转，总超时 12 秒。响应按纯文本返回，设置 `no-store`。代理入口随站点公开，只应允许可信的公开文件域名。完全不需要代理时设置 `"ALLOWED_HOSTS": ""`。

### 处理上限

- 本地文件、粘贴解析、URL 导入和分享解压后的文本上限均为 5 MiB。使用 UTF-8 编码。
- 树形视图最多 50 万个节点。YAML 还会限制别名展开量和嵌套深度，拒绝循环引用。
- CSV / TSV 单行最多 16,384 列，实际数据和导出表格最多 100 万个单元格。页面表格最多显示 1,000 列。超限可拆分文件或用代码视图。
- 代码输出超过 40 万字符时停用语法高亮，减少渲染开销。

## 常见问题

**部署前怎样确认不会上传代码？** 执行 `npm run deploy -- --dry-run`，查看输出最后的 `--dry-run: exiting now.`。正式发布时去掉 `-- --dry-run`。

**打开链接出现 403 或跨域错误怎么办？** 先确认文件无需登录即可访问。若代理拒绝请求，检查目标域名及跳转后的域名是否均已获准。也可直接下载文件，再拖入查看器。

**修改编辑器后没有生效怎么办？** 修改 `src/editor.js`、`src/ui.js` 或依赖后要执行 `npm run build`。修改 `public/` 下的源文件一般直接刷新即可。不要手工编辑 `public/vendor/` 内的生成文件。

## 目录

```text
public/
  index.html, style.css, theme.js    页面和主题
  app.js, io.js                      编辑交互、读取、下载和分享
  parsers.js, samples.js             格式识别、解析、序列化与示例
  tree.js, tree.css, views.js        数据树、代码、表格和预览
  vendor/                            本地依赖及 NOTICE.txt
  _headers                           静态资源响应头
src/
  editor.js, ui.js                   CodeMirror 和图标入口
  worker.js                          健康检查和可选 URL 代理
scripts/
  build-vendor.mjs                   前端构建
  *-test.mjs                         Node.js 测试
wrangler.jsonc                       Cloudflare Workers 配置
```
