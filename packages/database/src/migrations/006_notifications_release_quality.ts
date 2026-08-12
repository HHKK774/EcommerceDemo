import { sql, type Kysely } from 'kysely';

const statements = [
  `alter table outbox_events add column lease_owner text`,
  `alter table outbox_events add column lease_expires_at text`,
  `alter table outbox_events add column max_attempts integer not null default 5 check(max_attempts > 0)`,
  `alter table outbox_events add column dead_lettered_at text`,
  `create index outbox_claim_idx on outbox_events(available_at, lease_expires_at, occurred_at) where published_at is null and dead_lettered_at is null`,
  `create table notification_preferences (
    member_id text primary key references members(id) on delete restrict,
    marketing_enabled integer not null default 1 check(marketing_enabled in (0,1)),
    updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  ) strict`,
  `create table notifications (
    id text primary key, member_id text not null references members(id) on delete restrict,
    category text not null check(category in ('system','marketing')),
    type text not null, title text not null, body text not null,
    link text, image_urls_json text not null default '[]' check(json_valid(image_urls_json)),
    source_event_id text not null references outbox_events(id) on delete restrict,
    business_key text not null unique, read_at text,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  ) strict`,
  `create index notifications_member_time_idx on notifications(member_id, created_at desc, id)`,
  `create index notifications_member_unread_idx on notifications(member_id, read_at) where read_at is null`,
  `create table notification_deliveries (
    id text primary key, notification_id text not null references notifications(id) on delete restrict,
    channel text not null check(channel in ('wechat_service','mini_program_inbox')),
    status text not null check(status in ('delivered','failed','suppressed')),
    provider_delivery_id text, attempt integer not null check(attempt > 0),
    error text, delivered_at text,
    idempotency_key text not null unique,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  ) strict`,
  `create index notification_deliveries_notification_idx on notification_deliveries(notification_id, channel)`,
] as const;

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const statement of statements) await sql.raw(statement).execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  for (const statement of ['drop table if exists notification_deliveries','drop table if exists notifications','drop table if exists notification_preferences','drop index if exists outbox_claim_idx']) await sql.raw(statement).execute(db);
  for(const column of ['dead_lettered_at','max_attempts','lease_expires_at','lease_owner'])await sql.raw(`alter table outbox_events drop column ${column}`).execute(db);
}
