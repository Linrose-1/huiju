# 工程脚本

只保存可重复执行的开发、生成和校验脚本。一次性人工命令不沉淀到这里。

| 根目录命令 | 用途与副作用 |
| --- | --- |
| `corepack pnpm dev:api:local-test` | 构建后启动仅监听 127.0.0.1:3001 的测试 API。读取 `TEST_DATABASE_URL`，只允许本机 3306 上的 `huiju_isolated_test`，使用模拟微信身份、手机号和独立媒体目录。启动不迁移数据库 |
| `corepack pnpm dev:miniapp:local-test` | 生成并监听微信开发产物，固定连接3001测试API；登录页提供测试头像和模拟手机号，正常build不启用；`build --mode local-test`拒绝执行 |
| `corepack pnpm verify:plan [--level 范围] [--contract] <文件...>` | 按显式相对路径预览检查建议，不执行检查、不读取环境文件、不连接外部服务。未知路径非零退出 |
| `corepack pnpm api:check` | 构建 API、导出临时 OpenAPI、生成临时客户端文本并比较现有产物；漂移非零退出，不覆盖仓库产物 |
| `corepack pnpm api:generate` | 构建 API 并覆盖正式 OpenAPI、客户端生成文件；仅在契约确实需要同步时执行并审阅 diff |
| `corepack pnpm test:scripts` | Node 内置测试；包含临时文件测试，完成后清理自身文件 |
| `corepack pnpm verify` | lint、类型检查、脚本和应用测试、构建、迁移静态检查、契约比较；不会自动安装、迁移或部署 |

## 检查计划

按目标选一条预览。输出中的 `commands` 供 PowerShell 使用，`manual` 提醒需核对的条件，`uncovered` 列出未识别路径。

```powershell
# 文案或样式微调，默认 basic
corepack pnpm verify:plan apps/miniapp/src/pages/activity/index.vue
# 接口与页面定向测试，仅运行建议中的指定用例文件
corepack pnpm verify:plan --level targeted apps/api/test/circle.spec.ts apps/miniapp/test/circle-ui.test.mjs
# 接口契约发生变化
corepack pnpm verify:plan --contract apps/api/src/flow/dto.ts
# 对应应用回归，可同时列出多个受影响应用的文件
corepack pnpm verify:plan --level module apps/admin/src/App.vue
# 全项目回归预览
corepack pnpm verify:plan --level full
```

使用具体文件，避免通配符。定向模式识别 API 与后台 `test/` 下的 `*.spec.ts` 或 `*.test.ts`、小程序 `test/` 和根 `scripts/` 下的 `*.test.mjs`。漏填测试文件时返回非零，不回退到整端测试。模块模式按所列应用或根脚本选择套件，共享包变更须列出受影响的消费者。全项目模式仅建议一次完整回归。

显式列出 OpenAPI 或生成客户端产物会建议 `api:check`，其他契约变更用 `--contract` 指明。schema 或迁移保留 `db:check`。规划器不读取差异，需自行判断实际风险和证据缺口。文件级差异检查不覆盖未跟踪文件，删除文件也无需运行 lint。

## 本地运行与副作用

本地模拟模式：先运行上述测试API命令，再在另一个终端启动测试小程序。微信工具打开`apps/miniapp/dist/dev/mp-weixin`，如新增模块未识别，刷新项目文件列表及编译缓存后完整编译。API脚本在NODE_ENV未设置时默认development，显式production/test一律拒绝。在“我的 → 切换测试身份”选择林舟、许知夏、陈嘉木、苏雨禾、周明远，或在“更多测试身份…”选择叶青、未完善资料游客，均标记“测试”。各身份在真实本地库独立保存资料、邀请、报名和意向，切换会清理旧会话并重新识别，不删除业务记录；清缓存也不删除库内记录。手机号19900000001–19900000007为模拟号码，不代表已通过微信认证。未完善身份可在资料页主动使用测试头像、对应身份的模拟手机号并设置测试名称；完成后会改变该游客在本地库的状态。启动脚本不自动导入或清空数据，仅使用明确标记的本地测试活动。

恢复真实微信模式：停止小程序测试编译，运行`corepack pnpm dev:miniapp`，通过本机忽略配置指定正常API地址（本次为`http://127.0.0.1:3012/api/v1`，默认值以环境解析为准）；也可停止3001测试服务。两种环境缓存按API地址隔离，测试令牌不能登录正常API。测试服务依赖开发依赖@nestjs/testing和独立scripts入口，正式main不导入测试适配器；禁止部署此脚本。模拟模式验证不计为客户AppID、真实手机号或真机验收。回环地址仅供本机微信工具，手机不能直接访问；真实微信身份不会自动成为上述模拟会员。

2026-10-20 的本机操作见十月实现日志中的[模拟账号与测试数据清理记录](../docs/implementation-log/2026-10.md#2026-10-20清理本地模拟账号及测试互动保留演示内容)和[小程序、编译监听及 API 停服回执](../docs/implementation-log/2026-10.md#2026-10-20本轮改动整理文档同步与git交付)。

数据库、真机和页面验证按[验证矩阵](../docs/testing/README.md#最小验证矩阵)及已有授权执行。出现其他工作区改动引起的失败时单独注明归属。

`api:check` 从当前源码先构建，避免直接比对陈旧 dist；完整 `verify` 已构建 API，内部直接调用比较脚本以避免重复构建。契约导出组装 Nest 应用但不监听端口，模块初始化必须保持无数据库写入和外部调用副作用。

## 会员重新申请隔离验证

在已授权的本机 `huiju_isolated_test` 完成 0042 迁移并构建当前 API 后，可在仓库根目录用 `NODE_ENV=development` 和明确的 `TEST_DATABASE_URL` 执行 `node apps/api/scripts/membership-reapplication-isolated-test.mjs --local-test`。脚本校验目标后短暂启动本机回环 HTTP 服务，使用合成组织、会员、管理员和凭证，检查并发申请、撤销与跨组织审批、会费调整和历史保留，结束后清理合成记录。后台审批通过服务层调用，不验证浏览器或后台登录。

## 推荐数据清理（执行需单独授权）

`apps/api/scripts/recommendation-cleanup.mjs` 调用推荐记录模块的清理方法，清除超过30分钟的结果载荷及超过90天的效果明细。它不会加载环境文件，不由服务启动或普通测试调用。先构建 API 并确认推荐迁移已应用，再在获授权的环境中显式提供 `DATABASE_URL`，执行 `node apps/api/scripts/recommendation-cleanup.mjs --apply --database-target=<主机:端口/库名>`；如需环境文件，由操作者显式使用 Node `--env-file`。目标必须与连接严格一致，不接受URL查询参数。禁止把连接串或密码放入命令参数。

此入口不自带调度，也不代表已在任何数据库执行；未安排维护调用时，读取仍按30分钟过期拒绝访问，但物理清理尚未发生。普通 `test:scripts` 只校验参数与拒绝执行路径，不连接数据库。真实清理频率和运行安排应在目标环境启用时明确。

## 后台账号维护（执行需单独授权）

`apps/api/scripts/admin-account.mjs` 是部署维护入口，不由应用启动、迁移或普通测试调用。0005必须先应用。初始超管用 `--mode=bootstrap`，已有超管找回用 `--mode=recover`；都需 `--apply`、`--username=<登录名>`、`--database-target=<主机:端口/库名>`，初始化另需 `--display-name=<显示名称>`。目标须与进程中的 DATABASE_URL 严格匹配，不接受额外URI查询参数。

由维护人员在交互终端运行；需要时明确使用 Node 的 `--env-file` 指定已授权环境文件，禁止把连接串或密码放入命令参数。密码在终端双次隐藏输入，12–128位且包含字母与数字，脚本不打印密码/SQL错误。初始化已有超管时拒绝；恢复仅针对超管并撤销全部旧会话，二者均要求下次登录改密、记录维护审计。账号创建和恢复是真实数据库写入，不能因脚本已存在或语法检查通过而默认获得执行授权。

后台开发使用 `corepack pnpm dev:admin --host 127.0.0.1`；Vite默认将`/api`代理到127.0.0.1:3000，可仅为开发进程设置`ADMIN_API_PROXY`切换已授权API。后端`ADMIN_ORIGIN`须精确匹配浏览器origin，本地HTTP另需`ADMIN_ALLOW_LOCAL_HTTP=true`；生产禁止该例外。代理配置不是数据库、账号初始化或部署授权。


## 小程序独立视觉预览

执行 `node scripts/preview-miniapp.mjs`，访问 `http://127.0.0.1:4176/?page=activity`。
支持 page：`login`、`activity`、`assistant`、`mine`、`detail`、`form`、`result`、`registrations`。

- 使用已安装的 Vite、Vue 编译器与真实页面组件，临时文件写入被忽略的 `.codex-runtime-logs/visual-preview`；不改小程序入口或打包配置。
- 固定本机 127.0.0.1:4176，端口占用时报错，不抢占服务。不加载 .env、不连接 API/数据库、不执行微信登录，不生成可用会话。全部示例数据明确标注；写入方法抛出“视觉预览不执行业务写入”。
- 身份、API、导航和微信服务仅在此预览内替换，未声明的服务导入直接拒绝。正式应用继续使用原真实服务和鉴权。
- 原生 view/text/image/scroll-view 映射到浏览器元素，rpx 按视口换算，原生标题、底部导航及 uni-icons 使用简化外壳。因此只能检查主要布局、换行、选中样式与滚动，不能证明微信原生控件、胶囊、安全区、键盘、登录权限、请求状态或真实业务成功。
- 关闭该命令即可停止预览。无需安装、迁移或创建测试库。视觉证据与差异见 `docs/资源/验收截图/前端复刻-独立预览/README.md`。
