# OpsPlatform 全局架构蓝图（Master Architecture Blueprint）

> 文档版本：`v0.1.0-alpha`（M0 基线）  
> 适用范围：M0～M6 全生命周期研发、评审与跨会话上下文锚定

---

## 1. 产品定位与核心设计原则

对标 **ServiceNow** 与 **BMC Helix**（深度借鉴 DWPC 服务目录商城、Business Workflows “无表单”协同工作台、Discovery 动态服务拓扑、Innovation Studio 应用包引用机制），打造一款**比传统套件轻十倍、原生支持 Vibecoding 持续配置演进、支持高并发高可用、全面兼容开源与国产信创环境**的企业级运维服务管理底座。

起步阶段严禁堆砌全套臃肿 ITSM 模块，仅通过 **3 个能力正交的样板应用包（Bundle）** 全面验证底座可配置能力：

1. **`cmdb.core`（服务与资源本体库）**：动态类继承、关系类一等公民约束、动态服务拓扑视图与影响面分析。
2. **`itsm.incident`（事件与服务请求管理）**：类 DWPC 服务目录商城 + 无表单双栏协同工作台 + 移动 PWA 行动卡片流 + 免轮询 SLA。
3. **`itsm.change`（变更与风险管控）**：穿透 CMDB 拓扑自动评估影响面与动态路由会签 + 外部 Webhook 自动化履约。

---

## 2. 技术栈与开源合规红线

### 2.1 后端微内核（`server/`）
- **运行语言与打包**：`Go 1.24+`，强制开启 `CGO_ENABLED=0` 编译为无外部动态库依赖的纯静态单二进制可执行文件，利用 `embed.FS` 内嵌前端静态产物、标准 `bundles/`、`schemas/` 与 `db/migrations/`（同时支持运行期外置目录热覆盖）。
- **API 契约层**：`Huma v2`（契约优先，代码即文档，自动导出标准 OpenAPI 3.1 规范）。
- **数据访问层**：`sqlx` + `Squirrel` + 自研 `Dialect` 多数据库适配层（**严禁引入 GORM 等重型黑盒 ORM**）。
- **规则与脚本引擎**：`expr-lang/expr`（强类型路由、SLA 触发条件与权限表达式）+ `dop251/goja`（200ms 强熔断纯 Go JavaScript 转换沙箱）。
- **安全与身份**：`Casbin`（L1 动作鉴权）+ `go-oidc`（标准 OIDC/SSO 接入）。

### 2.2 前端双端自适应 PWA（`web/`）
- **基础框架**：`React 19` + `TypeScript 5` + `Vite` + `vite-plugin-pwa` + `TailwindCSS v4`。
- **界面体系**：基于无头原语自封装 `packages/formless-ui`（现代清爽“无表单”阅读态优先风格，严禁全站套用传统网格边框后台表单风）。
- **状态与数据**：`TanStack Query v5` + `Zustand` + 基于契约的强类型 `packages/api-client`。
- **可视化画布**：`AntV G6 v5`（CMDB 分层泳道拓扑画布）+ `@xyflow/react` & `dagre`（7 节点流程编排画布）。
- **国际化**：`i18next` + 动态元数据原生中英双语字典（静态 UI 与后端动态元数据同步切换，杜绝半中半英）。

### 2.3 多数据库与信创兼容策略
- **一套 ANSI SQL 子集 + `Dialect` 方言层**：原生兼容 **PostgreSQL 16+**、**MySQL 8.0+** 及国产信创数据库（**人大金仓 KingbaseES**、**openGauss**、**达梦 DM8**）。
- **主键规范**：全域统一采用趋势递增分布式 `BIGINT`（数值型雪花/UUIDv7 变体），严禁依赖数据库自增锁（`AUTO_INCREMENT` / `SERIAL`）以保障分库分表及跨库平滑迁移。
- **零依赖本地预览兜底**：在无 Docker 环境的开发/产品演示机器上，内置纯 Go `modernc.org/sqlite`（零 CGO）自动回退至 `./data/dev_ops.db`，确保一键启动必达可用状态；Docker 就绪时可无缝切换至 PG 16 / MySQL 8.0 进行真实双库集成验证。

### 2.4 开源协议白名单（CI 强制扫描拦截）
- **允许协议**：`MIT`、`Apache-2.0`、`BSD-2-Clause`、`BSD-3-Clause`、`ISC`（及 Go 标准库兼容许可）。
- **禁止协议**：严禁引入任何 `GPL`、`AGPL`、`SSPL`、`BUSL` 等传染性或商业受限组件。
- **禁止重型外部框架**：严禁引入 Flowable、Camunda、Neo4j、n8n、Temporal、GORM 等重型或受限依赖。

---

## 3. 六大核心引擎底座规范（M1～M6 严格按此实现）

### 3.1 声明式元数据内核（Schema-as-Code）
- **应用包机制（Bundle）**：每个业务应用封装为带命名空间的 `Bundle`（如 `cmdb.core`、`itsm.incident`、`itsm.change`），通过 `<bundle>:<entity>` 语法跨包引用核心对象与服务目录。
- **混合存储策略**：
  - `systemFields`：映射至物理索引列，保障百万级工单/配置项高并发检索、排序与联合过滤性能。
  - `customFields`：存储于 `JSONB`/`JSON` 扩展列，实现租户级零 DDL 差异化字段扩展。
- **原生中英双语结构**：所有动态类名、字段标签、状态名、目录项均强制采用结构化双语对象：
  ```json
  { "zh-CN": "事件管理", "en-US": "Incident Management" }
  ```
- **双端渐进式视图（`progressiveViews`）**：
  - **PC 端（`SPLIT_PANE_65_35`）**：BMC 风格无表单协同工作台——阅读态优先、悬停原位编辑、顶部生命周期条与 SLA 倒计时、左侧 65% 核心态势与快照卡片、右侧 35% Activity 协同流 / 拓扑微视图 / AI 助手。
  - **移动端（`ACTION_CARD_STREAM`）**：窄屏（`<768px`）自动降维为单列行动卡片流与底部快捷导航，支持 PWA 桌面安装与离线草稿缓存。

### 3.2 面向对象 CMDB 与动态拓扑模型
- **4 张核心表**：
  1. `cmdb_class_meta`：支持物化路径单继承（如 `/BaseElement/Compute/VirtualMachine/`）与 `traits_json` 能力混入。
  2. `cmdb_rel_class_meta`：一等公民关系类，显式定义正反向语义标签、合法源/目标类路径约束、基数约束（1:1 / 1:N / M:N）、故障传播方向与影响权重。
  3. `cmdb_ci_instance`：混合存储实例宽表（系统物理列 + 自定义扩展 JSON）。
  4. `cmdb_rel_instance`：双向覆盖索引边表，支撑高速出入度遍历。
- **图遍历与预计算**：
  - 跨库兼容标准 `WITH RECURSIVE` 递归查询，通过字符串路径判重彻底阻断 `A -> B -> A` 环路死循环。
  - 维护 5 跳有界预计算闭包表 `cmdb_topology_closure`，以可控空间换取毫秒级影响面分析、根因剪枝与权限拓扑穿透。

### 3.3 全域时区、工作日历与免轮询 SLA 引擎
- **UTC 强约束**：数据库落盘与后端 API 传输 100% 强制 UTC 时间戳；前端展示层按 `用户个人偏好 -> 所属站点时区 -> 租户默认时区` 三级回退转换。
- **中国式工作日历**：
  - `core_work_schedule`：绑定 IANA 时区与多段周班次（支持跨夜班次与午休扣减）。
  - `core_schedule_override`：支持法定节假日休假覆盖及中国特有周末调休补班（`MAKEUP_WORKDAY`）。
- **事件驱动免轮询 SLA**：
  - **严禁定时全表扫描**。仅在工单启动、暂停、恢复、变更优先级或改派等生命周期事件发生时，基于工作时间窗序列交集累加已消耗秒数，前向推演精确的 `warn_at_utc` 与 `breach_at_utc`。
  - 利用 `sla_runtime_tracker.timer_version` 乐观自增实现 $O(1)$ 无锁作废旧定时任务。
  - 底层统一由 `sys_delay_trigger` 表配合 `SELECT ... FOR UPDATE SKIP LOCKED` 多副本安全拉取并触发预警/升级动作。

### 3.4 双层轻量混合流程引擎（主干状态机 + 7 节点 DAG）
- **分层职责**：外层主干状态机管控工单核心生命周期、字段只读策略及 SLA 启停；内层 DAG 引擎专精审批流与自动化履约编排。
- **7 类标准节点**：
  - 控制流：`START`、`END`、`CONDITION`、`PARALLEL_SPLIT`、`PARALLEL_JOIN`
  - 业务与人工：`APPROVAL`（支持穿透 CMDB 拓扑动态提取上游受影响业务负责人会签，内置或签、比例会签、前后加签、转交、退回任意历史节点、超时按工作日历自动升级）、`SUB_TASK`（并行拆单/子任务）
  - 自动化与智能：`CONNECTOR`（异步 Webhook 调用/回调 + `goja` 200ms 沙箱数据转换）、`AI_AGENT`（受控智能体节点）
- **5 张持久化表**：`wf_definition`（不可变版本快照，在途单严格按旧版执行完毕）、`wf_instance`、`wf_token`（含 `row_version` 乐观锁防止并行汇聚竞态）、`wf_user_task`、`wf_step_log`。
- **架构解耦**：执行语义拓扑与前端画布坐标 `uiLayout` 严格分离；所有异步与人工等待节点落库即释放 Goroutine，保证零协程阻塞。

### 3.5 五层零信任权限漏斗与拓扑行级隔离
- **五层纵深漏斗**：
  - **L0 租户硬隔离**：全表强制 `tenant_id` 过滤 + PG/金仓/openGauss 行级安全（RLS）+ SQL AST 静态校验防漏条件。
  - **L1 功能动作鉴权**：基于 `Casbin` 判定角色对资源动作的操作许可。
  - **L2 六类数据范围**：`TENANT_ALL`、`ORG_SUBTREE`、`SUPPORT_GROUP`、`SITE_REGION`、`CMDB_CLASS_PATH`、`CMDB_TOPOLOGY_SUBGRAPH`。
  - **L3 实例协同参与**：通过 `ticket_participant` 表保障提单人、处理人、Watchlist 关注人与当前审批人的实例可见性。
  - **L4 字段级控制**：基于工单当前状态动态裁决字段读写权限与敏感字段脱敏。
- **原子三元组防越权**：`iam_role_binding` 强制将 `(Subject, Role, DataScope)` 原子绑定，彻底杜绝跨角色权限笛卡尔积膨胀。
- **编译期约束与高性能查询**：
  - 业务层隐藏裸 `*sql.DB`，强制通过携带 `AccessIntent` 的 `ScopedRepo` 访问数据。
  - `ScopeWeaver` 将多维数据范围权限编译为带 `LIMIT` 止损键的独立索引 CTE `UNION` + 延迟关联回表，实现百万级行级隔离分页 `< 10ms`。

### 3.6 纯 Go 内嵌 AI Gateway、MCP 工具集与五道闸门 Vibecoding
- **分级模型网关**：支持 `FAST_TIER`（高速低成本分类/摘要）、`REASONING_TIER`（复杂根因与流程生成）、`EMBEDDING_TIER`（向量检索，无向量库时自动降级全文检索）；出站内置 PII 敏感信息脱敏器（Scrubber），针对国产信创模型提供 JSON Schema 语法约束降级保障。
- **零特权 MCP 工具矩阵**：工具调用严格透传当前用户 `PermissionEnvelope`，禁止 AI 越权提权；按风险划分为 L0（只读自动放行）、L1（变更草稿预览）、L2（高危执行强制人工签名确认卡 HITL）。
- **两阶段混合拓扑根因推演（RCA）**：
  1. Go 内核在 30ms 内综合变更时间衰减、活跃告警聚合与共同依赖祖先覆盖率执行时空剪枝，提取 Top-10 候选根因节点。
  2. 组装紧凑结构化证据包输入推理模型，经反幻觉硬核验（校验节点 ID 与边存在性）后驱动前端 AntV G6 画布高亮因果传播链。
- **受控 Vibecoding 五道闸门**：
  - **Gate 1**：租户符号表（类/字段/角色/支持组）上下文注入。
  - **Gate 2**：JSON Schema 与 DAG 拓扑静态 Linter（防孤立节点、防死环、防非法引用）。
  - **Gate 3**：`expr` / `goja` 强类型预编译校验与缺失双语字典自动补齐。
  - **Gate 4**：数据库 `Rollback` 隔离事务内执行合成工单全链路沙箱推演。
  - **Gate 5**：可视化变更 Diff 审查与秒级版本热切换 / 一键回滚（Gate 2～4 失败时自动反馈诊断信息并自愈重试最多 3 轮）。

---

## 4. 六大研发智能体分工边界

- **`Agent-Arch`**（`schemas/`, `docs/`, `AGENTS.md`）：架构宪章、JSON Schema 与 OpenAPI 契约守护者。
- **`Agent-DB`**（`db/`, `server/internal/kernel/dialect/`）：跨库 ANSI SQL 迁移脚本、方言抽象与索引优化。
- **`Agent-Go`**（`server/`）：微内核引擎与契约 API 开发，核心包单测覆盖率 ≥ 80%。
- **`Agent-UI`**（`web/`）：`formless-ui` 设计系统、双端自适应工作台与 PWA 体验。
- **`Agent-Bundle`**（`bundles/`）：纯声明式配置构建三大样板业务应用包。
- **`Agent-QA`**（`scripts/`, `releases/`）：全自动自检脚本、许可证合规审计与跨平台打包发布，拥有交付一票否决权。

---

## 5. 七阶段研发里程碑路线图（M0～M6）

| 里程碑 | 目标版本 | 核心交付范围 |
| :--- | :--- | :--- |
| **M0** | `v0.1.0-alpha` | 工程 Monorepo 脚手架、JSON Schema/OpenAPI 契约基线、跨库迁移框架、Go 单二进制内嵌 React 19 PWA 空壳、中英双语实时切换、四大零门槛脚本 |
| **M1** | `v0.2.0-alpha` | 多租户登录认证（含 OIDC）、组织/支持组/站点时区、含中国调休补班的工作日历、五层权限引擎与 `ScopeWeaver` |
| **M2** | `v0.3.0-beta` | CMDB 类继承与关系类引擎、混合存储与防环闭包表、AntV G6 v5 动态拓扑画布（样板应用 1：`cmdb.core`） |
| **M3** | `v0.4.0-beta` | Bundle 动态加载器、事件状态机、BMC 式左 65% 快照 + 右 35% 协同无表单工作台、移动卡片流、事件驱动免轮询 SLA 计时器 |
| **M4** | `v0.5.0-beta` | 类 DWPC 服务目录商城与动态问卷、React Flow 7 节点流程设计器、中国式会签/退回/拆单/Webhook（样板应用 2：`itsm.incident`） |
| **M5** | `v0.8.0-rc` | 拓扑联动变更风险管控（样板应用 3：`itsm.change`）、纯 Go AI Gateway + MCP 工具集、两阶段拓扑 RCA、五道闸门 Vibecoding 工作台 |
| **M6** | `v1.0.0-GA` | 无状态多副本高可用压测、开源协议合规终审、Linux（`amd64` / 鲲鹏 `arm64` / 龙芯 `loong64`）一键离线发布包 |

---

## 6. Monorepo 标准目录结构

```text
.
├── AGENTS.md                         # 多智能体研发宪章与红线
├── VERSION                           # 当前语义化版本号（v0.1.0-alpha）
├── docs/                             # 全局架构蓝图与阶段验收指南
├── schemas/
│   ├── v1/                           # Bundle / Workflow DAG / CMDB Class JSON Schema
│   └── openapi/                      # 自动导出的 OpenAPI 3.1 契约文件
├── db/
│   ├── docker-compose.db.yml         # PG 16 (55432) + MySQL 8.0 (53306) 本地开发栈
│   └── migrations/                   # 跨库 ANSI SQL 版本化升降级迁移文件
├── bundles/                          # 声明式业务应用包（cmdb.core / itsm.incident / itsm.change）
├── server/                           # Go 1.24+ 微内核与内嵌单二进制入口
├── web/                              # pnpm Workspace (formless-ui / api-client / portal-pwa)
├── scripts/                          # 面向产品经理与 CI 的 .cmd + .ps1 成对脚本
└── releases/                         # 跨平台发布产物输出目录（不纳入 Git）
```
