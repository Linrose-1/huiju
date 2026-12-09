# api

有聚点业务 API，技术栈为 Node.js 24 LTS + NestJS + TypeScript + MySQL + Drizzle ORM。

首期采用模块化单体，一个服务进程承载身份、会员、活动、报名、统计、通知、内容配置和 AI 适配模块。

本地环境、MySQL 8.4 LTS、迁移命令与 OpenAPI 客户端生成见[工程基线](../../docs/architecture/engineering-baseline.md)。

## 测试范围

[API 测试目录](test/)包含业务规则、接口契约和数据库集成用例。HTTP 用例会启动 Nest 应用并向本机回环端口发送请求，覆盖[健康接口](test/health.e2e.spec.ts)、[商友圈请求参数](test/circle-http.spec.ts)、[会员二维码响应与缓存](test/member-qr-http.spec.ts)和[基本管理员访问权限](test/basic-admin-http.spec.ts)等场景。

上述业务 HTTP 用例使用服务或数据库替身。需要验证真实 MySQL 行为时，另有[多连接并发测试](test/flow-concurrency.spec.ts)等用例，须显式启用并核对获授权的目标库。按改动选择检查项见[验证与验收](../../docs/testing/README.md)。
