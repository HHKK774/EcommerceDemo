# External Service Inventory

> Status: integration inventory. Checkpoint 3 implements local identity and
> payment simulators; remaining integrations are planned for later checkpoints.

External systems will be isolated behind application ports. Until a real service
is configured, the local demo will use deterministic simulators and record calls
for inspection.

| Capability | Planned port | Local simulator behavior |
|---|---|---|
| WeChat sign-in | `AuthGateway` | **Implemented:** accepts `demo-*` fixture codes and returns a stable fixture OpenID; no network request |
| SMS verification | `AuthGateway` / future `SmsGateway` | **Identity simulation implemented:** accepts the fixed local code `123456` and binds the supplied fixture phone; delivery and five-minute challenge persistence remain a production-adapter concern |
| WeChat/Alipay payment | `PaymentGateway` | **Implemented for local demo:** `DemoPaymentGateway.confirmSuccess` returns a deterministic provider payment ID per idempotency key and records first-time calls in memory; the API exposes an explicit success action |
| Refund | `PaymentGateway` | Creates an idempotent simulated refund against a successful payment |
| Logistics | `LogisticsGateway` | Returns seeded tracking events for a fixture tracking number |
| WeChat notification | `MessageGateway` | Records delivery attempts and marks them delivered unless failure is requested |
| Image storage | `ObjectStorage` | Stores development uploads under a local data directory |
| Map navigation | `NavigationGateway` | Returns a deterministic browser URL for seeded store coordinates |
| Offline inventory | `InventorySyncGateway` | Imports versioned fixture stock updates with idempotency keys |

Simulator configuration must be visibly labeled as local/demo configuration.
Business use cases will depend only on ports so production adapters can be
introduced without changing domain behavior.

## Implemented simulator notes

`DemoPaymentGateway` is intentionally local/demo-only. It performs no network
request and stores no credentials. Repeating a callback idempotency key returns
the same provider payment ID. The application then atomically marks the payment
successful, transitions the order, consumes reserved stock, and emits an outbox
event. A future WeChat or Alipay adapter must preserve this contract and pass
verified provider callbacks into the same application use case.

`DemoAuthGateway` is also local/demo-only. It maps deterministic fixture input
to provider subjects and stores only the resulting `auth_identities` binding.
The simulator carries no platform secret, sends no SMS, and performs no WeChat
request. A future adapter must verify the external challenge before invoking
the same identity-binding use case.
