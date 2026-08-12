import type { Kysely } from 'kysely';
import { sql } from 'kysely';

const statements = [
  `create table consignment_policies (
    store_id text primary key references stores(id) on delete restrict,
    commission_bps integer not null check(commission_bps between 500 and 2000),
    duration_days integer not null check(duration_days between 1 and 365),
    renewal_days integer not null check(renewal_days between 1 and 365),
    renewal_fee_minor integer not null check(renewal_fee_minor >= 0),
    overdue_fee_daily_minor integer not null check(overdue_fee_daily_minor >= 0),
    updated_at text not null
  ) strict`,
  `create table consignments (
    id text primary key, consignment_number text not null unique,
    member_id text not null references members(id) on delete restrict,
    store_id text not null references stores(id) on delete restrict,
    source_custom_order_id text unique references custom_orders(id) on delete restrict,
    item_snapshot_json text not null check(json_valid(item_snapshot_json)),
    asking_price_minor integer not null check(asking_price_minor > 0),
    commission_bps integer not null check(commission_bps between 500 and 2000),
    status text not null check(status in ('pending_review','listed','sold','return_requested','returned','expired','rejected')),
    review_note text, reviewed_by text references staff_accounts(id) on delete restrict,
    reviewed_at text, listed_at text, expires_at text, sold_at text, returned_at text,
    version integer not null default 0 check(version >= 0), idempotency_key text not null unique,
    created_at text not null, updated_at text not null
  ) strict`,
  `create index consignments_member_status_idx on consignments(member_id,status,created_at)`,
  `create table consignment_history (
    id text primary key, consignment_id text not null references consignments(id) on delete restrict,
    from_status text, to_status text not null, action text not null, note text not null,
    fee_minor integer not null default 0 check(fee_minor >= 0), actor_type text not null,
    business_key text not null unique, created_at text not null
  ) strict`,
  `create table consignment_settlements (
    id text primary key, consignment_id text not null unique references consignments(id) on delete restrict,
    sale_amount_minor integer not null check(sale_amount_minor > 0), commission_bps integer not null,
    commission_minor integer not null check(commission_minor >= 0), net_minor integer not null check(net_minor > 0),
    status text not null check(status in ('settled')), business_key text not null unique, settled_at text not null
  ) strict`,
  `create table withdrawal_requests (
    id text primary key, withdrawal_number text not null unique,
    member_id text not null references members(id) on delete restrict,
    amount_minor integer not null check(amount_minor >= 1000), channel text not null check(channel in ('wechat','alipay')),
    account_snapshot text not null, status text not null check(status in ('processing','succeeded','failed')),
    provider_request_id text, provider_available_at text, idempotency_key text not null unique,
    created_at text not null, updated_at text not null
  ) strict`,
  `create table storage_policies (
    store_id text primary key references stores(id) on delete restrict,
    daily_fee_minor integer not null check(daily_fee_minor >= 0), renewal_fee_minor integer not null check(renewal_fee_minor >= 0),
    overdue_daily_fee_minor integer not null check(overdue_daily_fee_minor >= 0), overdue_grace_days integer not null default 7 check(overdue_grace_days between 1 and 30),
    updated_at text not null
  ) strict`,
  `create table storages (
    id text primary key, storage_number text not null unique,
    member_id text not null references members(id) on delete restrict,
    store_id text not null references stores(id) on delete restrict,
    source_custom_order_id text unique references custom_orders(id) on delete restrict,
    item_snapshot_json text not null check(json_valid(item_snapshot_json)), requested_days integer not null check(requested_days between 1 and 365),
    fee_minor integer not null check(fee_minor >= 0), status text not null check(status in ('pending_review','stored','overdue','pickup_pending','picked_up','rejected','disposed')),
    credential_number text unique, review_note text, reviewed_by text references staff_accounts(id) on delete restrict,
    reviewed_at text, starts_at text, expires_at text, picked_up_at text,
    version integer not null default 0 check(version >= 0), idempotency_key text not null unique,
    created_at text not null, updated_at text not null
  ) strict`,
  `create index storages_member_status_idx on storages(member_id,status,created_at)`,
  `create table storage_renewals (
    id text primary key, storage_id text not null references storages(id) on delete restrict,
    days integer not null check(days between 1 and 365), fee_minor integer not null check(fee_minor >= 0),
    previous_expires_at text not null, new_expires_at text not null, business_key text not null unique, created_at text not null
  ) strict`,
  `create table storage_history (
    id text primary key, storage_id text not null references storages(id) on delete restrict,
    from_status text, to_status text not null, action text not null, note text not null,
    fee_minor integer not null default 0 check(fee_minor >= 0), actor_type text not null,
    business_key text not null unique, created_at text not null
  ) strict`,
  `create table staff_permissions (
    staff_id text not null references staff_accounts(id) on delete restrict,
    permission text not null check(permission in ('consignment_review','storage_review','verification_execute','verification_export')),
    created_at text not null, primary key(staff_id,permission)
  ) strict`,
  `create table verification_tokens (
    id text primary key, token_hash text not null unique, token_hint text not null,
    target_type text not null check(target_type in ('order_pickup','consignment_return','storage_pickup','coupon','custom_delivery')),
    target_id text not null, member_id text not null references members(id) on delete restrict,
    store_id text not null references stores(id) on delete restrict,
    status text not null check(status in ('active','consumed','expired','revoked')),
    idempotency_key text not null unique, expires_at text not null, consumed_at text,
    created_at text not null, updated_at text not null
  ) strict`,
  `create index verification_tokens_target_idx on verification_tokens(target_type,target_id,status)`,
  `create table verification_logs (
    id text primary key, token_id text references verification_tokens(id) on delete restrict,
    token_hint text not null, target_type text, target_id text, store_id text not null references stores(id) on delete restrict,
    verifier_id text not null references staff_accounts(id) on delete restrict,
    result text not null check(result in ('success','failed')), failure_reason text,
    amount_minor integer not null default 0 check(amount_minor >= 0), member_id text references members(id) on delete restrict,
    request_key text not null unique, created_at text not null
  ) strict`,
  `create index verification_logs_filter_idx on verification_logs(created_at,target_type,result,store_id)`,
] as const;

export async function up(db: Kysely<unknown>): Promise<void> { for (const statement of statements) await sql.raw(statement).execute(db); }
export async function down(db: Kysely<unknown>): Promise<void> { for (const table of ['verification_logs','verification_tokens','staff_permissions','storage_history','storage_renewals','storages','storage_policies','withdrawal_requests','consignment_settlements','consignment_history','consignments','consignment_policies']) await sql.raw(`drop table if exists ${table}`).execute(db); }
