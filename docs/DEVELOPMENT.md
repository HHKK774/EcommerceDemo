# EcommerceDemo 开发者指南

English version: [DEVELOPMENT.en.md](./DEVELOPMENT.en.md)

> 更新日期：2026-08-12
> 当前基线：Checkpoint 5（寄售、寄存与核销）和 Checkpoint 6（通知与发布质量）已完成并集成。

## 1. 项目概览

EcommerceDemo 是一个可在本地浏览器运行的移动端优先电商 Demo，当前覆盖：

- 商品、SKU、库存、购物车和订单；
- 模拟支付、取消、超时和库存预占；
- 模拟手机号/微信身份、充值、余额、积分、等级和优惠券；
- 代拼报价、下单、接单、制作进度、沟通、交付和售后；
- 寄售审核/上架/结算/提现、寄存凭证/续期/逾期/取出，以及多场景门店核销和 CSV 审计；
- 事务 outbox、会员消息中心、已读状态、营销偏好和到期提醒；
- SQLite 迁移、幂等种子、审计流水、事务和外部服务模拟器。

需求唯一基线是本地文件 `docs/feature_specs.tsv`。出于项目约定，该文件有意加入
`.gitignore`，不会出现在新 clone 中。新 clone 足以运行和测试当前基线；开始需求
开发前，必须通过团队内部流程取得该文件，不得根据其他文档反向补写需求。

## 2. 技术栈

| 层 | 技术 |
|---|---|
| Runtime | Node.js 24+ |
| Language | TypeScript strict mode |
| API | Fastify + Zod |
| Database | SQLite + Kysely + better-sqlite3 |
| Web | React + Vite |
| Tests | Vitest + Fastify inject + SQLite integration tests |
| Logging | Fastify/Pino |

核心约束：领域和应用代码只能依赖 Repository、Unit of Work 及 Gateway
ports；Kysely 和 SQLite 实现位于数据库适配层，以保留未来更换数据库的能力。

## 3. 环境准备

已验证环境：

- Node.js 26
- npm 11
- SQLite 3.51

检查工具链，并按 lockfile 安装依赖：

```bash
node --version
npm --version
sqlite3 --version
npm ci
```

仅在新增、删除或升级依赖并需要更新 `package-lock.json` 时使用 `npm install`。

## 4. 快速启动

### 开发模式

```bash
npm run dev
```

该命令同时启动 API（`127.0.0.1:3000`）和 Vite（`127.0.0.1:5173`），并自动
迁移和幂等写入默认数据库 `data/ecommerce.sqlite`。浏览器打开：
<http://127.0.0.1:5173>。使用 `Ctrl-C` 停止两个进程。

首次启动快速验证：

```bash
curl -fsS http://127.0.0.1:3000/api/health
curl -fsS http://127.0.0.1:3000/api/products
curl -fsS -X POST -H 'content-type: application/json' \
  -d '{"phone":"13800000000","code":"123456"}' \
  http://127.0.0.1:3000/api/auth/phone
```

预期健康检查返回 `{"ok":true}`、商品列表非空、模拟手机号登录返回会员概览。

### 生产构建模式

```bash
npm run build
npm start
```

生产启动同样会自动迁移并幂等写入种子。浏览器打开：
<http://127.0.0.1:3000>。

健康检查：

```bash
curl -fsS http://127.0.0.1:3000/api/health
```

## 5. 常用命令

```bash
# 类型检查
npm run typecheck

# 完整测试
npm test

# 类型检查及 Web 生产构建
npm run build

# V1 关键路径、安全响应头与有界本地性能诊断
npm run quality:release

# 迁移指定数据库
npm run db:migrate -- --database data/ecommerce.sqlite

# 迁移并写入幂等种子
npm run db:seed -- --database data/ecommerce.sqlite
```

SQLite 数据文件位于 `data/`，已被 Git 忽略。

### 运行配置

| 环境变量 | 默认值 | 说明 |
|---|---|---|
| `DATABASE_PATH` | `data/ecommerce.sqlite` | API 启动时使用的 SQLite 文件 |
| `HOST` | `127.0.0.1` | API 监听地址 |
| `PORT` | `3000` | API 监听端口 |

例如，使用独立临时数据库和端口启动生产构建：

```bash
DATABASE_PATH=/tmp/ecommerce-dev.sqlite PORT=3100 npm start
```

开发模式下 Vite 当前固定监听 `127.0.0.1:5173`，并将 `/api` 代理到
`http://127.0.0.1:3000`；因此修改 API `PORT` 时也必须同步修改
`apps/web/vite.config.ts` 的代理目标。

## 6. 仓库结构

```text
apps/
  api/                 Fastify 路由、服务启动、超时任务
  web/                 React 移动端界面
packages/
  domain/              金额、定价和状态转换规则
  application/         用例、ports、Repository 和 UoW 接口
  database/            Kysely/SQLite、迁移、种子和适配器
docs/
  Architect.md         架构决策及每阶段完成记录
  implementation-plan.md 阶段计划与退出条件
  external-services.md 外部服务 ports、行为契约和模拟器状态
  feature_specs.tsv    本地需求基线，Git ignored
CONTEXT.md             领域统一术语
AGENTS.md              当前状态、命令和执行规则
```

`packages/contracts` 和 `packages/testing` 是可能的后续扩展点，当前尚未创建，
也不是现有 workspace。

## 7. 架构边界

请求处理路径：

```text
React UI
  → Fastify route + Zod validation
  → Application use case
  → Repository / UnitOfWork / Gateway ports
  → SQLite/Kysely repositories or deterministic simulators
```

主要业务上下文：

1. Identity & Membership
2. Catalog
3. Inventory
4. Cart & Ordering
5. Billing & Benefits
6. Custom Work
7. Consignment & Storage（Checkpoint 5）
8. Fulfillment & Verification（Checkpoint 5）
9. Notification（Checkpoint 6 已实现：通用事件 port、SQLite inbox/偏好、租约 worker 与微信消息模拟器；不依赖 Checkpoint 5 表）

跨上下文写操作应由应用用例编排，并在同一个 Unit of Work 中完成需要原子性的
数据库变更。

## 8. 数据库开发规则

### Database first

新增功能的顺序：

1. 明确实体、状态、约束和事务边界；
2. 添加编号递增的迁移；
3. 更新 `schema.ts` 类型；
4. 添加幂等种子；
5. 扩展应用 ports；
6. 实现 SQLite adapter；
7. 编写迁移、Repository 和完整流程测试；
8. 最后接入 API 与 UI。

### 核心约定

- 金额统一使用整数分，禁止浮点金额；
- 订单保存商品、价格、地址、优惠和服务费用快照；
- 余额、积分和库存使用缓存余额加不可变流水；
- 状态变化通过领域转换规则执行并写入历史；
- 外部回调和可重试操作必须具有唯一业务键；
- 财务、订单、核销和状态历史不做物理删除；
- SQLite foreign keys 必须开启，重要写入必须在事务中完成。

### 迁移验收

使用全新临时数据库执行：

```bash
DB="$(mktemp -d)/audit.sqlite"
npm run db:migrate -- --database "$DB"
npm run db:seed -- --database "$DB"
npm run db:seed -- --database "$DB"
sqlite3 "$DB" 'PRAGMA foreign_key_check; PRAGMA integrity_check;'
```

预期结果：重复种子成功、`foreign_key_check` 无记录、完整性结果为 `ok`。

## 9. 外部服务与测试夹具

本地开发不连接真实第三方平台。当前模拟器包括：

- 手机号登录验证码：`123456`；
- 微信登录 code：`demo-*`；
- 支付与退款：稳定的幂等 provider ID；
- 图片存储：`local-object://` 引用；
- 物流：固定 carrier/tracking 事件；
- 提现/分账：稳定请求 ID 与 T+1 时间的确定性本地模拟；

Checkpoint 5 的到期扫描把寄售 7 天前、寄存 3 天前和逾期事件写入
`outbox_events`，由 Checkpoint 6 worker 派发到会员收件箱和模拟微信渠道。

核销日志导出使用 UTF-8 CSV（`GET /api/verification-logs.csv`），可直接由
Excel 打开；当前平面表无需新增 XLSX 依赖。
- 消息：数据库 outbox/inbox/投递记录加确定性微信消息模拟器。

“寄售寄存”页面提供“会员端”和“门店端”演示身份切换：会员生成的取出/退回码
显示在对应记录卡内；门店端通过手工输入收到的码完成核销。该切换用于本地演示角色
边界，真实身份认证仍应由部署环境的会话与权限系统提供。

寄存取出只有“生成取出码”一个会员操作：它只创建 15 分钟有效的核销凭证，不修改
寄存聚合状态。门店端通过统一输入框匹配取出码，弹窗展示对应存单；取消只关闭弹窗，
确认则写入 `storage_pickup_confirmations(status=pending_member)`，寄存仍保持 `stored`
或 `overdue`。会员端随后确认已取出，才结算逾期费并持久化为 `picked_up`。迁移
`008_storage_pickup_dual_confirmation` 创建双确认账本；待取出与已取出记录分区展示。

`docs/external-services.md` 是外部服务 adapter 的行为契约入口；TypeScript port
是方法签名的权威来源。新增真实 adapter 前必须同时阅读行为契约、port、调用用例和
契约/集成测试，并保持其中定义的幂等、事务和失败语义。

## 10. 阶段开发流程

每个 Checkpoint 使用独立 Codex task：

```text
读取 AGENTS/需求/架构
→ 编码前讨论并记录设计
→ 输出访问计划并前置审批
→ 数据库迁移与种子
→ Domain/Application/Adapter
→ API/UI
→ 重点测试
→ 完整门禁
→ 更新文档
→ 提交
→ 父任务独立复核
→ 通过后启动下一阶段
```

完整门禁至少包括：

```bash
npm run typecheck
npm test
npm run build
```

并额外验证全新数据库迁移、重复种子、外键和完整性。任何一项失败时停止启动
下一阶段。

## 11. 访问计划

实现前必须列出：

| 类别 | 需要确认的内容 |
|---|---|
| Dependencies | 是否新增依赖、是否访问 npm registry |
| Network | 是否访问外部网络或仅访问 localhost |
| Ports | API/Vite 使用的端口及进程清理方式 |
| Filesystem | 代码、临时数据库和构建产物的写入位置 |
| Git | 分支、提交、历史或 refs 操作 |

已知受限操作应直接进行精确审批，并将同类步骤合并；不要先用注定受限的沙箱命令
试错。历史重写、删除 refs 和 Git GC 属于一次性精确审批操作。

## 12. Git 约定

- 阶段分支使用 `codex/` 前缀；
- 一个 Checkpoint 使用一个主阶段提交，必要修复可追加小提交；
- 提交前执行类型检查、测试、构建和 `git diff --check`；
- 不提交 `node_modules`、构建产物、SQLite 数据库或需求 TSV；
- 历史重写后必须更新文档中的旧 commit 引用；
- Local task 并行写入同一目录前必须先协调。

## 13. 常见问题

### localhost 冒烟测试连接失败

先确认服务确实监听：

```bash
lsof -nP -iTCP:3000 -sTCP:LISTEN
lsof -nP -iTCP:5173 -sTCP:LISTEN
curl -fsS http://127.0.0.1:3000/api/health
```

沙箱与主机进程可能处于不同网络上下文；此时在同一个主机执行上下文中启动服务并
运行 `curl`，验证后关闭进程。

### 迁移在已有数据库失败

先使用全新临时数据库复现，再检查迁移顺序和 migration ledger。不要通过手工修改
生产式数据库掩盖迁移问题。

## 14. 继续开发前必读

1. `AGENTS.md`
2. `docs/feature_specs.tsv`
3. `docs/implementation-plan.md`
4. `docs/Architect.md`
5. `CONTEXT.md`
6. `docs/external-services.md`

## 15. Checkpoint 6 fresh checkout 与运维验收

全新 checkout 不包含 ignored 的 `feature_specs.tsv`，但可完整构建和验收已提交代码：

```bash
npm ci
DB="$(mktemp -d)/ecommerce-cp6.sqlite"
npm run db:migrate -- --database "$DB"
npm run db:migrate -- --database "$DB"
npm run db:seed -- --database "$DB"
npm run db:seed -- --database "$DB"
sqlite3 "$DB" 'PRAGMA foreign_key_check; PRAGMA integrity_check;'
npm run typecheck
npm test
npm run build
npm run quality:release
DATABASE_PATH="$DB" PORT=3196 npm start
```

另一个终端检查 `curl -fsS http://127.0.0.1:3196/api/health`、
`/api/products`、`/api/notifications` 和 `/`，然后停止服务。消息 worker 默认每
30 秒扫描提醒并处理最多 100 条；业务 mutation 也在响应完成前处理一个有界批次。

运维检查：

```sql
select count(*) from outbox_events where published_at is null and dead_lettered_at is null;
select id,event_type,attempts,last_error,dead_lettered_at
from outbox_events where dead_lettered_at is not null order by occurred_at;
select channel,status,count(*) from notification_deliveries group by channel,status;
```

本地恢复方法是先备份 SQLite 文件，再修复外部原因，并为需要重放的死信清空
`dead_lettered_at`、重置 `attempts`/`available_at`；不要删除事件或改业务键。
当前基线没有管理后台、指标采集、真实微信凭据、签名校验、分布式 worker 协调、
数据库在线备份或自动死信重放。`quality:release` 的 250 请求/25 并行探针只衡量
单进程 Fastify inject，不代表网络环境中的 1000/2000 并发、SLA 或外部合规。
