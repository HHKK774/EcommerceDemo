# Repository Description
This repo aims to produce a web service with basic e-commerce features. The demo version should be able to start a server locally and access from the browser.

# Current Project State
- Checkpoints 5 and 6 are implemented, integrated, and verified.
- `./README.md` is the concise project entry point for capabilities, quick start,
  architecture boundaries, common commands, and links to detailed documentation.
- The agreed stack and persistence design are recorded in `./docs/Architect.md`.
- Developer setup and workflow guidance are recorded in `./docs/DEVELOPMENT.md`
  (Chinese) and `./docs/DEVELOPMENT.en.md` (English).
- Domain terminology is recorded in `./CONTEXT.md`.
- External service simulators are tracked in `./docs/external-services.md`.
- Checkpoints and exit criteria are tracked in `./docs/implementation-plan.md`.
- `packages/application` defines database-independent repository/unit-of-work ports.
- `packages/database` contains the Kysely/SQLite migration, idempotent seed,
  adapters, CLIs, and integration tests.
- `packages/domain` contains commerce money and order-transition rules.
- `apps/api` contains the Fastify API and timeout runner; `apps/web` contains the
  mobile-first React UI.
- Checkpoint 3 adds simulated identities, auditable balance/point ledgers,
  recharge, levels, coupons, order benefit snapshots, and a minimum member UI.
- Checkpoint 4 adds configurable custom-service pricing, requirement and fee
  snapshots, store/maker workflow, sequenced progress, collaboration, delivery,
  after-sales, deterministic integration simulators, APIs, and a minimum UI.
- Checkpoint 5 adds consignment/storage policies and lifecycles, custom-work
  snapshot transfer, financial settlement/withdrawal, expiring one-time
  verification, audit/CSV, deterministic payout simulation, APIs, and a minimum UI.
- Storage pickup uses a unified Store token preview followed by persistent Store
  confirmation and Member confirmation; only the Member confirmation marks pickup.
- Checkpoint 6 adds transactional outbox leasing/retry/dead-letter handling,
  member inbox/read state/preferences, reminders, a deterministic WeChat message
  simulator, notification APIs/UI, and executable release-quality checks.
- Checkpoint 5 events are dispatched through the Checkpoint 6 notification
  worker; preserve this integration when changing either bounded context.

# Development Environment and Commands
- Required: Node.js 24+, npm, and SQLite. Verified with Node 26, npm 11, SQLite 3.51.
- Install: `npm install`
- Typecheck: `npm run typecheck`
- Tests: `npm test`
- Release check: `npm run quality:release`
- Development (API + Vite): `npm run dev`, then open `http://127.0.0.1:5173`
- Production build/start: `npm run build && npm start`, then open
  `http://127.0.0.1:3000`
- Migrate: `npm run db:migrate -- --database data/ecommerce.sqlite`
- Seed (also migrates): `npm run db:seed -- --database data/ecommerce.sqlite`
- The data directory and SQLite database files are intentionally gitignored.

# Rules
- All requirements are specified in './docs/feature_specs.tsv'.
- Design database first. Create necessary test data to fill it.
- Use sqlite which has been installed locally, but design generic data interface so that it can be replaced by other kind of database later.
- If there's any dependency on external APIs which doesn't exist locally, simulate the behavior and record all of them in a designated section.
- This is a long task. Divide it and iterate during implemetation with checkpointing and idempotence.
- Talk the design before starting implementation.
- Confirm the development environment has all required dependencies correctly installed before starting implementation.
- Before implementation, create an access plan covering dependency installation,
  network access, local server ports, filesystem writes, and Git metadata changes.
  Front-load all predictable approval requests and batch related privileged
  operations into the fewest scoped commands. Do not probe known-restricted
  operations in the sandbox first.
- Maintain a Architect.md under ./docs after each implementation completion.
- Maintain the AGENTS.md for easy onboarding.
- Start independent thread for each phase.
