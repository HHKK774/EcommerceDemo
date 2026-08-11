import type { Kysely } from 'kysely';
import { sql } from 'kysely';

const statements = [
  `create table staff_accounts (
    id text primary key, store_id text not null references stores(id) on delete restrict,
    code text not null unique, display_name text not null,
    role text not null check(role in ('manager','maker')), status text not null check(status in ('active','disabled')),
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  ) strict`,
  `create table custom_service_types (
    id text primary key, code text not null unique, name text not null, description text not null,
    requires_design_confirmation integer not null default 0 check(requires_design_confirmation in (0,1)),
    acceptance_minutes integer not null default 120 check(acceptance_minutes between 1 and 1440),
    status text not null check(status in ('active','archived')), sort_order integer not null default 0,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  ) strict`,
  `create table custom_pricing_rules (
    id text primary key, service_type_id text references custom_service_types(id) on delete restrict,
    component text not null check(component in ('base_size','difficulty','rush','packaging','design','shipping')),
    option_code text not null, label text not null, amount_minor integer not null check(amount_minor >= 0),
    status text not null check(status in ('active','archived')), effective_from text not null, effective_to text,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    unique(service_type_id, component, option_code, effective_from), check(effective_to is null or effective_to > effective_from)
  ) strict`,
  `create index custom_pricing_lookup_idx on custom_pricing_rules(service_type_id, component, option_code, status)`,
  `create unique index custom_pricing_identity_idx on custom_pricing_rules(coalesce(service_type_id,''), component, option_code, effective_from)`,
  `create table custom_orders (
    id text primary key, order_id text not null unique references orders(id) on delete restrict,
    service_type_id text not null references custom_service_types(id) on delete restrict,
    requirement_json text not null check(json_valid(requirement_json)),
    delivery_method text not null check(delivery_method in ('pickup','shipping')),
    delivery_address_json text check(delivery_address_json is null or json_valid(delivery_address_json)),
    status text not null check(status in ('pending_payment','pending_acceptance','in_production','completed','awaiting_delivery','delivered','cancelled','after_sale')),
    acceptance_deadline text, accepted_at text, completed_at text, delivered_at text,
    accepted_store_id text references stores(id) on delete restrict,
    maker_id text references staff_accounts(id) on delete restrict,
    member_discount_minor integer not null default 0 check(member_discount_minor >= 0),
    version integer not null default 0 check(version >= 0),
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  ) strict`,
  `create index custom_orders_status_deadline_idx on custom_orders(status, acceptance_deadline)`,
  `create table custom_order_options (
    id text primary key, custom_order_id text not null references custom_orders(id) on delete restrict,
    component text not null, option_code text not null, label_snapshot text not null,
    amount_minor integer not null check(amount_minor >= 0), pricing_rule_id text references custom_pricing_rules(id) on delete restrict,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')), unique(custom_order_id, component)
  ) strict`,
  `create table custom_attachments (
    id text primary key, custom_order_id text not null references custom_orders(id) on delete restrict,
    purpose text not null check(purpose in ('requirement','message','progress','quality_evidence')),
    object_key text not null unique, media_type text not null, checksum text not null, uploaded_by text not null,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  ) strict`,
  `create table custom_progress (
    id text primary key, custom_order_id text not null references custom_orders(id) on delete restrict,
    sequence_no integer not null check(sequence_no > 0),
    from_status text, to_status text not null, note text not null default '', actor_type text not null check(actor_type in ('member','staff','maker','system','payment','logistics')),
    business_key text not null unique, attachment_ids_json text not null default '[]' check(json_valid(attachment_ids_json)),
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')), unique(custom_order_id, sequence_no), check(from_status is null or from_status <> to_status)
  ) strict`,
  `create index custom_progress_order_time_idx on custom_progress(custom_order_id, created_at)`,
  `create table custom_messages (
    id text primary key, custom_order_id text not null references custom_orders(id) on delete restrict,
    sender_type text not null check(sender_type in ('member','staff','maker')), body text not null,
    attachment_ids_json text not null default '[]' check(json_valid(attachment_ids_json)), business_key text not null unique,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  ) strict`,
  `create table custom_requirement_changes (
    id text primary key, custom_order_id text not null references custom_orders(id) on delete restrict,
    proposed_requirement_json text not null check(json_valid(proposed_requirement_json)), price_delta_minor integer not null,
    status text not null check(status in ('proposed','member_confirmed','store_confirmed','applied','rejected')),
    member_confirmed_at text, store_confirmed_at text, business_key text not null unique,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  ) strict`,
  `create table custom_deliveries (
    id text primary key, custom_order_id text not null unique references custom_orders(id) on delete restrict,
    method text not null check(method in ('pickup','shipping')), carrier text, tracking_number text,
    status text not null check(status in ('pending','ready','shipped','delivered')),
    tracking_snapshot_json text not null default '[]' check(json_valid(tracking_snapshot_json)), business_key text not null unique,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    check((method='pickup' and carrier is null and tracking_number is null) or (method='shipping' and carrier is not null and tracking_number is not null))
  ) strict`,
  `create table custom_after_sales (
    id text primary key, custom_order_id text not null references custom_orders(id) on delete restrict,
    type text not null check(type in ('cancel','quality_rework','quality_refund')), status text not null check(status in ('approved','rejected','reworking','refunded')),
    reason text not null, rule_snapshot text not null, retained_fee_minor integer not null check(retained_fee_minor >= 0),
    refund_minor integer not null check(refund_minor >= 0), evidence_attachment_ids_json text not null default '[]' check(json_valid(evidence_attachment_ids_json)),
    business_key text not null unique, created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  ) strict`,
] as const;

export async function up(db: Kysely<unknown>): Promise<void> { for (const statement of statements) await sql.raw(statement).execute(db); }
export async function down(db: Kysely<unknown>): Promise<void> { for (const table of ['custom_after_sales','custom_deliveries','custom_requirement_changes','custom_messages','custom_progress','custom_attachments','custom_order_options','custom_orders','custom_pricing_rules','custom_service_types','staff_accounts']) await sql.raw(`drop table if exists ${table}`).execute(db); }
