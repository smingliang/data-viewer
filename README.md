<h1 align="center">
  <img src="./public/logo.svg" width="38" height="38" alt="" align="center">
  DataLens
</h1>

<p align="center">
  在浏览器里查看 YAML 和 JSON，搜索嵌套字段、复制路径、转换格式。
</p>

<p align="center">
  <a href="https://data-viewer.smg.dpdns.org/"><strong>打开在线查看器 ↗</strong></a>
  &nbsp; · &nbsp; <a href="#快速上手">快速上手</a>
  &nbsp; · &nbsp; <a href="#本地运行">本地运行</a>
  &nbsp; · &nbsp; <a href="./docs/deployment.md">部署到 Cloudflare</a>
</p>

[![DataLens 在 YAML 中找到两个 port 字段，当前选中数据库端口 5432，底部显示路径 $.database.port](./preview.png)](https://data-viewer.smg.dpdns.org/)

## 快速上手

打开 [data-viewer.smg.dpdns.org](https://data-viewer.smg.dpdns.org/)，用默认的 `config.yaml` 试一下。配置里有两个 `port`，哪个是数据库端口？

1. 在右侧 **树形** 视图搜索 `port`。第一个结果是 `$.server.port`，值为 `8080`。
2. 按 **Enter** 跳到第二个结果。点底部的复制图标得到 `$.database.port`，点这一行末尾的复制图标得到 `5432`。
3. 切换到 **代码**，将 **输出格式** 设为 **JSON**，点右上角 **下载**，就能得到 `config.json`。左侧的 YAML 保持原样。

换成自己的数据时，直接把文件拖进窗口，或在左侧粘贴。未改动的示例会自动被替换。格式识别有误时，点「源数据」旁的 **自动识别**，手动选择格式。

## 选择视图

| 想做什么 | 选择 | 右上角复制或下载的内容 |
| --- | --- | --- |
| 在多层配置里找一个键或值 | **树形** | 整份数据的 JSON |
| 在 YAML 和 JSON 之间转换，或压缩 JSON | **代码** | 所选格式的转换结果 |
| 逐行检查 CSV、TSV 或对象数组 | **表格** | 包含所有页的 CSV |
| 阅读 Markdown 表格、任务列表和代码块 | **预览** | Markdown 或纯文本源码 |

**想保留 YAML 注释？** 先点左侧文件名旁的下载图标保存源数据。左侧「格式化」「压缩」和右侧「原格式」都会重新生成文本，可能移除注释或改变锚点名称。

<details>
<summary><strong>支持的格式与处理限制</strong></summary>

- **YAML / YML** 支持锚点、别名、合并键和多文档。多文档按数组展示，选择原格式导出时保留 `---` 分隔。
- **JSON / JSONC** 支持注释和尾逗号。**JSON Lines / NDJSON** 每个非空行是一条记录。
- **TOML / XML** 支持树形查看和格式转换。TOML 顶层须为对象，不能包含 `null`。XML 的属性和叶子值按字符串读取。
- **CSV / TSV** 使用首行作为列名，保留前导零。重复列名会自动加序号。
- **Markdown / 纯文本** 支持源码和预览。Markdown 预览会过滤图片、脚本和嵌入内容。

使用 UTF-8 文本，默认上限为 **5 MiB**。树形视图最多显示 50 万个节点，表格视图最多显示 1,000 列，导出上限为 100 万个单元格。超长编号建议写成字符串，避免跨格式转换时丢失精度。

</details>

<details>
<summary><strong>快捷键与错误定位</strong></summary>

| 操作 | macOS | Windows / Linux |
| --- | --- | --- |
| 打开文件 / 下载源数据 | ⌘ O / ⌘ S | Ctrl O / Ctrl S |
| 查找树节点 / 查找源文本 | ⌘ K / ⌘ F | Ctrl K / Ctrl F |
| 下一个 / 上一个匹配项 | Enter / Shift Enter | Enter / Shift Enter |
| 格式化 / 撤销 | ⌘ Shift F / ⌘ Z | Ctrl Shift F / Ctrl Z |

解析失败时，点击左下角带行列号的提示即可跳到出错位置。若内容被识别为纯文本，先手动选择 YAML 或 JSON 再检查。

</details>

## 数据会发到哪里？

- **粘贴和打开文件** 都在浏览器内解析。页面不会上传或自动保存文档，刷新前请下载需要保留的内容。
- **导入 URL** 默认由浏览器直接请求公开的 HTTPS 地址。勾选「通过本站 Worker 加载」后，Worker 会收到完整地址。请勿使用含令牌或签名的链接。[了解代理允许的域名和大小限制](./docs/deployment.md#远程导入)
- **分享链接** 包含压缩后的完整源文本。任何拿到链接的人都能还原内容，链接没有过期或撤销机制。分享前请移除密码、密钥和个人信息。

## 本地运行

需要 Node.js 22.19.0 或更高版本。本地使用无需 Cloudflare 账号。

```bash
git clone https://github.com/smingliang/data-viewer.git
cd data-viewer
npm ci
npm run dev
```

打开终端显示的地址，默认是 [http://localhost:8787](http://localhost:8787)。运行 `npm run check` 可单独测试，`npm run build` 会重新打包浏览器依赖并运行测试。

## 部署到 Cloudflare

本仓库的 `main` 分支已连接 Cloudflare Workers Builds。推送到 `main` 后，Cloudflare 会拉取代码，构建和测试通过后自动发布。

要部署自己的实例、配置 GitHub 自动发布，或调整 `ALLOWED_HOSTS` 和 `MAX_FETCH_BYTES`，请看 [部署与配置指南](./docs/deployment.md)。
