# 有聚点

产品已由“会聚”更名为“有聚点”。现有仓库／本机目录名、`@huiju/*`包名、数据库名、服务名、存储键与历史设计稿文件名继续沿用，避免影响既有环境和数据；历史资料中的旧名称指同一产品。微信公众平台登记名称需在平台侧另行修改，本仓库修改不代表平台改名或发布完成。

有聚点是面向地产教育机构及学员的活动与会员协作产品。

## 项目与状态入口

项目已具备微信小程序、管理后台和 NestJS API 工程。产品范围以[首期 PRD](docs/product/首期PRD.md)、[导航文档](docs/product/小程序框架与导航.md)及已确认的专项需求为准。

当前任务、待验收项及带观察时间的环境信息统一见 [HANDOFF](HANDOFF.md)；已完成的实现与分层验证证据见[实现日志索引](docs/implementation-log/README.md)。这些记录不代表本次已重新验证运行环境、数据库、真实微信、真机或部署状态。

## 入口文档

- [文档总索引](docs/README.md)
- [设计版本与采用状态](设计稿/README.md)
- [首期 PRD](docs/product/首期PRD.md)
- [小程序框架与导航](docs/product/小程序框架与导航.md)
- [技术选型与项目结构](docs/architecture/技术选型与项目结构.md)
- [首个业务流程技术设计](docs/architecture/first-flow.md)
- [AI 活动草拟技术设计](docs/architecture/ai-activity-draft.md)
- [本地工程基线与迁移流程](docs/architecture/engineering-baseline.md)
- [版本路线图](docs/product/版本路线图.md)
- [项目协作规则](AGENTS.md)
- [当前任务交接](HANDOFF.md)
- [实现日志](docs/implementation-log/README.md)
- [开发踩坑与防复发](docs/开发踩坑与防复发.md)
- [验证与验收](docs/testing/README.md)
- [API与配置](docs/api/README.md)
- [资源、缺失图标与设计差异](docs/资源/资源清单.md)
- [工程脚本与副作用](scripts/README.md)
- [参考项目实践与落地](docs/architecture/工程实践借鉴.md)

## 常用检查

在根目录按目标选择一条命令，以下示例均只预览检查计划。

```powershell
corepack pnpm verify:plan apps/miniapp/src/pages/activity/index.vue
corepack pnpm verify:plan --level targeted apps/miniapp/test/activity-search.test.mjs
corepack pnpm verify:plan --level module apps/admin/src/App.vue
corepack pnpm verify:plan --level full
```

日常修改按[最小验证矩阵](docs/testing/README.md#最小验证矩阵)选择基础检查或定向测试。完整工程回归使用 `corepack pnpm verify`。详见[检查计划](scripts/README.md#检查计划)。

## 目录职责

- `apps/miniapp`：微信小程序
- `apps/admin`：管理后台
- `apps/api`：业务 API
- `packages`：跨应用工程包
- `infra`：本地与部署配置
- `docs`：产品、架构、接口、验收与实现记录
- `设计稿`：页面原稿、版本状态、设计说明与生成记录
- `scripts`：项目级开发与校验脚本

### 数据库迁移

正式迁移在 [apps/api/drizzle/](apps/api/drizzle/)。其中的 SQL 记录表结构变更，`meta/` 保存 Drizzle 的迁移顺序和结构快照。从仓库根目录做静态检查时，运行 `corepack pnpm --filter @huiju/api db:check`，让工具在 API 工作目录下解析 `./drizzle`。[迁移配置](apps/api/drizzle.config.ts) · [迁移流程](docs/architecture/engineering-baseline.md)

根目录的 `drizzle/` 是一次历史检查留下的本机目录。2026-10-29 核对报名名单公开字段时，工具首次从仓库根目录运行，创建了 `drizzle/meta/_journal.json`。该文件的 `entries` 为空，目录中没有迁移 SQL。随后已从 API 工作目录重新检查通过。这个目录保留原位，查找或新增迁移请使用上面的正式目录。[当次实现记录](docs/implementation-log/2026-10.md#2026-10-29第5项报名名单公开字段代码与l1完成待本地迁移验收)

### 本机运行文件

| 路径 | 用途 |
| --- | --- |
| `.local-uploads/` | API 在本机保存的上传文件，例如会员头像、活动封面。预览页面可能仍在引用这些文件。默认路径相对于 API 进程的工作目录，实际位置以本机 `LOCAL_*_DIRECTORY` 配置为准。[媒体目录配置](.env.example) |
| `.codex-runtime-logs/` | 本机调试和联调产生的运行日志、临时预览产物及过程截图，排查某次运行时按任务或日期查找。 |
| `screenshots/` | 本机临时截图，用于当次页面对照、排查和复测。需要随仓库查阅的历史验收图见[验收截图目录](docs/资源/验收截图/)；设计原稿和采用状态见[设计版本表](设计稿/README.md)。 |
