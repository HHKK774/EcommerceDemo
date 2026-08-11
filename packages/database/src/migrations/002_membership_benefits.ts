import { sql, type Kysely } from 'kysely';

const statements = [
  `alter table member_levels add column recharge_threshold_minor integer not null default 0 check(recharge_threshold_minor >= 0)`,
  `alter table member_levels add column spend_threshold_minor integer not null default 0 check(spend_threshold_minor >= 0)`,
  `alter table member_levels add column point_multiplier_bps integer not null default 10000 check(point_multiplier_bps between 10000 and 50000)`,
  `alter table members add column cumulative_recharge_minor integer not null default 0 check(cumulative_recharge_minor >= 0)`,
  `alter table members add column cumulative_spend_minor integer not null default 0 check(cumulative_spend_minor >= 0)`,
  `create table balance_accounts (
    member_id text primary key references members(id) on delete restrict,
    balance_minor integer not null default 0 check(balance_minor >= 0), version integer not null default 0 check(version >= 0),
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  ) strict`,
  `create table balance_ledger (
    id text primary key, member_id text not null references balance_accounts(member_id) on delete restrict,
    amount_minor integer not null check(amount_minor <> 0), balance_after_minor integer not null check(balance_after_minor >= 0),
    type text not null check(type in ('recharge','point_redemption','purchase','refund','adjustment')),
    reference_type text not null, reference_id text not null, business_key text not null unique,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  ) strict`,
  `create index balance_ledger_member_time_idx on balance_ledger(member_id, created_at desc)`,
  `create table point_accounts (
    member_id text primary key references members(id) on delete restrict,
    balance integer not null default 0 check(balance >= 0), version integer not null default 0 check(version >= 0),
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  ) strict`,
  `create table point_ledger (
    id text primary key, member_id text not null references point_accounts(member_id) on delete restrict,
    points integer not null check(points <> 0), balance_after integer not null check(balance_after >= 0),
    remaining_points integer not null default 0 check(remaining_points >= 0),
    type text not null check(type in ('recharge_earn','purchase_earn','redemption','expiry','adjustment')),
    reference_type text not null, reference_id text not null, business_key text not null unique, expires_at text,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    check(points > 0 or remaining_points = 0), check(points < 0 or remaining_points <= points)
  ) strict`,
  `create index point_ledger_member_expiry_idx on point_ledger(member_id, expires_at, created_at)`,
  `create table recharge_orders (
    id text primary key, recharge_number text not null unique, member_id text not null references members(id) on delete restrict,
    amount_minor integer not null check(amount_minor >= 100), paid_minor integer not null check(paid_minor >= 0),
    provider text not null check(provider in ('wechat','alipay','demo')), provider_payment_id text,
    status text not null check(status in ('pending','succeeded','cancelled')),
    idempotency_key text not null unique, callback_key text unique, expires_at text not null, paid_at text,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    unique(provider, provider_payment_id), check(status <> 'succeeded' or paid_at is not null)
  ) strict`,
  `create index recharge_orders_member_time_idx on recharge_orders(member_id, created_at desc)`,
  `create table coupon_definitions (
    id text primary key, code text not null unique, name text not null,
    amount_minor integer not null check(amount_minor > 0), minimum_spend_minor integer not null default 0 check(minimum_spend_minor >= 0),
    minimum_level_rank integer not null default 0 check(minimum_level_rank >= 0), validity_days integer not null check(validity_days > 0),
    status text not null check(status in ('active','archived')),
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  ) strict`,
  `create table member_coupons (
    id text primary key, definition_id text not null references coupon_definitions(id) on delete restrict,
    member_id text not null references members(id) on delete restrict,
    status text not null check(status in ('available','reserved','used','expired')),
    issued_by text not null, issue_business_key text not null unique, valid_from text not null, expires_at text not null,
    reserved_order_id text references orders(id) on delete restrict, used_order_id text references orders(id) on delete restrict, used_at text,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    check((status = 'reserved') = (reserved_order_id is not null)),
    check((status = 'used') = (used_order_id is not null and used_at is not null))
  ) strict`,
  `create index member_coupons_member_status_expiry_idx on member_coupons(member_id, status, expires_at)`,
  `create table order_adjustments (
    id text primary key, order_id text not null references orders(id) on delete restrict,
    type text not null check(type in ('member_discount','coupon')), amount_minor integer not null check(amount_minor > 0),
    source_id text, label text not null, business_key text not null unique,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  ) strict`,
  `create index order_adjustments_order_idx on order_adjustments(order_id)`,
] as const;

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const statement of statements) await sql.raw(statement).execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  for (const table of ['order_adjustments','member_coupons','coupon_definitions','recharge_orders','point_ledger','point_accounts','balance_ledger','balance_accounts']) {
    await sql.raw(`drop table if exists ${table}`).execute(db);
  }
}
