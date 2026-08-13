# EcommerceDemo

A mobile-first e-commerce demo that runs locally in a browser. It covers retail
commerce, membership benefits, custom beadwork, consignment and storage, store
verification, and member notifications, with an emphasis on replaceable data
interfaces, transactional consistency, and idempotent operations.
Any feature that need external service uses adapters with simulated external service behavior. To dial up the feature, implement a real adapter follow the current app side interface.

## Features

- **Retail commerce:** products and SKUs, live inventory, cart, orders, stock
  reservation, payment, cancellation, and timeout handling;
- **Membership:** simulated phone and WeChat identities, recharge, balance,
  points, levels, and coupons;
- **Custom work:** configurable quotes, requirement snapshots, store acceptance,
  production progress, messaging, delivery, and after-sales handling;
- **Consignment and storage:** review, listing, commission settlement,
  withdrawal, credentials, renewal, overdue handling, and pickup;
- **Store verification:** expiring one-time tokens, dual pickup confirmation,
  permission checks, and CSV audit export;
- **Notifications:** transactional outbox, retry and dead-letter handling,
  member inbox, read state, preferences, and expiry reminders;
- **Local integrations:** deterministic simulators for payment, WeChat,
  logistics, object storage, payout, and other external services.

## Technology Stack

| Layer | Technology |
| --- | --- |
| Runtime / Language | Node.js 24+, TypeScript in strict mode |
| API | Fastify, Zod |
| Persistence | SQLite, Kysely, better-sqlite3 |
| Web | React, Vite |
| Testing | Vitest, Fastify inject, SQLite integration tests |

## Quick Start

Prerequisites: Node.js 24+, npm, and SQLite. The project has been verified with
Node.js 26, npm 11, and SQLite 3.51.

```bash
git clone <REMOTE_URL>
cd EcommerceDemo
npm ci
npm run dev
```

Open <http://127.0.0.1:5173>. The development command starts both services:

- API: <http://127.0.0.1:3000>
- Vite web app: <http://127.0.0.1:5173>

Startup automatically migrates and idempotently seeds the default database at
`data/ecommerce.sqlite`. Vite hot-updates frontend code. Restart the development
command after changing the API or server-side code under `packages/`.

Health check:

```bash
curl -fsS http://127.0.0.1:3000/api/health
```

## Common Commands

```bash
npm run dev                                      # Start the API and Vite
npm run typecheck                                # Type-check the workspace
npm test                                         # Run the full test suite
npm run build                                    # Type-check and build the web app
npm run quality:release                          # Run the local V1 quality gate
npm run db:migrate -- --database data/ecommerce.sqlite
npm run db:seed -- --database data/ecommerce.sqlite
npm start                                        # Start the production build
```

`db:migrate` only updates the database schema. `db:seed` runs migrations first,
then writes idempotent baseline demo data.

## Architecture

```mermaid
flowchart LR
    UI["React / Vite"] --> API["Fastify routes + Zod"]
    API --> APP["Application use cases"]
    APP --> PORTS["Repository / UoW / Gateway ports"]
    PORTS --> DB["Kysely / SQLite adapters"]
    PORTS --> SIM["Deterministic service simulators"]
```

The domain and application layers depend only on ports. SQLite and Kysely stay
inside the database adapter, preserving the option to replace the persistence
implementation. Application use cases coordinate inventory, orders, assets,
verification, and outbox writes that must share one Unit of Work. Monetary
values use integer minor units, and important state transitions retain snapshots
or immutable ledgers.

```text
apps/
  api/           Fastify API, server startup, and timeout jobs
  web/           Mobile-first React interface
packages/
  domain/        Money, pricing, and state-transition rules
  application/   Use cases, ports, repositories, and Unit of Work interfaces
  database/      Kysely/SQLite migrations, seed data, and adapters
docs/            Architecture, development, supporting specs, and phase records
```

## Documentation

| Document | Contents |
| --- | --- |
| [Developer Guide](./docs/DEVELOPMENT.en.md) | Environment, setup, workflow, database rules, and troubleshooting |
| [开发者指南](./docs/DEVELOPMENT.md) | Chinese developer guide |
| [Architecture](./docs/Architect.md) | Technical decisions, data model, transaction boundaries, and verification records |
| [Domain Glossary](./CONTEXT.md) | Ubiquitous language and core concepts |
| [External Service Contracts](./docs/external-services.md) | Gateway ports, simulators, and replacement rules |
| [Implementation Plan](./docs/implementation-plan.md) | Checkpoint scope, exit criteria, and completion records |
| [AGENTS.md](./AGENTS.md) | Current project state, commands, and repository execution rules |

The sole requirements baseline is the local `docs/feature_specs.tsv` file. By
project convention, this file is ignored by Git. A fresh clone is sufficient to
run and test the existing implementation; obtain the file through the team's
internal process before beginning new requirements work.

## Data and External Services

- SQLite files are stored under `data/` by default, and the directory is ignored
  by Git;
- `DATABASE_PATH`, `HOST`, and `PORT` configure the production-mode runtime;
- deterministic simulators provide repeatable and idempotent behavior, not real
  provider behavior or production SLAs;
- follow the [external service contracts](./docs/external-services.md) when
  implementing adapters for real providers.

See the [Developer Guide](./docs/DEVELOPMENT.en.md) for complete setup,
test-database, and development workflow details.
