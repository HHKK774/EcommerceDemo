# EcommerceDemo Developer Guide

中文版：[DEVELOPMENT.md](./DEVELOPMENT.md)

> Updated: August 11, 2026
> Current baseline: Checkpoint 4 (custom work) is complete. Checkpoint 5
> (consignment, storage, and verification) is next.

## 1. Project Overview

EcommerceDemo is a mobile-first e-commerce demo that runs locally in a browser.
It currently supports:

- products, SKUs, inventory, carts, and orders;
- simulated payments, cancellation, timeouts, and inventory reservations;
- simulated phone/WeChat identities, recharge, balances, points, levels, and coupons;
- custom-work quotes, ordering, acceptance, progress tracking, communication,
  delivery, and after-sales handling;
- SQLite migrations, idempotent seed data, audit ledgers, transactions, and
  external-service simulators.

The local `docs/feature_specs.tsv` file is the single requirements baseline. It
is ignored by Git, so it is not included in a fresh clone and must be supplied
separately when setting up a new development environment.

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

Check the toolchain and install dependencies:

```bash
node --version
npm --version
sqlite3 --version
npm install
```

## 4. Quick Start

### Development mode

```bash
npm run db:seed -- --database data/ecommerce.sqlite
npm run dev
```

Open <http://127.0.0.1:5173>.

### Production build

```bash
npm run build
npm start
```

Open <http://127.0.0.1:3000>.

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

## 6. Repository Layout

```text
apps/
  api/                   Fastify routes, server startup, timeout jobs
  web/                   Mobile-first React UI
packages/
  domain/                Money, pricing, and state-transition rules
  application/           Use cases, ports, repositories, and UoW interfaces
  database/              Kysely/SQLite, migrations, seeds, and adapters
  contracts/             Shared contracts, extended as needed
  testing/               Test fixtures, extended as needed
docs/
  Architect.md           Architecture decisions and checkpoint records
  implementation-plan.md Checkpoints and exit criteria
  external-services.md   External-service ports and simulators
  feature_specs.tsv      Local requirements baseline, ignored by Git
CONTEXT.md               Ubiquitous domain language
AGENTS.md                Current state, commands, and execution rules
```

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

Any real adapter must preserve the application port contract and idempotency
semantics. Record additions in `docs/external-services.md`.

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
lsof -nP -iTCP -sTCP:LISTEN | grep node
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
