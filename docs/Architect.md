# EcommerceDemo Architecture

> Status: Checkpoints 5 and 6 are implemented and integrated.
> Last updated: 2026-08-12.

## 1. Goal

Build a locally runnable, browser-accessible e-commerce demo for membership,
products, ordering, custom bead-art services, consignment, storage, store
verification, and notifications. The requirements baseline is
[`feature_specs.tsv`](./feature_specs.tsv).

## 2. Technology decisions

### Backend

- Node.js 24+ and TypeScript in strict mode.
- Fastify for HTTP APIs.
- Zod for request and domain-boundary validation.
- Kysely with `better-sqlite3` for typed SQL and migrations.
- SQLite for the demo database.
- Pino for structured logging.
- OpenAPI generated from route schemas.
- HTTP-only session cookies for the browser demo.

Application and domain code must not depend directly on Kysely. Persistence is
accessed through repository and unit-of-work interfaces so a future PostgreSQL
adapter can replace SQLite without changing use cases.

### Frontend

- React and TypeScript.
- Vite for development and builds.
- React Router for routing.
- TanStack Query for server state.
- React Hook Form and Zod for forms.
- CSS Modules and CSS variables with a mobile-first layout.

The first release is a responsive web application. WeChat-specific capabilities
are represented by ports and local simulators rather than embedded in UI code.

### Testing and quality

- Vitest for unit and domain-rule tests.
- Temporary isolated SQLite databases for repository integration tests.
- Fastify `inject` for API tests.
- Playwright for browser-level critical paths.
- ESLint and Prettier for static checks and formatting.

## 3. Planned repository layout

```text
apps/
  api/                 Fastify server
  web/                 React application
packages/
  domain/              Domain rules, values, and state transitions
  application/         Use cases, ports, repository interfaces
  database/            SQLite/Kysely adapter, migrations, seed data
  contracts/           Shared API schemas and DTO types
  testing/             Test data builders and fixtures
data/                   Local SQLite database (not committed)
docs/
  Architect.md
  implementation-plan.md
  external-services.md
  feature_specs.tsv
```

## 4. Bounded contexts

1. **Identity & Membership** — authentication identities, member profile,
   levels, addresses.
2. **Catalog** — categories, products, variants, images, publication.
3. **Inventory** — store stock, reservations, releases, movements.
4. **Cart & Ordering** — carts, checkout, orders, item and price snapshots.
5. **Billing & Benefits** — payments, refunds, balance, recharge, points,
   coupons.
6. **Custom Work** — custom-service catalog, pricing, acceptance, progress,
   messages.
7. **Consignment & Storage** — applications, review, settlement, withdrawal,
   storage, renewal.
8. **Fulfillment & Verification** — delivery, pickup, verification tokens and
   audit records.
9. **Notification** — message preferences, inbox, delivery, reliable outbox.

## 5. Persistence model

### Identity and membership

- `members`
- `auth_identities`
- `member_levels`
- `member_level_rules`
- `member_addresses`
- `stores`
- `staff_accounts`

### Catalog and inventory

- `categories`
- `products`
- `product_variants`
- `product_images`
- `inventories`
- `inventory_movements`
- `favorites`
- `reviews`
- `restock_subscriptions`

### Cart and orders

- `carts`
- `cart_items`
- `orders`
- `order_items`
- `order_adjustments`
- `order_status_history`
- `order_address_snapshots`
- `payments`
- `refunds`
- `shipments`
- `shipment_events`
- `after_sales`

### Member assets and promotions

- `balance_accounts`
- `balance_ledger`
- `point_accounts`
- `point_ledger`
- `coupon_definitions`
- `member_coupons`
- `recharge_orders`

### Custom work

- `custom_service_types`
- `custom_pricing_rules`
- `custom_orders`
- `custom_order_options`
- `custom_progress`
- `custom_messages`
- `custom_attachments`

### Consignment and storage

- `consignments`
- `consignment_status_history`
- `consignment_settlements`
- `withdrawal_requests`
- `storages`
- `storage_renewals`
- `storage_status_history`

### Verification and notification

- `verification_tokens`
- `verification_logs`
- `notifications`
- `notification_preferences`
- `outbox_events`

## 6. Core data rules

- Monetary values are integer minor units (fen); floating point is forbidden.
- Orders retain item, address, price, discount, and benefit snapshots.
- Balance and points use an account plus immutable ledger entries. Cached totals
  and ledger inserts are updated in one transaction.
- Inventory stores `on_hand` and `reserved`; available stock is derived as
  `on_hand - reserved`. Checkout reserves, payment consumes, and cancellation or
  timeout releases stock. Every change creates an inventory movement.
- A single `orders` table represents commercial transactions. Specialized
  custom-work data extends an order through `custom_orders`.
- Order, custom-work, consignment, and storage state changes create immutable
  history records and pass through domain transition services.
- Order creation, payment/refund callbacks, recharge, benefit awards, inventory
  movement, verification, and outbound delivery are idempotent and use unique
  business/idempotency keys.
- Orders, payments, ledgers, and verification logs are never physically deleted.
  Configurable catalog records are archived. Personal information can be
  anonymized without breaking the audit chain.

## 7. Transaction boundaries

- Checkout: create order, item snapshots, price adjustments, and stock
  reservations atomically.
- Payment callback: deduplicate callback, update payment/order, consume stock,
  write balance/point effects, and enqueue notifications atomically.
- Cancellation: validate transition, release reservations, write history, and
  enqueue notification atomically.
- Verification: consume one valid token once, update its target state, and write
  a verification log atomically.

## 8. External integrations

All unavailable external APIs are accessed through application ports. Local
simulators are used during the demo. The integration inventory and expected
simulator behavior are recorded in [`external-services.md`](./external-services.md).

## 9. Delivery strategy

Development is database-first, checkpointed, and idempotent. The first vertical
slice is member + catalog + inventory + cart + order + simulated payment. Later
checkpoints add benefits, custom work, consignment/storage, verification, and
notification breadth. See [`implementation-plan.md`](./implementation-plan.md).

## 10. Checkpoint 1 implementation

The repository is an npm workspace with strict TypeScript project references.
`packages/application` owns persistence ports and has no Kysely or SQLite
dependency. `packages/database` owns the Kysely/`better-sqlite3` adapter,
migration runner, seed operation, repository implementations, and SQLite unit
of work.

The initial migration creates:

- identity and membership: `member_levels`, `members`, `auth_identities`;
- store and catalog: `stores`, `categories`, `products`, `product_variants`;
- stock: `inventories`, `inventory_movements`;
- commerce: `carts`, `cart_items`, `orders`, `order_items`, `payments`,
  `order_status_history`;
- reliable delivery: `outbox_events`.

SQLite runs in WAL mode with foreign keys enabled and a busy timeout. Tables use
STRICT mode. Constraints enforce integer minor-unit money, non-negative stock,
`reserved <= on_hand`, valid lifecycle values, JSON payload validity, identity
uniqueness, order amount arithmetic, and business-key uniqueness. Partial and
composite indexes support active-cart, catalog, member-order, inventory,
payment, status-history, and pending-outbox queries.

The migration ledger makes schema migration repeatable. Seed data uses stable
IDs and business keys with conflict handling, so reruns converge without
duplicate members, identities, stock movements, or carts. Fixtures include four
member levels, one demo member and identity, one store, one category, one
published product, two variants, stock, and an active cart.

Repository integration tests use isolated in-memory SQLite databases and cover
empty migration, migration rerun, seed rerun, important constraints, repository
commit, inventory idempotency, and transaction rollback.

Verified on 2026-08-09 with Node `v26.0.0`, npm `11.12.1`, and SQLite `3.51.0`:

```test
npm run typecheck                                      passed
npm test -- packages/database/src/database.test.ts     5 tests passed
npm run db:migrate -- --database <temporary-file>      passed twice
npm run db:seed -- --database <temporary-file>         passed twice
PRAGMA foreign_key_check                               no violations
PRAGMA integrity_check                                 ok
```

## 11. Checkpoint 2 implementation

Checkpoint 2 reuses the Checkpoint 1 schema without a new migration: the
database-first review confirmed that the existing cart, order, order-item,
payment, status-history, inventory-movement, and outbox tables already contain
the required snapshot, lifecycle, expiry, and idempotency fields.

### Module and use-case boundaries

- `packages/domain` owns integer-money validation and the allowed order state
  transition graph.
- `packages/application` owns `CommerceService`, database-independent commerce
  repository/UoW ports, and the `PaymentGateway` port.
- `packages/database` implements the ports with Kysely/SQLite. Every checkout,
  payment, cancellation, or timeout transition is executed in a transaction.
- `apps/api` validates HTTP input with Zod, maps use-case errors to HTTP status
  codes, runs the timeout sweep every minute, and serves the built web app.
- `apps/web` is a responsive React/Vite browser UI for catalog, product detail,
  cart, checkout, order list/detail, simulated payment, and cancellation.

The current API uses the fixed seeded demo member and store until the identity
checkpoint introduces sessions:

```text
GET    /api/products
GET    /api/products/:id
GET    /api/cart
POST   /api/cart/items
PATCH  /api/cart/items/:id
DELETE /api/cart/items/:id
POST   /api/checkout
GET    /api/orders
GET    /api/orders/:id
POST   /api/orders/:id/pay
POST   /api/orders/:id/cancel
POST   /api/maintenance/expire-orders
GET    /api/member
POST   /api/auth/phone
POST   /api/auth/wechat
POST   /api/recharges
POST   /api/points/redeem
POST   /api/coupons/claim
```

### Lifecycle, stock, and idempotency

Checkout copies SKU, display name, unit price, quantity, line total, metadata,
and delivery address into immutable order snapshots. It creates a pending demo
payment and reserves stock (`reserved += quantity`) before converting the cart.
After the order snapshot succeeds, the converted cart's `cart_items` are cleared;
the order items are the durable purchase snapshot. The order expires after 15
minutes.

Simulated payment success moves `pending_payment -> paid` and consumes the
reservation (`on_hand -= quantity`, `reserved -= quantity`). Member cancellation
and the timeout sweep move `pending_payment -> cancelled` and release it
(`reserved -= quantity`). Cancellation also clears any source-cart rows retained
by older demo builds. Each inventory mutation has a unique business key;
checkout and state history use unique idempotency keys; retries return the
already-created or already-transitioned record without repeating stock changes.
State changes also enqueue idempotent outbox records for later notification work.

Verified on 2026-08-10 with Node `v26.0.0`, npm `11.12.1`, and SQLite `3.51.0`:

```test
npm run typecheck                     passed
npm test                              17 tests passed
npm run build                         passed
npm audit --omit=dev --audit-level=high  0 vulnerabilities
production server /api/health         {"ok":true}
production server /                   built React HTML served
production server /api/products       seeded product and live stock returned
```

## 12. Checkpoint 3 design — membership and benefits

> Design recorded before implementation on 2026-08-11.

Checkpoint 3 keeps the fixed demo-member browser session while introducing two
simulated authentication entry points. `AuthGateway` maps a fixture WeChat code
or phone verification code to stable provider subjects; the application binds
those subjects through the identity repository and returns the same member
asset snapshot. No external identity or SMS network is contacted.

Member value is stored as auditable double-entry-like account state:

- `balance_accounts` and immutable `balance_ledger` store integer fen;
- `point_accounts` and immutable `point_ledger` store integer points, expiry,
  and remaining earn-batch quantities;
- every write has a unique business key and updates its cached account balance
  in the same transaction;
- point spending consumes the earliest-expiring eligible earn batches first;
- recharge orders retain requested/paid amounts and provider callback identity.

The four seeded member levels become configurable benefit policies with
cumulative recharge/spend thresholds, order discount basis points, and point
earning multipliers. Recharge and paid-order effects re-evaluate the level in
the same transaction and emit durable outbox events. An order snapshots every
benefit in `order_adjustments`; price arithmetic remains
`subtotal - discount = total` using integer minor units.

Coupon definitions are separate from member coupon instances. Issuance is
idempotent by business key. Checkout may select one eligible coupon; the coupon
is reserved by that pending order so concurrent checkouts cannot reuse it,
consumed only after payment succeeds, and released on cancellation or timeout.
The server also applies the member-level discount and records both adjustments.

Application code depends only on repository/unit-of-work and gateway ports.
SQLite owns locking, uniqueness constraints, compare-and-update statements, and
ledger persistence. The minimum browser UI adds identity simulation, member
overview, recharge, points redemption, coupons, and benefit-aware checkout.
Checkpoint 4 custom-work behavior is outside this phase.

### Durable phone verification correction

Phone verification state is persisted in `phone_verification_challenges` rather
than owned by the simulator. A challenge stores the exact phone and purpose,
code digest, delivery state and ID, failed-attempt count, five-minute expiry,
and single-use consumption timestamp. Creation, supersession, attempt tracking,
and compare-and-consume execute through the repository/UoW boundary so process
restart and concurrent verification do not bypass the rules. `SmsGateway` owns
only code delivery; `DemoSmsGateway` simulates that external side effect with a
deterministic delivery ID and the fixed local fixture code `123456`.

### Checkpoint 3 completion

Migration `002_membership_benefits` implements the designed account, ledger,
recharge, level-policy, coupon, and adjustment model. `MembershipService` owns
identity, recharge, point redemption, coupon-claim, and overview use cases;
`CommerceService` now quotes and snapshots level/coupon discounts, supports an
audited balance payment, awards points, upgrades levels, and consumes or
releases reserved coupons with the order transaction.

The API adds member overview, fixture phone/WeChat binding, recharge, point
redemption, and coupon claim endpoints. The responsive UI adds member assets,
identity actions, recharge/redemption, coupon selection, benefit line items,
and balance payment. External behavior remains behind deterministic simulators.

Verified on 2026-08-11 with Node `v26.0.0`, npm `11.12.1`, and SQLite `3.51.0`:

```test
fresh file migration twice                         passed
fresh file seed twice                              passed
PRAGMA foreign_key_check                           no violations
PRAGMA integrity_check                             ok
npm run typecheck                                  passed
npm test                                           26 tests passed
npm run build                                      passed
```

## 13. Checkpoint 4 design — custom work

> Design recorded before implementation on 2026-08-11.

Checkpoint 4 implements one auditable custom-work vertical slice on top of the
existing commerce, membership, transaction, ledger, and idempotency foundation.
The generic `orders` row remains the commercial aggregate and owns payment and
member-benefit snapshots. A `custom_orders` row extends it with the requirement,
fulfillment choice, store acceptance, maker assignment, and current custom-work
state. Custom work does not reserve catalog inventory in this checkpoint.

### Database-first model

- `custom_service_types` stores configurable service metadata and acceptance
  limits. Seed fixtures cover basic, materials-included, bespoke, expedited,
  and gift services.
- `custom_pricing_rules` stores effective, archivable integer-fen charges for
  base size, difficulty, expedited cycle, packaging, design, and shipping.
- `custom_orders` stores structured requirements, delivery/address snapshots,
  acceptance deadline, assigned staff, and optimistic version.
- `custom_order_options` freezes every selected option and its quoted amount.
  The sum of these rows minus the frozen member discount equals the generic
  order total.
- `custom_attachments` stores immutable object references and image metadata;
  binary data remains behind `ObjectStorage`.
- `custom_progress` is the immutable lifecycle trail. The current state is also
  cached on `custom_orders` and changed by compare-and-update in the same
  transaction.
- `custom_messages` records member/store/maker messages and optional attachment
  references.
- `custom_requirement_changes` records proposed requirement snapshots, price
  deltas, and explicit member/store confirmation before application.
- `custom_deliveries` stores pickup or shipment state and a logistics snapshot.
- `custom_after_sales` records cancellation, quality rework, and quality refund
  decisions with a frozen fee/refund calculation.

Foreign keys, checks, unique business keys, and partial indexes enforce money,
state, ordering, attachment ownership, one active delivery, and callback retry
rules. Migrations and stable fixture seeds remain repeatable.

### Lifecycle and transaction boundaries

The custom lifecycle is `quoted -> pending_payment -> pending_acceptance ->
in_production -> completed -> awaiting_delivery -> delivered`, with controlled
`cancelled` and `after_sale` branches. Quote creation atomically freezes pricing,
requirements, options, the generic order, pending payment, and initial progress.
The existing payment simulator confirms payment; the custom callback then moves
the aggregate to `pending_acceptance` exactly once. Acceptance atomically checks
the two-hour deadline, assigns the seeded maker, records progress, and emits an
outbox event. Progress updates, requirement changes, delivery callbacks, and
after-sale decisions each use a caller business key and an optimistic version or
unique constraint so duplicate and concurrent operations converge.

Cancellation before acceptance refunds the full paid amount. Cancellation while
in production retains 30% of the service amount. After completion, only a
photo-backed quality claim opened within seven days can request a free rework or
refund. Every decision stores the rule, retained fee, refund amount, evidence,
and status trail.

### Ports, simulators, API, and UI

`CustomWorkService` depends only on a custom-work unit-of-work/repository port,
the existing payment contract, and new `ObjectStorage`, `LogisticsGateway`, and
`MessageGateway` ports. SQLite implements persistence and local deterministic
simulators provide stable object URLs, shipment events, and recorded messages
without network calls.

The API and mobile-first UI cover service discovery, transparent quote creation,
payment, store acceptance/maker assignment, progress photos, messages,
requirement changes, pickup or shipping delivery, tracking, and after-sale
records. Checkpoint 5 consignment, storage, and generic verification-token work
remain outside this phase.

### Checkpoint 4 completion

Migration `003_custom_work` implements service/pricing configuration, staff,
custom-order extension, immutable option and attachment snapshots, sequenced
progress, messages, confirmed requirement changes, delivery, and after-sale
records. `CustomWorkService` owns the application workflow through ports;
`SqliteCustomWorkUnitOfWork` supplies transactional persistence, while local
object-storage, logistics, message, payment, and refund simulators provide
deterministic external behavior.

The completed vertical slice quotes a six-component price, snapshots the member
discount, pays, enforces the configured acceptance window, assigns a maker,
records production and communication, confirms requirement changes, ships or
prepares pickup, consumes an idempotent delivery callback, and records quality
after-sale evidence. Duplicate commands and callbacks converge through unique
business keys and compare-and-update transitions. Checkpoint 5 transfer and
verification behavior was not started.

Verified on 2026-08-11 with Node `v26.0.0`, npm `11.12.1`, and SQLite `3.51.0`:

```test
fresh file migration twice                         passed
fresh file seed twice                              passed
PRAGMA foreign_key_check                           no violations
PRAGMA integrity_check                             ok
custom fixtures                                    5 services / 12 prices / 2 staff
npm run typecheck                                  passed
npm test                                           31 tests passed
npm run build                                      passed
npm audit --omit=dev --audit-level=high            0 vulnerabilities
production /api/health                             {"ok":true}
production /api/custom-services                    5 seeded services
production /                                       built React HTML served
```

### Checkpoint 4 maintenance — cancellation synchronization

Generic member cancellation and the payment-timeout sweep continue to share
`CommerceService.releaseAndCancel`. When the target order is custom work, the
SQLite order transition now atomically cancels the `custom_orders` extension,
increments its version, appends a sequenced `custom_progress` audit entry, and
emits a custom cancellation outbox event. Migration
`005_reconcile_custom_order_cancellations` idempotently repairs older databases
where a cancelled generic order retained an active custom-work status.

Verified with member-cancellation, timeout-cancellation, and historical repair
integration cases; the full suite passes 36 tests.

### Checkpoint 4 maintenance — side-effect-free custom quotes

The service-card “starting at” amount is the lowest active `base_size` pricing
rule and remains a catalog hint rather than an order price. Selecting a service
now opens a configuration form for requirement, size, difficulty, cycle,
packaging, design, and delivery. `POST /api/custom-quotes` validates all six
active rules and applies the member discount without writing an order, payment,
custom extension, attachment, history, or outbox row. Only explicit confirmation
calls `POST /api/custom-orders`, recalculates and freezes the selected components,
and starts the 15-minute payment window.

## 14. Checkpoint 5 design and completion — consignment, storage, verification

> Designed and implemented database-first on 2026-08-12. Migration
> `005z_checkpoint5_consignment_storage_verification` deliberately sorts after
> the pre-existing Checkpoint 4 repair migration
> `005_reconcile_custom_order_cancellations` while retaining the agreed 005
> phase number.

### Database-first aggregates

`consignments` freezes member, store, optional completed-custom-order source,
item metadata, asking price, and the store's 5%-20% commission policy. Review,
listing, 90-day expiry, renewal, return, sale, and settlement changes append
`consignment_history`. A sale transaction writes one settlement, credits the
member balance and immutable balance ledger, and advances the cached status.
`withdrawal_requests` freezes the channel/account and deterministic payout
result; its minimum is 1000 fen and its balance debit is atomic with its ledger.

`storages` freezes the same transferable item snapshot plus requested term and
fee policy. Approval generates a stable credential; renewal rows preserve the
old/new deadline and charge. Expiry enters `overdue`, overdue pickup accrues the
configured daily fee, and the store may transition an item to `disposed` only
after the configured seven-day grace period. All transitions append
`storage_history`.

A completed Custom Order may be the source for one consignment and one storage
record. Its requirement and attachment references are copied into the new
aggregate so later custom-work changes cannot rewrite the consignment/storage
snapshot and the member does not repeat item entry.

### Verification transaction and audit

`verification_tokens` stores a digest, hint, type, target, store, member,
15-minute deadline, and single-use state. The raw demo token is derived
deterministically from the idempotency key and is not persisted. Supported
targets are retail pickup, consignment return, storage pickup, coupon redemption,
and custom-work pickup. A successful verification checks active staff permission,
store, target type, token state/deadline, and target state, then consumes the
token, advances the target, and writes `verification_logs` in one SQLite
transaction. Failed attempts with valid staff/store identities are also
durably audited. Request keys make both successful and failed retries converge.

CSV export applies the same store/type/result/time filters as the log query and
adds a UTF-8 BOM for spreadsheet compatibility. XLSX was intentionally omitted
to avoid a new archive/spreadsheet dependency for a flat audit table.

### Reminder boundary, ports, API, and UI

The expiry sweep emits idempotent `consignment.expiry_7d`,
`consignment.expired`, `storage.expiry_3d`, and `storage.overdue` outbox rows.
Checkpoint 5 owns durable reminder intent only; Checkpoint 6 remains responsible
for dispatch, retry, inbox, and channel preferences.

`Checkpoint5Service` depends on `Checkpoint5Repository` and `PayoutGateway`.
`SqliteCheckpoint5Repository` owns transactional persistence; the deterministic
`DemoPayoutGateway` returns stable request IDs and T+1 availability without
network access. Fastify routes and the mobile-first “寄售寄存” page return and
apply persisted DTOs after every write, then reload the same list/log endpoints.

Completion verification is recorded in `implementation-plan.md`.

### Checkpoint 5 maintenance — member/store UI separation

The consignment/storage screen now has explicit Member and Store views. Member
actions cover applications, transfer from custom work, renewal, return/pickup
requests, withdrawal, and token generation. Store actions cover review,
listing/sale management, overdue handling, manual token verification, and audit
export. A generated token is rendered inside its target record card rather than
in a shared page footer; the Store view accepts the token as independently
presented input, matching the cross-user handoff.

### Checkpoint 5 maintenance — two-party pickup confirmation

Generating a 15-minute Storage pickup token is the Member's only pickup action.
It writes only the expiring `verification_tokens` credential and leaves the
Storage aggregate in `stored` or `overdue`. The Store uses one token input; a
read-only preview resolves the matching receipt into a confirm/cancel dialog.
Store confirmation consumes the one-time token and creates an auditable
`storage_pickup_confirmations(status=pending_member)` row, but does not update
the Storage. The Member then sees “确认已从门店取出”. That final, idempotent
transaction charges any accrued overdue fee, appends
`storage_history(action=verify_pickup)`, marks the confirmation `confirmed`,
writes the successful verification log, and advances the Storage to `picked_up`.
Active and picked-up records remain in separate sections on both role views.
Migration `007_reconcile_storage_pickup_requests` idempotently restores legacy
`pickup_pending` rows to `stored` or `overdue` while retaining their histories.
Verification used a fresh SQLite database with migrate and seed each run twice;
the ledger contained all nine migrations through `008`, `foreign_key_check`
returned no violations, and `integrity_check` returned `ok`. Typecheck, all 65
tests, production build, the focused 22-test UI/API/database regression, and
localhost production smoke passed.

## 15. Checkpoint 6 — notifications and release quality

Migration `006_notifications_release_quality` follows the Checkpoint 5 migration
without requiring its tables. It upgrades the original `outbox_events` table with worker
lease ownership/expiry, bounded attempts and dead-letter state, then adds
`notifications`, `notification_preferences`, and `notification_deliveries`.
Unique event, notification, reminder, and channel-delivery keys make replay
converge. Migration `006` follows the repository's existing maintenance `005`;
its SQL depends only on the earlier member/order/outbox foundation, so the
Checkpoint 5 domain model remains decoupled from the worker schema.

`NotificationEventPublisher` is the generic producer port for bounded contexts.
Producers enqueue an event in the same transaction as their business
change. `SqliteNotificationStore` atomically claims eligible rows with a bounded
lease, increments attempts, resolves the target member, materializes the inbox
record, and records both mini-program inbox and WeChat simulator delivery.
Transient errors clear the lease and schedule exponential backoff; the fifth
failure records `dead_lettered_at` and retains `last_error`. A deterministic
provider delivery ID and database delivery key make retries idempotent.

System messages ignore the marketing preference. Marketing events are completed
without inbox or provider delivery when disabled. The reminder scanner emits
deduplicated seven-day point and coupon expiry events. Existing recharge, level,
coupon, retail-order, custom acceptance/progress/image, shipping/pickup, and
delivery transitions emit notification events from their established
transactions. Consignment/storage expiry events are resolved to their owning
member by the notification store without coupling the application port to their
tables; their dispatch is covered by an integrated test.

The API exposes inbox/read/preference operations, a generic local message enqueue
endpoint, and explicit worker/reminder maintenance routes. Business mutations
run a bounded worker batch before the response finishes, so a following query
and UI refresh observe the committed notification. The React UI adds a responsive
message center, unread indicator, read actions, marketing switch, deep links,
retryable load errors, visible focus, ARIA state, dark color scheme, and reduced
motion support.

Release quality is executable through `npm run quality:release`. It checks the
catalog → cart → checkout → payment → inbox → read/refresh path, baseline browser
security headers, and a bounded in-process latency probe. The probe is a local
Fastify-inject diagnostic, not evidence of 1,000/2,000 concurrent clients,
network capacity, provider reliability, or regulatory compliance.

Verified on 2026-08-12 with Node `v26.0.0`, npm `11.12.1`, and SQLite `3.51.0`:

```test
fresh file migration twice                         passed
fresh file seed twice                              passed
migration order                                    005_reconcile -> 005z_checkpoint5
PRAGMA foreign_key_check                           no violations
PRAGMA integrity_check                             ok
checkpoint fixtures                                1 policy each / 2 verifier permissions
npm run typecheck                                  passed
npm test                                           43 tests passed
npm run build                                      passed
production /api/health                             {"ok":true}
production storage write/query/verification        picked_up persisted
production /api/verification-logs.csv              UTF-8 audit row returned
production /                                       built React HTML served
```

Known fixture limitations: payout/split settlement never leaves the process;
review timing is auditable but no 24-hour SLA worker escalates it; storage and
consignment fees are calculated/recorded but not collected through a separate
payment flow; reminder outbox rows are dispatched by the Checkpoint 6 worker; and
CSV, rather than native XLSX, is the supported flat-log export.

Checkpoint 6 independent verification before integration:

```test
fresh file migration twice / seed twice             passed
PRAGMA foreign_key_check                             no violations
PRAGMA integrity_check                               ok
migration ledger                                     6 entries through 006
npm run typecheck                                    passed
npm test                                             45 tests passed
npm run build                                        passed (JS 67.58 kB gzip)
npm audit --omit=dev --audit-level=high              0 vulnerabilities
npm run quality:release                              250 requests, 25 max parallel,
                                                     22.8 ms total, p95 2.7 ms
production localhost smoke                           health/catalog/inbox/HTML passed
in-app browser smoke                                 catalog/message empty state,
                                                     marketing toggle + reload passed
security response headers                            nosniff/DENY/no-referrer/
                                                     restricted permissions passed
```

The performance numbers above are one observed in-process run on the local
development machine. They are retained only as a regression reference and carry
none of the concurrency or compliance claims excluded above.

### Checkpoint 5/6 integration verification

The parallel phase commits were integrated in dependency order: Checkpoint 5
first, followed by a semantic merge of Checkpoint 6. Shared API, UI, schema,
migration registry, documentation, and lifecycle timers retain both feature
sets. The integration adds explicit member resolution and copy for
`consignment.*` and `storage.*` outbox events; an API integration test proves a
Checkpoint 5 storage reminder reaches the Checkpoint 6 member inbox.

```test
migration / seed repeated on a fresh database       passed
migration ledger                                    7 entries through 006
PRAGMA foreign_key_check                            no violations
PRAGMA integrity_check                              ok
npm run typecheck                                   passed
npm test                                            53 tests passed
npm run build                                       passed (JS 69.04 kB gzip)
npm run quality:release                             250 requests, 25 max parallel,
                                                    23.5 ms total, p95 3.1 ms
npm audit --omit=dev --audit-level=high             0 vulnerabilities
production localhost smoke                          health/storage/inbox/HTML passed
```

### Checkpoint 6 maintenance — message detail navigation

Notification links are parsed by exact route shape rather than substring. An
order notification loads `/orders/:id`, a custom-work notification loads
`/custom-orders/:id`, a custody notification opens `/custody`, and a member
notification opens `/member`. Opening an unread notification first persists
`read_at` and updates the unread count. Target views retain the message-center
origin and expose a direct “返回消息” action; normal navigation clears that origin.

The focused navigation regression covers all four targets and avoids re-marking
an already-read message. After integrating the Checkpoint 5 `/custody`
dependency, `npm run typecheck`, the 58-test suite, and the production build all
passed. The release check handled 250 in-process requests with 25 maximum
parallel requests and an observed p95 of 3.4 ms.

### Repository entry documentation

The root `README.md` is the concise public entry point for the implemented
capabilities, prerequisites, quick start, common commands, high-level dependency
flow, repository layout, and authoritative document index. Detailed setup and
design guidance remains in the existing development and architecture documents
to avoid parallel sources of truth. This documentation-only change was checked
for whitespace errors and valid local links; it does not alter runtime behavior.
