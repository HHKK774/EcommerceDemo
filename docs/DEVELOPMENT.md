# EcommerceDemo 开发者指南

> 更新日期：2026-08-11
> 当前基线：Checkpoint 4（代拼服务）已完成，下一阶段为 Checkpoint 5（寄售、寄存与核销）。

## 1. 项目概览

EcommerceDemo 是一个可在本地浏览器运行的移动端优先电商 Demo，当前覆盖：

- 商品、SKU、库存、购物车和订单；
- 模拟支付、取消、超时和库存预占；
- 模拟手机号/微信身份、充值、余额、积分、等级和优惠券；
- 代拼报价、下单、接单、制作进度、沟通、交付和售后；
- SQLite 迁移、幂等种子、审计流水、事务和外部服务模拟器。

需求唯一基线是本地文件 `docs/feature_specs.tsv`。该文件已加入
`.gitignore`，不会出现在新 clone 或 Git worktree 中，创建新开发环境时需
单独提供。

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

检查并安装依赖：

```bash
node --version
npm --version
sqlite3 --version
npm install
```

## 4. 快速启动

### 开发模式

```bash
npm run db:seed -- --database data/ecommerce.sqlite
npm run dev
```

浏览器打开：<http://127.0.0.1:5173>

### 生产构建模式

```bash
npm run build
npm start
```

浏览器打开：<http://127.0.0.1:3000>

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

# 迁移指定数据库
npm run db:migrate -- --database data/ecommerce.sqlite

# 迁移并写入幂等种子
npm run db:seed -- --database data/ecommerce.sqlite
```

SQLite 数据文件位于 `data/`，已被 Git 忽略。

## 6. 仓库结构

```text
apps/
  api/                 Fastify 路由、服务启动、超时任务
  web/                 React 移动端界面
packages/
  domain/              金额、定价和状态转换规则
  application/         用例、ports、Repository 和 UoW 接口
  database/            Kysely/SQLite、迁移、种子和适配器
  contracts/           共享契约（按需扩展）
  testing/             测试夹具（按需扩展）
docs/
  Architect.md         架构决策及每阶段完成记录
  implementation-plan.md 阶段计划与退出条件
  external-services.md 外部服务 ports 和模拟器
  feature_specs.tsv    本地需求基线，Git ignored
CONTEXT.md             领域统一术语
AGENTS.md              当前状态、命令和执行规则
```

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
9. Notification（Checkpoint 6 扩展）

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
- 消息：内存投递记录加数据库 outbox。

新增真实 adapter 时必须保持应用 port 契约和幂等语义，并更新
`docs/external-services.md`。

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
| Git | 分支、worktree、提交、历史或 refs 操作 |

已知受限操作应直接进行精确审批，并将同类步骤合并；不要先用注定受限的沙箱命令
试错。历史重写、删除 refs 和 Git GC 属于一次性精确审批操作。

## 12. Local 与 Worktree

### Local task

- 直接操作 `/Users/cc/workplace/EcommerceDemo`；
- 可复用 `node_modules`、本地 SQLite 和 ignored 需求文件；
- 阶段提交直接落在当前分支；
- 同一时间只运行一个写入型任务。

### Worktree task

- 使用独立目录和独立分支，适合并行开发；
- ignored 文件、`node_modules` 和本地数据库不会自动复制；
- 完成后需要把阶段分支集成回主分支；
- 应从已存在且干净的分支显式启动。

当前仓库采用串行 Local task。原因是 `feature_specs.tsv` 为 ignored 本地文件，且该
项目曾在首次提交前注册并经历历史重写，Codex worktree 项目元数据需要刷新。

恢复 Worktree 前建议：

1. 保持 `main` 干净并完成提交；
2. 在 Codex 中刷新或重新添加项目；
3. 显式使用 `main` 作为起点；
4. 用 bootstrap 复制 `feature_specs.tsv`、安装依赖并创建独立数据库；
5. Codex task 存续期间不清理 `refs/codex/*`。

## 13. Git 约定

- 阶段分支使用 `codex/` 前缀；
- 一个 Checkpoint 使用一个主阶段提交，必要修复可追加小提交；
- 提交前执行类型检查、测试、构建和 `git diff --check`；
- 不提交 `node_modules`、构建产物、SQLite 数据库或需求 TSV；
- 历史重写后必须更新文档中的旧 commit 引用；
- Local task 并行写入同一目录前必须先协调。

## 14. 常见问题

### Worktree 初始化停留在 client task

检查：

```bash
git rev-parse HEAD
git branch --show-current
git remote -v
git worktree list --porcelain
git status --short --branch
```

常见原因包括：尚无首个提交、默认分支元数据缺失、未提交快照、Git 历史重写后
Codex 项目元数据陈旧。优先提交当前修改并显式从 `main` 创建；当前阶段可退回串行
Local task。

### 新 worktree 缺少需求或依赖

这是 ignored 文件不随 Git worktree 复制导致的预期行为。执行 bootstrap，复制本地
需求 TSV，并运行 `npm install`。

### localhost 冒烟测试连接失败

先确认服务确实监听：

```bash
lsof -nP -iTCP -sTCP:LISTEN | grep node
```

沙箱与主机进程可能处于不同网络上下文；此时在同一个主机执行上下文中启动服务并
运行 `curl`，验证后关闭进程。

### 迁移在已有数据库失败

先使用全新临时数据库复现，再检查迁移顺序和 migration ledger。不要通过手工修改
生产式数据库掩盖迁移问题。

## 15. 继续开发前必读

1. `AGENTS.md`
2. `docs/feature_specs.tsv`
3. `docs/implementation-plan.md`
4. `docs/Architect.md`
5. `CONTEXT.md`
6. `docs/external-services.md`
