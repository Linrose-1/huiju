# 项目文档索引

最新进度与待办见[当前任务交接](../HANDOFF.md)。

## 找需求

- **查原话和原图**从[《待做需求原话》](product/待做需求原话.md)按批次、编号找到来源。**接手开发或验收**从[《需求任务方案》](product/需求任务方案.md)按子项查看当前方案、待定问题和验收条件。
- **正式产品范围**见[首期 PRD](product/首期PRD.md)、[小程序导航](product/小程序框架与导航.md)和[版本路线图](product/版本路线图.md)。
- **追溯早期需求和讨论**见[老板需求收集](product/老板需求收集.md)、[老板需求解决方案讨论](product/老板需求解决方案讨论.md)和[项目审阅优化需求](product/项目审阅优化需求.md)。各条的确认范围见原记录。
- **专项需求**见[学友圈 1.5](product/学友圈1.5需求草案.md)、[智能活动推荐](product/智能活动推荐.md)、[后台运营与协议流程](product/后台运营与协议流程.md)、[MCP 接入设置与验收](product/MCP接入设置.md)和[独立部署与品牌定制](product/独立部署与品牌定制.md)。

- **归档资料**见[首期需求草案](archive/首期需求草案.md)和[12 月 7 日会员与活动运营审阅稿](archive/有聚点会员与活动运营需求方案（2026-12-07）.docx)。

## 找设计

- **页面设计**从[设计版本表](../设计稿/README.md)查原稿、采用状态和版本关系。从[资源清单](资源/资源清单.md)查原始图片、生成素材和应用内实际使用的资源。
- **技术架构**见[技术选型与项目结构](architecture/技术选型与项目结构.md)、[身份与会话](architecture/auth.md)、[权限策略](architecture/permissions.md)、[数据关系](architecture/database.md)和[活动与报名状态](architecture/first-flow.md)。长期技术决策见 [ADR](adr/)，参考项目的工程取舍见[工程实践借鉴](architecture/工程实践借鉴.md)。
- **接口与客户端**从 [API 文档](api/README.md)查接口契约、配置和客户端生成约定。

## 找验收

- **怎么验收**见[验证与验收](testing/README.md)。运行检查前可在[工程脚本说明](../scripts/README.md)查命令及其副作用。
- **验收当前体验版**从[正式版上线检查清单](testing/正式版上线检查清单.md)核对微信版本、协议、会员认定、后台角色和内容审核的待验项。
- **已经测过什么**见[按月实现日志](implementation-log/README.md)，可直接查[十二月](implementation-log/2026-12.md)、[十一月](implementation-log/2026-11.md)、[十月](implementation-log/2026-10.md)和[九月](implementation-log/2026-09.md)。
- **过去的交付、部署与验收回执**见[历史交接回执](HANDOFF-历史回执.md)。长期验收截图按[资源清单](资源/资源清单.md)定位，环境和时间以原记录为准。
- **已验证的常见问题**见[开发踩坑与防复发](开发踩坑与防复发.md)。

## 找部署

- **本机环境**见[本地工程基线](architecture/engineering-baseline.md)，含 MySQL、迁移和本地构建步骤。
- **服务器部署**见[后端与管理后台部署交接](../infra/deploy/README.md)，含服务器 Agent 交接、配置和部署后核验。
- **微信发布**见[正式版上线检查清单](testing/正式版上线检查清单.md)，用于提审与发布前核对。
