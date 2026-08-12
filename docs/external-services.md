# External Service Contracts

> Status: Checkpoints 5 and 6 integrated contract. This document is the behavioral
> contract for adapters that implement application-layer external-service ports.
> TypeScript port definitions remain the source of truth for method signatures.

## 1. How to implement an adapter

For every adapter, read these sources in order:

1. this document for behavioral semantics, idempotency, transaction boundaries,
   and current limitations;
2. the TypeScript port for the exact request and response shape;
3. the calling application use case for invocation timing;
4. the contract/integration tests for executable examples;
5. the selected provider's official protocol for authentication, signing,
   callbacks, and provider-specific error codes.

An adapter translates between a provider protocol and an application port. It
must not leak provider SDK types, credentials, error payloads, or callback shapes
into domain and application code.

## 2. Inventory and implementation status

| Capability | Application port | Status | Local behavior |
|---|---|---|---|
| Phone and WeChat identity verification | `AuthGateway` | Implemented | Issues an in-memory five-minute phone challenge or accepts a deterministic WeChat fixture; no network request |
| WeChat/Alipay-style payment confirmation | `PaymentGateway.confirmSuccess` | Implemented | Returns a stable fixture payment ID and records first-time calls in memory |
| Refund | `PaymentGateway.refund` | Implemented | Returns a stable fixture refund ID and records first-time calls in memory |
| Custom-work image storage | `ObjectStorage` | Implemented | Produces `local-object://` references; stores no binary data |
| Custom-work logistics | `LogisticsGateway` | Implemented | Produces fixed shipped and delivered fixture events |
| Consignment settlement withdrawal | `PayoutGateway` | Implemented | Returns a deterministic request ID and T+1 availability; no money or network request leaves the demo |
| Custom-work notification | `MessageGateway` | Legacy | Retained for the existing synchronous custom-payment fixture path |
| WeChat service message | `NotificationMessageGateway` | Implemented | Outbox worker returns a deterministic delivery ID and supports repeat-safe delivery |
| Mini-program inbox | `NotificationStore` | Implemented | Persists member messages/read state in SQLite; no network request |
| Map navigation | `NavigationGateway` | Planned | No port or simulator exists yet |
| Offline inventory import | `InventorySyncGateway` | Planned | No port or simulator exists yet |

`Implemented` means a port, local adapter, caller, and integration coverage exist.
`Partial` means only the behavior described above exists. `Planned` rows describe
future boundaries and are not available to application code.

## 3. Shared adapter rules

### Idempotency

- Treat the operation name plus `idempotencyKey` or `businessKey` as the replay
  identity. Do not reuse a key for a different logical operation.
- A repeated request with the same key and the same business input must return
  the original result without repeating the provider side effect.
- A repeated key with a different order, amount, currency, object, or callback
  payload is a conflict and must fail rather than return an unrelated result.
- Production adapters must persist replay results for at least as long as the
  corresponding business record can be retried. The in-memory demo maps lose
  their records when the process exits.
- Provider callback identity and application idempotency identity are distinct
  values even when the local demo uses one fixture value for both.

The Checkpoint 4 demo adapters implement only same-process replay convergence.
They do not yet validate a request fingerprint when a key is reused. Production
adapter work must add that validation and contract coverage.

### Failure, timeout, and retry

- An adapter must use a bounded provider timeout and must never wait indefinitely.
- Authentication rejection is reported by throwing an error; `MembershipService`
  maps it to `MembershipError('INVALID_IDENTITY', ...)`.
- Other gateway failures currently propagate to the API error handler as
  `REQUEST_FAILED`. There is no shared typed transient/permanent provider error
  model in Checkpoint 4.
- Do not retry non-idempotent provider operations without the same provider
  idempotency key. Callback signature verification must happen before invoking an
  application use case.
- Timeout, retry policy, reconciliation jobs, and provider error mapping must be
  agreed and covered by contract tests when a real provider is selected.

### Observability and secrets

- Local simulators perform no network requests and store no credentials.
- Their in-memory call arrays are inspectable only from tests or a debugger; the
  running server exposes no simulator-inspection endpoint and restart clears them.
- Real adapters must log operation, provider, duration, outcome, and correlation
  identifiers without logging credentials, verification codes, tokens, full
  phone numbers, or provider signatures.

## 4. `AuthGateway`

**Port:** `packages/application/src/persistence.ts`

**Caller:** `packages/application/src/membership.ts`

**Demo adapters:** `DemoAuthGateway` and `DemoSmsGateway` in
`packages/application/src/auth-simulator.ts`

**Executable examples:** `packages/database/src/membership.integration.test.ts`
and `apps/api/src/app.test.ts`

```ts
phoneSubject(input: { phone: string; code: string }): Promise<string>
wechatSubject(input: { code: string }): Promise<string>
```

Phone challenge creation and verification are not gateway responsibilities.
They are persisted in `phone_verification_challenges` through
`BenefitsRepository`, including the code digest, exact phone, purpose, delivery
state, five-minute expiry, failed-attempt count, and single-use consumption.
The application creates the challenge before delivery and marks the durable row
delivered or failed after the gateway result.

The separate SMS port is deliberately narrow:

```ts
sendPhoneCode(input: { phone: string; code: string; deliveryKey: string }): Promise<{ deliveryId: string }>
```

The returned subject is the provider-stable identity used by
`auth_identities(provider, provider_subject)`. It must not be a display name or a
short-lived access token.

The gateway call occurs before the identity-binding database transaction. A
successful result is then checked for an existing binding and atomically bound to
the current member. A verification failure must not create or modify a binding.

Local fixtures:

- phone numbers must satisfy the API's `^1\d{10}$` validation. The verification
  fixture is always `123456`; the database opens and consumes the five-minute,
  single-use verification window for that exact phone. `DemoSmsGateway`
  simulates only delivery and returns a deterministic delivery ID. Successful
  database verification returns the challenged phone number as the subject;
- WeChat codes start with `demo-`; the returned subject is
  `openid:<text-after-demo->`;
- no SMS is delivered and no WeChat request is made. Phone challenges survive
  process restart because they are SQLite records.

A real adapter is responsible for challenge expiry, attempt limits, provider
token exchange, signature verification, and normalization of the stable subject.

## 5. `PaymentGateway`

**Port:** `packages/application/src/persistence.ts`

**Callers:** `packages/application/src/commerce.ts`,
`packages/application/src/membership.ts`, and
`packages/application/src/custom-work.ts`

**Demo adapter:** `packages/application/src/payment-simulator.ts`

**Executable examples:** `packages/database/src/commerce.integration.test.ts`,
`packages/database/src/membership.integration.test.ts`, and
`packages/database/src/custom-work.integration.test.ts`

```ts
confirmSuccess(input: {
  orderId: string;
  orderNumber: string;
  amountMinor: number;
  currency: string;
  idempotencyKey: string;
}): Promise<{ providerPaymentId: string }>

refund(input: {
  orderId: string;
  amountMinor: number;
  currency: string;
  idempotencyKey: string;
}): Promise<{ providerRefundId: string }>
```

Amounts are integer minor units and the current currency is `CNY`. Returned
provider IDs must be stable, non-empty identifiers suitable for audit and
reconciliation.

Transaction boundaries differ by caller:

- commerce payment: read pending order -> provider confirmation -> atomic stock,
  payment, benefits, and order transition;
- recharge: create pending recharge transaction -> provider confirmation ->
  completion transaction;
- custom-work payment: read order -> provider confirmation -> payment/order
  transaction -> synchronous demo message attempt;
- custom-work refund: persist after-sale result -> provider refund call.

Consequently, a provider success can precede a failed local commit, and an
after-sale record can precede a failed refund call. A real adapter requires
idempotent replay and reconciliation; it must not create a second payment or
refund when the application retries.

The local adapter always succeeds. For a first call it generates a deterministic
fixture ID and records the call in memory; a same-process replay returns that ID.
It does not simulate pending, rejection, timeout, or asynchronous callback states.

## 6. `ObjectStorage`

**Port and caller:** `packages/application/src/custom-work.ts`

**Demo adapter:** `packages/application/src/custom-simulators.ts`

**Executable example:** `packages/database/src/custom-work.integration.test.ts`

```ts
putFixture(input: { key: string; mediaType: string }): Promise<{
  key: string;
  url: string;
  checksum: string;
}>
url(key: string): string
```

Object writes occur before the related database transaction. A database failure
can therefore leave an unreferenced object; a real adapter needs lifecycle or
garbage-collection handling. `url(key)` must return a stable application-facing
reference and must not expose provider credentials.

The local adapter stores no binary content. It maps keys to encoded
`local-object://` URLs and returns `fixture-<key-length>` in the `checksum` field.
That value is a deterministic fixture marker, not a cryptographic checksum, and
must not be used for integrity or deduplication. A real adapter should return a
content digest such as SHA-256 and validate `mediaType`, size, and allowed keys.

## 7. `LogisticsGateway`

**Port and caller:** `packages/application/src/custom-work.ts`

**Demo adapter:** `packages/application/src/custom-simulators.ts`

**Executable example:** `packages/database/src/custom-work.integration.test.ts`

```ts
tracking(input: {
  carrier: string;
  trackingNumber: string;
  callbackKey: string;
}): Promise<readonly Record<string, unknown>[]>
```

For shipping delivery, the application calls the gateway before the transaction
that snapshots events and moves the custom order to `delivered`. Pickup bypasses
the gateway and creates a local `picked_up` event. Repeated callback keys must
converge without creating duplicate delivery progress.

The local adapter accepts fixture metadata and always returns the same shipped
and delivered events at fixed timestamps. It does not validate carrier/tracking
ownership, callback signatures, event order, or provider delivery status.

A real adapter must normalize provider events, reject invalid signatures, retain
the original provider event identity, tolerate duplicate or out-of-order events,
and only produce an application delivery transition for a terminal delivered
state.

## 8. Notification gateway and transactional outbox

**Port and caller:** `packages/application/src/custom-work.ts`

**Demo adapter:** `packages/application/src/custom-simulators.ts`

**Durable records:** `outbox_events` written by SQLite repositories

```ts
send(input: {
  aggregateId: string;
  event: string;
  businessKey: string;
}): Promise<void>
```

Checkpoint 6 keeps the legacy `MessageGateway` call for compatibility and adds
the provider-neutral `NotificationEventPublisher`, `NotificationStore`, and
`NotificationMessageGateway` contracts in
`packages/application/src/notifications.ts`.

Business transactions write durable events. Workers claim eligible events using
`lease_owner` and `lease_expires_at`, increment attempts, and reclaim expired
leases. Successful mini-program inbox and WeChat simulator deliveries use unique
database keys. Transient failures retain `last_error`, apply bounded exponential
backoff, and become dead letters after five attempts.

`DemoWechatMessageGateway` returns
`demo-wechat:<event-id>:wechat`, caches each idempotency key in memory, performs no
network request, and can inject a deterministic number of transient failures in
tests. Provider acceptance is still simulated; process restart clears the
gateway cache, while the database delivery and outbox keys remain durable.

The system/marketing decision occurs before message materialization. System
messages are mandatory. Opted-out marketing events are acknowledged without an
inbox or provider delivery. Seven-day expiry scanning is deterministic and
deduplicated by member/resource/expiry business keys.

The old Checkpoint 4 mechanisms were:

1. business transactions write durable, idempotent rows to `outbox_events`;
2. after custom-work payment commits, `MessageGateway.send` synchronously records
   one `custom.paid` fixture delivery attempt.

New notification work uses the durable worker rather than adding synchronous
gateway calls. A real adapter must add provider authentication, request signing,
timeouts, provider response retention, monitoring and reconciliation. The local
simulator does not establish WeChat platform conformance or delivery SLAs.

## 9. `PayoutGateway`

**Port, caller, and demo adapter:** `packages/application/src/checkpoint5.ts`

**Executable example:** `packages/database/src/checkpoint5.integration.test.ts`

```ts
request(input: {
  memberId: string;
  amountMinor: number;
  channel: 'wechat' | 'alipay';
  account: string;
  idempotencyKey: string;
  now: string;
}): Promise<{
  providerRequestId: string;
  status: 'succeeded';
  availableAt: string;
}>
```

The application rejects amounts below 1000 fen. The demo gateway derives a
stable provider ID from the idempotency key and returns `now + 1 day`; it makes
no provider request. After that result, the SQLite adapter atomically debits the
balance, appends an immutable ledger row, and writes the withdrawal request. A
real adapter needs durable provider replay, request fingerprint validation,
asynchronous result reconciliation, signed callbacks, and redacted account
logging. Split settlement is represented by the local consignment commission
calculation; no separate provider split call is made.

## 10. Adding or replacing an adapter

Before wiring a real provider:

1. record the chosen provider and official protocol reference;
2. confirm request/response mapping and stable provider identifiers;
3. define timeout, retry, reconciliation, and callback-verification behavior;
4. add provider-independent contract tests against the application port;
5. run the same tests against the local and real adapters where practical;
6. add configuration with an explicit local/demo versus real-provider selector;
7. keep credentials outside the repository and redact sensitive logs;
8. update this inventory, `docs/Architect.md`, and the access plan.

Do not implement `NavigationGateway` or `InventorySyncGateway` from the planned
table alone. Define their ports and behavioral contracts with the checkpoint that
first introduces their use cases.
