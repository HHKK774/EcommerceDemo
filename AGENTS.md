# Repository Description
This repo aims to produce a web service with basic e-commerce features. The demo version should be able to start a server locally and access from the browser.

# Current Project State
- Checkpoint 1 (database foundation) is implemented and verified.
- The agreed stack and persistence design are recorded in `./docs/Architect.md`.
- Domain terminology is recorded in `./CONTEXT.md`.
- External service simulators are tracked in `./docs/external-services.md`.
- Checkpoints and exit criteria are tracked in `./docs/implementation-plan.md`.
- `packages/application` defines database-independent repository/unit-of-work ports.
- `packages/database` contains the Kysely/SQLite migration, idempotent seed,
  adapters, CLIs, and integration tests.
- The next phase is Checkpoint 2: minimal commerce vertical slice. Start it in a
  separate task and reuse the existing persistence foundation.

# Development Environment and Commands
- Required: Node.js 24+, npm, and SQLite. Verified with Node 26, npm 11, SQLite 3.51.
- Install: `npm install`
- Typecheck: `npm run typecheck`
- Tests: `npm test`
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
- Evaluate access boundary during implementation and ask for them if any missing by default before starting implementation.
- Maintain a Architect.md under ./docs after each implementation completion.
- Maintain the AGENTS.md for easy onboarding.
- Start independent thread for each phase.
