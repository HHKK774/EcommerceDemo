# Domain Glossary

## Member

A customer who can purchase, recharge, earn benefits, and own business records.
A Member is distinct from the credentials used to sign in.

## Auth Identity

A sign-in identity bound to a Member, such as a phone number or WeChat OpenID.
One Member may have multiple Auth Identities.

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

## Consignment

A Member's request for a Store to sell a completed item. It tracks review,
listing, sale, commission, settlement, and return.

## Storage

A Member's request for a Store to retain a completed item for a defined period.
It tracks review, credential, expiry, renewal, pickup, and overdue handling.

## Ledger Entry

An immutable balance, point, or inventory change with a reason and business
reference. Corrections are new reversing entries rather than edits.

## Adjustment

An explicit component that changes an Order amount, such as a coupon, point
redemption, or membership discount.

## Verification Token

A unique, expiring, single-use credential authorizing pickup, coupon use, custom
work delivery, or consignment/storage retrieval.

## Notification

A message addressed to a Member. System notifications are mandatory; marketing
delivery respects the Member's preference.
