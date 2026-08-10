# External Service Inventory

> Status: planned integration inventory. Checkpoint 1 introduced no external
> service ports or simulators; they are added with the checkpoints that need them.

External systems will be isolated behind application ports. Until a real service
is configured, the local demo will use deterministic simulators and record calls
for inspection.

| Capability | Planned port | Local simulator behavior |
|---|---|---|
| WeChat sign-in | `AuthGateway` | Accepts a fixture code and returns a stable fixture OpenID/profile |
| SMS verification | `SmsGateway` | Stores a five-minute code in the local database and writes delivery to logs |
| WeChat/Alipay payment | `PaymentGateway` | Creates a local payment session and exposes explicit success/failure callbacks |
| Refund | `PaymentGateway` | Creates an idempotent simulated refund against a successful payment |
| Logistics | `LogisticsGateway` | Returns seeded tracking events for a fixture tracking number |
| WeChat notification | `MessageGateway` | Records delivery attempts and marks them delivered unless failure is requested |
| Image storage | `ObjectStorage` | Stores development uploads under a local data directory |
| Map navigation | `NavigationGateway` | Returns a deterministic browser URL for seeded store coordinates |
| Offline inventory | `InventorySyncGateway` | Imports versioned fixture stock updates with idempotency keys |

Simulator configuration must be visibly labeled as local/demo configuration.
Business use cases will depend only on ports so production adapters can be
introduced without changing domain behavior.
