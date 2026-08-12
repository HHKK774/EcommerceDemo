# EcommerceDemo Developer Guide

中文版：[DEVELOPMENT.md](./DEVELOPMENT.md)

> Updated: August 12, 2026
> Current baseline: Checkpoint 5 (consignment, storage, and verification) is
> complete. Checkpoint 6 (notifications and release quality) is next.

## 1. Project Overview

EcommerceDemo is a mobile-first e-commerce demo that runs locally in a browser.
It currently supports:

- products, SKUs, inventory, carts, and orders;
- simulated payments, cancellation, timeouts, and inventory reservations;
- simulated phone/WeChat identities, recharge, balances, points, levels, and coupons;
- custom-work quotes, ordering, acceptance, progress tracking, communication,
  delivery, and after-sales handling;
- consignment review/listing/settlement/withdrawal, storage credentials/renewal/
  overdue/pickup, and multi-scenario store verification with CSV audit export;
- SQLite migrations, idempotent seed data, audit ledgers, transactions, and
  external-service simulators.

The local `docs/feature_specs.tsv` file is the single requirements baseline. By
project convention it is intentionally ignored by Git and is not included in a
fresh clone. A clone is sufficient to run and test the current baseline; obtain
the file through the team's internal process before requirements work and do not
reconstruct requirements from secondary documentation.

## 2. Technology Stack

| Layer | Technology |
|---|---|
| Runtime | Node.js 24+ |
| Language | TypeScript in strict mode |
| API | Fastify + Zod |
| Database | SQLite + Kysely + better-sqlite3 |
| Web | React + Vite |
| Tests | Vitest + Fastify inject + SQLite integration tests |
| Logging | Fastify/Pino |

Domain and application code may depend only on repository, unit-of-work, and
gateway ports. Kysely and SQLite implementations stay in the database adapter
layer so the persistence engine can be replaced later.

## 3. Prerequisites

Verified environment:

- Node.js 26
- npm 11
- SQLite 3.51

Check the toolchain and install the locked dependencies:

```bash
node --version
npm --version
sqlite3 --version
npm ci
```

Use `npm install` only when adding, removing, or upgrading dependencies and
updating `package-lock.json`.

## 4. Quick Start

### Development mode

```bash
npm run dev
```

This starts both the API (`127.0.0.1:3000`) and Vite
(`127.0.0.1:5173`), then automatically migrates and idempotently seeds the
default `data/ecommerce.sqlite` database. Open <http://127.0.0.1:5173>. Press
`Ctrl-C` to stop both processes.

First-start smoke check:

```bash
curl -fsS http://127.0.0.1:3000/api/health
curl -fsS http://127.0.0.1:3000/api/products
curl -fsS -X POST -H 'content-type: application/json' \
  -d '{"phone":"13800000000","code":"123456"}' \
  http://127.0.0.1:3000/api/auth/phone
```

Expect `{"ok":true}`, a non-empty product list, and a member overview from the
fixture phone sign-in.

### Production build

```bash
npm run build
npm start
```

Production startup also migrates and idempotently seeds the database. Open
<http://127.0.0.1:3000>.

Health check:

```bash
curl -fsS http://127.0.0.1:3000/api/health
```

## 5. Common Commands

```bash
# Type checking
npm run typecheck

# Full test suite
npm test

# Type checking and production web build
npm run build

# Migrate a database
npm run db:migrate -- --database data/ecommerce.sqlite

# Migrate and apply idempotent seed data
npm run db:seed -- --database data/ecommerce.sqlite
```

SQLite database files live under `data/` and are ignored by Git.

### Runtime configuration

| Environment variable | Default | Purpose |
|---|---|---|
| `DATABASE_PATH` | `data/ecommerce.sqlite` | SQLite file opened by the API |
| `HOST` | `127.0.0.1` | API listen address |
| `PORT` | `3000` | API listen port |

For example, start the production build with an isolated temporary database and
port:

```bash
DATABASE_PATH=/tmp/ecommerce-dev.sqlite PORT=3100 npm start
```

In development, Vite currently listens on `127.0.0.1:5173` and proxies `/api`
to `http://127.0.0.1:3000`. If the API `PORT` changes, also update the proxy
target in `apps/web/vite.config.ts`.

## 6. Repository Layout

```text
apps/
  api/                   Fastify routes, server startup, timeout jobs
  web/                   Mobile-first React UI
packages/
  domain/                Money, pricing, and state-transition rules
  application/           Use cases, ports, repositories, and UoW interfaces
  database/              Kysely/SQLite, migrations, seeds, and adapters
docs/
  Architect.md           Architecture decisions and checkpoint records
  implementation-plan.md Checkpoints and exit criteria
  external-services.md   External-service ports, behavioral contracts, and simulator status
  feature_specs.tsv      Local requirements baseline, ignored by Git
CONTEXT.md               Ubiquitous domain language
AGENTS.md                Current state, commands, and execution rules
```

`packages/contracts` and `packages/testing` are possible future extension
points. They do not currently exist and are not active workspaces.

## 7. Architecture Boundaries

Request flow:

```text
React UI
  -> Fastify route + Zod validation
  -> Application use case
  -> Repository / UnitOfWork / Gateway ports
  -> SQLite/Kysely repositories or deterministic simulators
```

Primary business contexts:

1. Identity & Membership
2. Catalog
3. Inventory
4. Cart & Ordering
5. Billing & Benefits
6. Custom Work
7. Consignment & Storage (Checkpoint 5)
8. Fulfillment & Verification (Checkpoint 5)
9. Notification (expanded in Checkpoint 6)

Application use cases coordinate cross-context writes. Database changes that
must be atomic belong in the same unit of work.

## 8. Database Development

### Database first

Implement new features in this order:

1. define entities, states, constraints, and transaction boundaries;
2. add a monotonically numbered migration;
3. update the `schema.ts` types;
4. add idempotent seed data;
5. extend application ports;
6. implement the SQLite adapter;
7. add migration, repository, and end-to-end flow tests;
8. connect the API and UI last.

### Core conventions

- Store money as integer minor units; never use floating-point amounts.
- Orders retain product, price, address, discount, and service-fee snapshots.
- Balance, points, and inventory use cached balances plus immutable ledgers.
- Domain transition rules control state changes and append history records.
- External callbacks and retryable operations require unique business keys.
- Financial, order, verification, and state-history records are not physically
  deleted.
- Enable SQLite foreign keys and wrap important writes in transactions.

### Migration acceptance check

Run against a fresh temporary database:

```bash
DB="$(mktemp -d)/audit.sqlite"
npm run db:migrate -- --database "$DB"
npm run db:seed -- --database "$DB"
npm run db:seed -- --database "$DB"
sqlite3 "$DB" 'PRAGMA foreign_key_check; PRAGMA integrity_check;'
```

The second seed must succeed, `foreign_key_check` must return no rows, and the
integrity check must return `ok`.

## 9. External Services and Test Fixtures

Local development uses deterministic simulators instead of real third-party
platforms:

- phone verification code: `123456`;
- WeChat login code: `demo-*`;
- payment and refund: stable, idempotent provider IDs;
- image storage: `local-object://` references;
- logistics: fixed carrier and tracking events;
- messaging: in-memory delivery records plus a database outbox.
- payout/split settlement: deterministic local request IDs and T+1 availability.

The Checkpoint 5 expiry sweep only writes consignment seven-day, storage
three-day, and overdue intents to `outbox_events`. Dispatch, retries, and the
member inbox belong to Checkpoint 6.

Verification audit export uses UTF-8 CSV (`GET /api/verification-logs.csv`),
which Excel can open directly; the flat table does not justify a new XLSX
dependency.

`docs/external-services.md` is the behavioral-contract entry point for external
service adapters; TypeScript ports are authoritative for method signatures.
Before adding a real adapter, read the behavioral contract, port, calling use
case, and contract/integration tests, and preserve their idempotency, transaction,
and failure semantics.

## 10. Checkpoint Workflow

Each checkpoint uses an independent task:

```text
Read AGENTS, requirements, and architecture
-> discuss and record the design before implementation
-> prepare an access plan and request predictable approvals
-> add migrations and seed data
-> implement Domain / Application / Adapter layers
-> connect API and UI
-> run focused tests
-> run all quality gates
-> update documentation
-> commit
-> perform an independent parent-task review
-> start the next checkpoint only after review passes
```

The minimum quality gates are:

```bash
npm run typecheck
npm test
npm run build
```

Also verify fresh-database migrations, repeated seeding, foreign keys, and
database integrity. Pause checkpoint progression when any gate fails.

## 11. Access Plan

Before implementation, document:

| Category | Confirm |
|---|---|
| Dependencies | New packages and npm registry access |
| Network | External network access or localhost only |
| Ports | API/Vite ports and process cleanup |
| Filesystem | Code, temporary database, and build-output locations |
| Git | Branches, commits, history, or ref changes |

Request precise approval for known restricted operations and batch related work
into as few requests as practical. History rewrites, ref deletion, and Git
garbage collection require narrowly scoped approval.

## 12. Git Conventions

- Use the `codex/` prefix for phase branches.
- Prefer one main commit per checkpoint, followed by small fix commits when needed.
- Run type checking, tests, the build, and `git diff --check` before committing.
- Exclude `node_modules`, build artifacts, SQLite databases, and the requirements
  TSV from commits.
- Update stale commit references in documentation after rewriting history.
- Coordinate before multiple local tasks write to the same directory.

## 13. Troubleshooting

### Localhost smoke tests cannot connect

Confirm that the service is listening:

```bash
lsof -nP -iTCP:3000 -sTCP:LISTEN
lsof -nP -iTCP:5173 -sTCP:LISTEN
curl -fsS http://127.0.0.1:3000/api/health
```

The sandbox and host process may use different network contexts. Start the
service and run `curl` in the same host execution context, then stop the process
after verification.

### A migration fails on an existing database

Reproduce the issue on a fresh temporary database first, then inspect migration
ordering and the migration ledger. Preserve the failing database for diagnosis
instead of masking the issue with manual edits.

## 14. Required Reading

1. `AGENTS.md`
2. `docs/feature_specs.tsv`
3. `docs/implementation-plan.md`
4. `docs/Architect.md`
5. `CONTEXT.md`
6. `docs/external-services.md`
