# Domain Glossary

## Member

A customer who can purchase, recharge, earn benefits, and own business records.
A Member is distinct from the credentials used to sign in.

## Auth Identity

A sign-in identity bound to a Member, such as a phone number or WeChat OpenID.
One Member may have multiple Auth Identities.

## Phone Verification Challenge

A durable, expiring, single-use proof that a verification code was delivered
for one exact phone and purpose. Challenge lifecycle and verification belong to
the application/database; the SMS gateway only delivers the code.

## Member Level

The current tier assigned to a Member according to configurable qualification
rules. A level determines benefits but does not represent an account balance.

## Benefit Policy

The configurable discount, point multiplier, and recharge/spend thresholds of
a Member Level. An Order copies applied benefits into immutable Adjustments.

## Balance Account

A Member's cached integer-fen balance. Every recharge, redemption credit, order
debit, refund, or correction has one immutable Balance Ledger entry with a
unique business key.

## Point Batch

A positive Point Ledger entry with its own remaining quantity and expiry time.
Redemption consumes the earliest-expiring batches first; expiry creates a
separate negative entry.

## Recharge Order

An expiring payment intent that credits the Balance Account and awards points
only after one idempotent provider callback succeeds.

## Member Coupon

One issued instance of a Coupon Definition. Checkout reserves it for one Order;
payment consumes it, while cancellation or timeout releases it.

## Product

A customer-visible goods or service definition. A Product may have multiple
Variants.

## Product Variant (SKU)

A purchasable specification of a Product with its own price and inventory
identity.

## Inventory Reservation

Stock temporarily held for an unpaid Order. It is consumed by successful payment
or released by cancellation or payment timeout.

## Order

The commercial transaction created by one checkout. It owns immutable item and
price snapshots and progresses through controlled status transitions.

## Pending Payment

An Order state entered by checkout. Its stock is reserved until simulated or
provider-confirmed payment succeeds, the Member cancels, or the 15-minute
payment deadline expires.

## Payment Callback Key

The caller-provided idempotency key for one payment outcome. Reusing it returns
the existing outcome and must not consume inventory or advance an Order twice.

## Custom Order

The custom bead-art details attached to an Order, including requirements,
pricing options, acceptance, production progress, and customer communication.
It is not a separate commercial order system.

## Custom Service Type

A configurable offer for custom work. Its active Pricing Rules define selectable
size, difficulty, rush, packaging, design, and delivery charges.

## Custom Price Snapshot

The immutable set of selected pricing components copied onto a Custom Order at
quote time. Later configuration changes do not rewrite an existing quote.

## Custom Progress Entry

An immutable, per-order sequenced record of a Custom Order transition, actor,
note, attachments, and idempotency key. The cached current state and the next
Progress Entry change in one transaction.

## Requirement Change

A proposed replacement requirement and frozen price delta. It is applied only
after both the Member and Store confirm it; the record remains in the audit trail.

## Custom Delivery

The pickup or shipping handoff attached to a Custom Order. Shipping retains the
carrier, tracking number, and latest simulator event snapshot.

## Custom After-Sale

An auditable custom-work cancellation, quality rework, or quality refund. It
freezes the applicable rule, retained service fee, refund, and evidence list.

## Consignment

A Member's request for a Store to sell a completed item. It tracks review,
listing, 90-day expiry, renewal, sale, a frozen 5%-20% commission, balance
settlement, and verified return. It may copy an immutable Completed Custom Order
snapshot instead of asking the Member to enter the item again.

## Consignment Settlement

The immutable sale calculation containing gross amount, commission policy and
amount, and net member proceeds. It credits the Balance Account and Balance
Ledger in the same transaction as the Consignment sale transition.

## Withdrawal Request

An auditable request to move at least 1000 fen from a Member's Balance Account to
a frozen WeChat or Alipay account snapshot. The local payout result is
deterministic and reports a T+1 availability time.

## Storage

A Member's request for a Store to retain a completed item for a defined period.
It tracks review, credential, frozen fee, expiry, renewal, verified pickup, and
the seven-day overdue grace period. A completed Custom Order can supply its item
snapshot. Generating the short-lived pickup token is the Member's only pickup
action and does not mutate the Storage aggregate. A Store verifier uses the
single token input to preview the matched receipt, then confirms the handoff.
The Storage remains Stored or Overdue in `pending_member` handoff state until
the Member confirms receipt; only that final confirmation makes it Picked Up.

## Storage Credential

The stable human-readable credential issued when a Storage application is
approved. The credential identifies the stored item; a separate short-lived
Verification Token authorizes an actual pickup.

## Ledger Entry

An immutable balance, point, or inventory change with a reason and business
reference. Corrections are new reversing entries rather than edits.

## Adjustment

An explicit component that changes an Order amount, such as a coupon, point
redemption, or membership discount.

## Verification Token

A unique, expiring, single-use credential authorizing pickup, coupon use, custom
work delivery, or consignment/storage retrieval. It is store- and type-bound,
valid for 15 minutes, and consumed atomically with the target transition and
Verification Log.

## Verification Log

An immutable success or failure audit row containing time, target type and ID,
store, verifier, member, amount, and failure reason. The query filters and CSV
export read this same record set.

## Notification

A message addressed to a Member. System notifications are mandatory; marketing
delivery respects the Member's preference.

## Notification Event

A provider-neutral, idempotent fact written to the Transactional Outbox in the
same transaction as its business change. Future contexts publish this contract
without depending on inbox tables or message-provider details.

## Transactional Outbox Claim

A bounded worker lease on an unpublished Notification Event. The lease has an
owner and expiry, increments the attempt count, and may be reclaimed after
expiry. Success publishes once; bounded failures retain the last error and move
the event to dead-letter state.

## Member Inbox

The durable in-app view of delivered notifications, including unread/read state,
category, optional link, and progress-image references. Refreshing the browser
re-queries this SQLite state.

## Notification Preference

A Member setting controlling marketing messages only. System messages remain
mandatory and are materialized regardless of this setting.
