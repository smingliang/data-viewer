// 示例数据
export const SAMPLES = {
  yaml: {
    name: 'config.yaml',
    text: `# 应用配置
app:
  name: atlas-api
  version: "1.2.0"
  environment: production
  debug: false

server:
  host: 0.0.0.0
  port: 8080
  timeout: 30
  cors:
    enabled: true
    origins:
      - https://example.com

database:
  type: postgresql
  host: localhost
  port: 5432
  pool:
    min: 2
    max: 10

features:
  - auth
  - cache
  - metrics`,
  },
  json: {
    name: 'example.json',
    text: `{
  "name": "DataLens",
  "version": "1.0.0",
  "private": true,
  "description": "通用在线数据查看器",
  "keywords": ["json", "yaml", "toml", "xml", "csv"],
  "author": { "name": "Alex", "url": "https://example.com" },
  "stats": { "stars": 1280, "forks": 96, "ratio": 0.075, "updated": "2026-12-11T09:00:00Z" },
  "features": [
    { "id": 1, "title": "树形视图", "enabled": true, "tags": ["折叠", "搜索"] },
    { "id": 2, "title": "格式转换", "enabled": true, "tags": ["JSON", "YAML", "TOML"] },
    { "id": 3, "title": "表格视图", "enabled": true, "tags": [] },
    { "id": 4, "title": "分享链接", "enabled": false, "tags": null }
  ]
}`,
  },
  compose: {
    name: 'docker-compose.yml',
    text: `# 一个 docker-compose 示例
version: "3.9"
services:
  web:
    image: nginx:1.27-alpine
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./nginx.conf:/etc/nginx/nginx.conf:ro
    depends_on: [api]
  api:
    build: ./api
    environment:
      NODE_ENV: production
      DATABASE_URL: postgres://app@db:5432/app
      DEBUG: false
      WORKERS: 4
    restart: unless-stopped
  db:
    image: postgres:16
    volumes:
      - pgdata:/var/lib/postgresql/data
volumes:
  pgdata: {}
---
# 第二个文档
kind: ConfigMap
apiVersion: v1
metadata:
  name: app-config
data:
  LOG_LEVEL: info
`,
  },
  toml: {
    name: 'Cargo.toml',
    text: `[package]
name = "data-lens"
version = "0.1.0"
edition = "2021"
authors = ["Alex <alex@example.com>"]

[dependencies]
serde = { version = "1.0", features = ["derive"] }
tokio = { version = "1", features = ["full"] }

[profile.release]
lto = true
opt-level = 3

[[bin]]
name = "lens"
path = "src/main.rs"
`,
  },
  xml: {
    name: 'pom.xml',
    text: `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <groupId>com.example</groupId>
  <artifactId>demo</artifactId>
  <version>1.0.0</version>
  <!-- 依赖 -->
  <dependencies>
    <dependency scope="compile">
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-web</artifactId>
    </dependency>
    <dependency scope="test">
      <groupId>junit</groupId>
      <artifactId>junit</artifactId>
    </dependency>
  </dependencies>
</project>`,
  },
  csv: {
    name: 'users.csv',
    text: `id,name,email,age,city,active
1,张三,zhangsan@example.com,28,北京,true
2,李四,lisi@example.com,34,上海,false
3,王五,wangwu@example.com,22,深圳,true
4,赵六,zhaoliu@example.com,41,杭州,true
5,"Smith, John",john@example.com,37,"New York",false`,
  },
  tsv: {
    name: 'inventory.tsv',
    text: `sku\tname\tstock
A-001\t笔记本\t24
A-002\t签字笔\t100
A-003\t文件夹\t15`,
  },
  jsonl: {
    name: 'events.jsonl',
    text: `{"ts":"2026-12-11T09:00:01Z","level":"info","msg":"server started","port":8787}
{"ts":"2026-12-11T09:00:05Z","level":"debug","msg":"GET /api/health","status":200,"ms":3}
{"ts":"2026-12-11T09:01:12Z","level":"warn","msg":"slow query","ms":1240}
{"ts":"2026-12-11T09:02:40Z","level":"error","msg":"upstream timeout","retry":true}`,
  },
  markdown: {
    name: 'NOTES.md',
    text: `# DataLens 示例笔记

支持 **GFM** 语法：表格、任务列表、代码块。

## 待办

- [x] JSON / YAML 查看
- [x] 格式互转
- [ ] 更多格式

## 表格

| 格式 | 树形 | 表格 |
| ---- | ---- | ---- |
| JSON | ✅ | ✅ |
| CSV  | ✅ | ✅ |

\`\`\`yaml
key: value
\`\`\`

> 所有解析都在浏览器本地完成。
`,
  },
};
