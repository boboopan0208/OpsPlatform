注意事项：

1、每次改动完成后，都必须创建一个对应的Git commit，以便后续追踪和回滚。

2、每次改动后，都必须编写或更新相关测试，并在交付给用户前，确保所有测试和验证全部通过。

---

# OpsPlatform 多智能体研发宪章与全局架构红线

本项目为**轻量级企业智能运维服务管理平台（OpsPlatform）**，工作区固定目录：
`D:\Work\bobpan-company\微创公司介绍\自研项目\2027年\智能运维平台`

完整全局架构蓝图持久化于 [docs/00-MASTER-ARCHITECTURE.md](docs/00-MASTER-ARCHITECTURE.md)，所有后续跨会话迭代（M0～M6）必须无条件继承并遵守本宪章。

---

## 一、研发铁律（硬红线）

1. **阶段强门禁制**：严禁越界开发未获产品经理授权的后续里程碑业务代码。每一阶段必须按里程碑清单验收通过后，方可进入下一阶段。
2. **契约先行与零漂移**：所有数据结构与接口必须先定义于 `schemas/v1/*.schema.json` 与 `schemas/openapi/openapi.v1.yaml`，代码实现与前端客户端严格遵循契约。
3. **中文路径与 Windows 防坑硬约束**：
   - 所有源码与文档（`.go`, `.ts`, `.tsx`, `.json`, `.sql`, `.yaml`, `.md`）强制采用 **UTF-8 无 BOM** 编码，行尾统一 LF。
   - Go 编译强制启用 `CGO_ENABLED=0` 生成零外部 C 依赖的纯静态单二进制可执行文件。
   - 所有脚本引用路径必须用双引号包裹相对路径（如 `"%~dp0"` / `$PSScriptRoot`），严禁硬编码绝对路径或未加引号的路径拼接。
   - 每个 `.ps1` 运维脚本必须配套提供同名的 `.cmd` 双击启动器（内部以 `powershell -NoProfile -ExecutionPolicy Bypass -File ...` 调用），规避 Windows PowerShell 默认执行策略拦截。
4. **先自检全绿再交付**：任何交付前必须以 `Agent-QA` 身份完整跑通自动化自检流水线（静态编译、单测、数据库迁移 up/down 回滚、Bundle Schema Linter、OpenAPI 导出、前端类型检查与 PWA 打包、真实服务拉起探针、开源协议合规扫描），清理后台进程后方可交付。
5. **开源协议合规白名单（CI 强制拦截）**：
   - 仅允许 `MIT`、`Apache-2.0`、`BSD-2-Clause`、`BSD-3-Clause`、`ISC`（以及 Go 标准库同等宽松协议）。
   - **严禁**引入 `GPL`、`AGPL`、`SSPL`、`BUSL` 等传染性或商业受限许可组件。
   - **严禁**引入重型黑盒 ORM（如 GORM）及重型外部引擎（如 Flowable、Camunda、Neo4j、n8n、Temporal）。
6. **Git 版本卫生红线**：
   - 严禁将 `node_modules/`、`dist/`、编译产物 `bin/`、发布包 `releases/`、本地临时数据库 `data/*.db` 纳入 Git 跟踪。
   - 默认开发在 `dev` 分支进行，合并至 `main` 与打 Release Tag 必须经产品经理验收确认。

---

## 二、技术栈与底座硬约束

| 层次 | 强制选型与规范 |
| :--- | :--- |
| 后端微内核 | `Go 1.24+`（`CGO_ENABLED=0` 单二进制 `embed.FS` 内嵌前端静态资源、Bundles、Schemas、Migrations）+ `Huma v2`（契约优先 OpenAPI 3.1）+ `sqlx` & `Squirrel` + 自研 `Dialect` 适配层 + `expr-lang/expr` + `dop251/goja`（200ms 熔断沙箱）+ `Casbin` + `go-oidc` |
| 前端双端 PWA | `React 19` + `TypeScript 5` + `Vite` + `vite-plugin-pwa` + `TailwindCSS v4` + 无头原语自封装 `formless-ui`（现代清爽无表单阅读态风格，严禁全站传统网格边框表单风）+ `TanStack Query v5` + `Zustand` + `AntV G6 v5` + `@xyflow/react` & `dagre` + `i18next` |
| 多数据库与信创兼容 | 统一 ANSI SQL 子集 + `Dialect` 方言层，兼容 PostgreSQL 16+、MySQL 8.0+ 及国产信创库（人大金仓 KingbaseES、openGauss、达梦 DM8）；主键统一采用趋势递增分布式 `BIGINT`（禁用自增锁）；本地无 Docker 环境自动回退纯 Go `modernc.org/sqlite` 零依赖预览 |
| 样板应用包（3 个正交 Bundle） | `cmdb.core`（服务与资源本体库）、`itsm.incident`（事件与服务请求管理）、`itsm.change`（变更与风险管控） |

---

## 三、六大核心引擎红线摘要（M1～M6 严格遵守）

1. **声明式元数据内核（Schema-as-Code）**：`Bundle` 命名空间化与 `<bundle>:<entity>` 跨包引用；`systemFields`（物理索引列）+ `customFields`（JSONB/JSON）混合存储；全量动态词条强制 `{"zh-CN": "...", "en-US": "..."}` 双语结构；PC 端 `SPLIT_PANE_65_35` 无表单工作台 + 移动端 `ACTION_CARD_STREAM` 行动卡片流。
2. **面向对象 CMDB 与动态拓扑**：4 核心表（`cmdb_class_meta`、`cmdb_rel_class_meta`、`cmdb_ci_instance`、`cmdb_rel_instance`）+ 物化路径单继承与 `traits_json` 混入 + 防环 `WITH RECURSIVE` 与 5 跳有界预计算闭包表 `cmdb_topology_closure`。
3. **全域时区、工作日历与免轮询 SLA**：库内与接口 100% UTC；展示按 `用户偏好 -> 站点时区 -> 租户默认时区` 回退；`core_work_schedule` + `core_schedule_override`（支持法定节假日与 `MAKEUP_WORKDAY` 调休补班）；事件驱动免轮询 SLA + `timer_version` $O(1)$ 无锁作废 + `sys_delay_trigger`（`FOR UPDATE SKIP LOCKED`）。
4. **双层轻量混合流程引擎**：外层主干状态机 + 内层 7 类标准节点 DAG（`START`/`END`/`APPROVAL`/`CONDITION`/`PARALLEL_SPLIT`/`PARALLEL_JOIN`/`SUB_TASK`/`CONNECTOR`/`AI_AGENT`）；5 张持久化表（`wf_definition`, `wf_instance`, `wf_token`, `wf_user_task`, `wf_step_log`）；执行拓扑与 `uiLayout` 分离，异步节点零协程阻塞。
5. **五层零信任权限漏斗与行级隔离**：L0 租户硬隔离 -> L1 Casbin 动作鉴权 -> L2 六类数据范围 -> L3 `ticket_participant` 协同参与 -> L4 状态驱动字段读写脱敏；`iam_role_binding` 原子绑定 `(Subject, Role, DataScope)`；隐藏裸 `*sql.DB`，暴露强制携带 `AccessIntent` 的 `ScopedRepo` 与 CTE `ScopeWeaver`。
6. **纯 Go 内嵌 AI Gateway、MCP 工具集与五道闸门 Vibecoding**：三级模型路由 + PII 脱敏；零特权 MCP 透传 `PermissionEnvelope`（L0/L1/L2 HITL）；两阶段混合拓扑 RCA（Go 30ms 时空剪枝 + 推理模型 + 反幻觉硬核验）；五道闸门 Vibecoding（符号表注入 -> Schema/DAG Linter -> 预编译与双语补齐 -> DB Rollback 沙箱推演 -> 可视化 Diff 与热切换，最多 3 轮自愈）。

---

## 四、六大研发智能体职责与目录写权限边界

| 智能体角色 | 独占写权限目录 | 核心职责 |
| :--- | :--- | :--- |
| `Agent-Arch` | `schemas/`, `docs/`, `AGENTS.md` | 契约先行维护 JSON Schema、OpenAPI 3.1 与架构宪章 |
| `Agent-DB` | `db/`, `server/internal/kernel/dialect/` | 维护跨库 ANSI SQL 迁移脚本、索引策略与多方言适配 |
| `Agent-Go` | `server/`（除 dialect 外或协同维护） | 开发 Go 微内核引擎与 Huma API，核心包单测覆盖率 ≥ 80% |
| `Agent-UI` | `web/` | 基于强类型客户端开发 `formless-ui` 无表单桌面工作台与移动 PWA |
| `Agent-Bundle` | `bundles/` | 不改底座源码，纯用声明式 JSON 构建三大业务样板应用包 |
| `Agent-QA` | `scripts/`, `releases/` | 拥有交付一票否决权，负责全自动自检流水线、许可证审查与跨平台发布打包 |

---

## 五、七阶段研发里程碑（M0～M6）

- **M0 (`v0.1.0-alpha`)**：工程脚手架、契约基线、双库迁移框架、Go 单二进制内嵌 React PWA 空壳、中英双语切换、四大傻瓜式运维脚本。
- **M1 (`v0.2.0-alpha`)**：多租户登录认证、组织/支持组/站点时区、含中国调休的工作日历、五层权限引擎与 `ScopeWeaver`。
- **M2 (`v0.3.0-beta`)**：CMDB 类继承与关系类引擎、混合存储与防环闭包表、AntV G6 动态拓扑画布（样板应用 1：`cmdb.core`）。
- **M3 (`v0.4.0-beta`)**：Bundle 动态加载器、事件状态机、BMC 式左快照+右协同无表单工作台、移动卡片流、事件驱动 SLA 计时器。
- **M4 (`v0.5.0-beta`)**：类 DWPC 服务商城与动态问卷、React Flow 7 节点流程设计器、中国式会签/退回/拆单/Webhook（样板应用 2：`itsm.incident`）。
- **M5 (`v0.8.0-rc`)**：拓扑联动变更管控（样板应用 3：`itsm.change`）、AI Gateway + MCP 工具集、两阶段拓扑 RCA、五道闸门 Vibecoding 工作台。
- **M6 (`v1.0.0-GA`)**：无状态多副本高可用压测、开源合规终审、Linux（`amd64` / 鲲鹏 `arm64` / 龙芯 `loong64`）一键离线发布包。
