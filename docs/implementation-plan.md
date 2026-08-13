# Implementation Plan

> The current phase is **Checkpoint 5 complete**. Checkpoint 6 must begin in a
> separate task and is not part of this phase.

## Checkpoint 0 — Design baseline (complete)

- Confirm TypeScript/Fastify/React/SQLite stack.
- Define bounded contexts and shared domain language.
- Define database-first persistence direction.
- Inventory external services and simulator policy.

Artifacts: `Architect.md`, `CONTEXT.md`, `external-services.md`, this plan.

## Checkpoint 1 — Database foundation (complete)

- Scaffold workspace and quality tooling.
- Add migration runner and an idempotent seed command.
- Implement member, catalog, variant, store, inventory, cart, order, order-item,
  payment, status-history, and outbox tables.
- Add indexes, foreign keys, checks, uniqueness, and money conventions.
- Seed members, levels, stores, products, variants, stock, and demo identities.
- Test migration from empty database, repeated seed execution, and repository
  transaction rollback.

Exit criterion: a fresh SQLite database can be created and seeded repeatedly,
and repository integration tests pass.

Completion record (2026-08-09):

- Added npm/TypeScript workspace scaffolding and locked dependencies.
- Added the initial 16-table business schema, migration ledger, constraints,
  indexes, fixed seed fixtures, application repository ports, SQLite adapters,
  and transactional unit of work.
- Verified typecheck and 5 repository integration tests.
- Verified migration and seed commands twice against one fresh file database;
  `foreign_key_check` reported no rows and `integrity_check` reported `ok`.
- After the feature-spec history cleanup, the design baseline is `3bdcbdc` and
  the Checkpoint 1 implementation is `1f78c81` on `main`.

## Checkpoint 2 — Minimal commerce vertical slice (complete)

- Product list and detail APIs/pages.
- Cart add, update, remove, and view.
- Checkout with item/address/price snapshots.
- Transactional stock reservation.
- Simulated payment success, cancellation, and timeout release.
- Order list and detail.

Exit criterion: a browser user can browse, add to cart, place an order, complete
a simulated payment, and observe correct order and stock state.

Completion record (2026-08-10):

- Added domain state/money rules, application commerce use cases and ports,
  SQLite cart/order adapters, and a deterministic payment simulator.
- Added product list/detail, cart CRUD, idempotent checkout, payment,
  cancellation, timeout processing, and order list/detail HTTP APIs.
- Added a responsive React/Vite UI and local development/production startup.
- Verified snapshots, reservation/consumption/release, state transitions,
  rollback behavior, timeout and callback idempotency in 17 automated tests,
  including browser DELETE headers and source-cart cleanup on cancellation.
- Verified typecheck, production build, actual local HTTP health/catalog routes,
  and serving the built browser entry point.

## Checkpoint 3 — Membership and benefits

- Simulated phone and WeChat identities.
- Recharge and balance ledger.
- Point earning, expiry, and redemption.
- Member levels and configurable benefits.
- Coupon definition, issue, selection, and consumption.

Exit criterion: recharge and purchase effects are auditable and duplicate
callbacks create no duplicate value.

Completion record (2026-08-11):

- Added deterministic phone and WeChat identity simulators and idempotent
  identity binding for the demo member.
- Added a second migration for balance/point accounts and immutable ledgers,
  recharge orders, configurable level policies, coupon definitions/instances,
  and order adjustment snapshots.
- Added idempotent recharge, balance payment, point earning/expiry/redemption,
  level evaluation, coupon issue/reserve/release/consume, and paid-order effects
  behind application repository/UoW ports.
- Added member, identity, recharge, redemption, and coupon APIs plus a responsive
  member-assets UI and coupon/balance-aware checkout.
- Verified repeated migration and seed, integrity/foreign keys, concurrent retry
  behavior, money audit arithmetic, expiry, duplicate callbacks, order benefit
  consumption, full typecheck, 26 tests, and production build.

## Checkpoint 4 — Custom work

- Service types and configurable price composition.
- Custom requirements and attachments.
- Store acceptance and maker assignment.
- Production progress, messages, and requirement changes.
- Pickup/shipping and custom-work after-sale rules.

Exit criterion: one custom order completes from quote through delivery with a
fully recorded progress trail.

Completion record (2026-08-11):

- Added database-first custom service, configurable pricing, order extension,
  option/attachment snapshots, sequenced progress, messages, confirmed
  requirement changes, delivery, staff assignment, and after-sale tables.
- Added application ports and transactional SQLite adapters for quote/payment,
  two-hour store acceptance, maker assignment, progress, collaboration,
  pickup/shipping delivery, duplicate callbacks, and optimistic state changes.
- Added full pre-acceptance refund, 30% production retention, and photo-backed
  seven-day quality rework/refund records through the payment/refund simulator.
- Added deterministic object-storage, logistics, and message simulators,
  corresponding HTTP APIs, and a mobile-first Custom Work UI.
- Verified an auditable quote-to-delivery path plus cancellation, quality,
  requirement-change, migration/seed, API, and simulator retry behavior.

## Checkpoint 5 — Consignment, storage, and verification

- Consignment review, listing, sale, commission, settlement, and withdrawal.
- Storage review, credentials, expiry, renewal, pickup, and overdue handling.
- Unique expiring verification tokens and audit logs.
- Record export.

Exit criterion: consignment and storage lifecycle tests cover success, expiry,
duplicate verification, and rejected transitions.

Completion record (2026-08-12):

- Added migration `005z_checkpoint5_consignment_storage_verification` for
  configurable consignment/storage policies, immutable histories, settlement,
  withdrawal, renewal, staff permissions, 15-minute tokens, and audit logs.
- Added application ports and a transactional SQLite adapter for review,
  listing, sale/commission/settlement, withdrawal, return/renewal/expiry,
  storage credential/renewal/overdue/pickup, and completed-custom-order transfer.
- Added all five verification target types (the four requirement groups split
  into consignment and storage retrieval), permission/store/type checks,
  idempotent success/failure logs, filters, and UTF-8 CSV export.
- Added deterministic payout simulation and durable reminder intents; provider
  payout, notification dispatch, and XLSX generation remain external concerns.
- Added a mobile-first API/UI loop where writes return persisted DTOs, lists and
  logs refresh immediately, and a reload queries the same SQLite-backed state.
- Verified successful, expired, duplicate, wrong store/type/permission, illegal
  transition, idempotent retry, finance audit, custom-transfer, and API reload
  cases. Fresh-database and complete gate results are recorded in the final
  Checkpoint 5 task report.
- Maintenance migration `008_storage_pickup_dual_confirmation` separates Store
  handoff confirmation from Member receipt confirmation. The Store uses a single
  token input and confirms a matched-receipt dialog; only the Member's durable,
  idempotent confirmation advances Storage to `picked_up`.

## Checkpoint 6 — Notifications and release quality

- Transactional outbox processing.
- Member inbox and marketing preferences.
- Required expiry and state-change reminders.
- Accessibility, responsive layouts, error recovery, performance and security
  checks.
- Operations and local-run documentation.

Exit criterion: V1 critical flows pass API and browser tests and the documented
local startup path works from a fresh checkout.

Completion record (2026-08-12):

- Added migration `006` for inbox/preferences/delivery records and outbox
  claim leases, retry scheduling, failure details, and dead-letter state.
- Added generic notification event/store/gateway ports, a SQLite worker, a
  deterministic WeChat simulator, system/marketing policy, and deduplicated
  seven-day point/coupon reminders.
- Connected member, retail-order, custom-work, consignment, and storage events;
  progress messages preserve image references and Checkpoint 5 expiry reminders
  resolve to the owning member without changing its application port.
- Added inbox/read/preference/maintenance APIs and a mobile message-center UI
  with immediate mutation refresh, persisted reload state, accessibility, dark
  mode, responsive layout, and load recovery.
- Added an executable release check for the critical API/browser data path,
  security headers, and a bounded local performance diagnostic with explicit
  non-production scope.
- Integrated after Checkpoint 5, preserving both API/UI surfaces and migration
  order; added coverage proving storage expiry events resolve the owning member
  and reach the Checkpoint 6 inbox. The integrated suite passes 53 tests.

## Idempotence rules

- Migration and seed commands are safe to rerun.
- Every external callback uses a unique business key.
- Worker jobs claim durable records and tolerate retries.
- Checkpoint completion is recorded in `Architect.md` with commands and verified
  results; plans are not marked complete merely because files were created.
