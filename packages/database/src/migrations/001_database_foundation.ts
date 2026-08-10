import { sql, type Kysely } from 'kysely';

const statements = [
  `create table member_levels (
    id text primary key, code text not null unique, name text not null,
    rank integer not null unique check(rank >= 0),
    discount_bps integer not null default 10000 check(discount_bps between 0 and 10000),
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  ) strict`,
  `create table members (
    id text primary key, member_number text not null unique, nickname text not null,
    avatar_url text, level_id text not null references member_levels(id) on update cascade,
    status text not null default 'active' check(status in ('active','locked','anonymized')),
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  ) strict`,
  `create index members_level_status_idx on members(level_id, status)`,
  `create table auth_identities (
    id text primary key, member_id text not null references members(id) on delete cascade,
    provider text not null check(provider in ('phone','wechat','demo')),
    provider_subject text not null, verified_at text,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    unique(provider, provider_subject)
  ) strict`,
  `create index auth_identities_member_idx on auth_identities(member_id)`,
  `create table stores (
    id text primary key, code text not null unique, name text not null,
    status text not null default 'active' check(status in ('active','inactive')),
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  ) strict`,
  `create table categories (
    id text primary key, parent_id text references categories(id) on delete restrict,
    slug text not null unique, name text not null, sort_order integer not null default 0,
    status text not null default 'active' check(status in ('active','archived')),
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    check(parent_id is null or parent_id <> id)
  ) strict`,
  `create index categories_parent_sort_idx on categories(parent_id, sort_order)`,
  `create table products (
    id text primary key, category_id text not null references categories(id) on delete restrict,
    slug text not null unique, name text not null, description text not null default '',
    status text not null default 'draft' check(status in ('draft','published','archived')),
    published_at text,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    check(status <> 'published' or published_at is not null)
  ) strict`,
  `create index products_category_status_idx on products(category_id, status)`,
  `create table product_variants (
    id text primary key, product_id text not null references products(id) on delete restrict,
    sku text not null unique, name text not null,
    price_minor integer not null check(price_minor >= 0),
    compare_at_minor integer check(compare_at_minor is null or compare_at_minor >= price_minor),
    status text not null default 'active' check(status in ('active','archived')),
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  ) strict`,
  `create index product_variants_product_status_idx on product_variants(product_id, status)`,
  `create table inventories (
    store_id text not null references stores(id) on delete restrict,
    variant_id text not null references product_variants(id) on delete restrict,
    on_hand integer not null default 0 check(on_hand >= 0),
    reserved integer not null default 0 check(reserved >= 0 and reserved <= on_hand),
    version integer not null default 0 check(version >= 0),
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    primary key(store_id, variant_id)
  ) strict`,
  `create index inventories_variant_available_idx on inventories(variant_id, on_hand, reserved)`,
  `create table inventory_movements (
    id text primary key, store_id text not null, variant_id text not null,
    on_hand_delta integer not null, reserved_delta integer not null,
    reason text not null, business_key text not null unique,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    foreign key(store_id, variant_id) references inventories(store_id, variant_id) on delete restrict,
    check(on_hand_delta <> 0 or reserved_delta <> 0)
  ) strict`,
  `create index inventory_movements_inventory_time_idx on inventory_movements(store_id, variant_id, created_at)`,
  `create table carts (
    id text primary key, member_id text not null references members(id) on delete restrict,
    status text not null default 'active' check(status in ('active','converted','abandoned')),
    currency text not null default 'CNY' check(length(currency) = 3),
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  ) strict`,
  `create unique index carts_one_active_per_member_idx on carts(member_id) where status = 'active'`,
  `create table cart_items (
    id text primary key, cart_id text not null references carts(id) on delete cascade,
    variant_id text not null references product_variants(id) on delete restrict,
    quantity integer not null check(quantity > 0 and quantity <= 999),
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    unique(cart_id, variant_id)
  ) strict`,
  `create index cart_items_variant_idx on cart_items(variant_id)`,
  `create table orders (
    id text primary key, order_number text not null unique,
    member_id text not null references members(id) on delete restrict,
    store_id text not null references stores(id) on delete restrict,
    cart_id text references carts(id) on delete set null,
    type text not null default 'retail' check(type in ('retail','custom','consignment','storage')),
    status text not null check(status in ('pending_payment','paid','fulfilling','ready','completed','cancelled','refunded')),
    currency text not null default 'CNY' check(length(currency) = 3),
    subtotal_minor integer not null check(subtotal_minor >= 0),
    discount_minor integer not null default 0 check(discount_minor >= 0),
    total_minor integer not null check(total_minor >= 0 and total_minor = subtotal_minor - discount_minor),
    shipping_address_json text check(shipping_address_json is null or json_valid(shipping_address_json)),
    idempotency_key text not null unique, expires_at text,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  ) strict`,
  `create index orders_member_status_time_idx on orders(member_id, status, created_at desc)`,
  `create index orders_store_status_idx on orders(store_id, status)`,
  `create table order_items (
    id text primary key, order_id text not null references orders(id) on delete restrict,
    variant_id text references product_variants(id) on delete set null,
    sku_snapshot text not null, name_snapshot text not null,
    unit_price_minor integer not null check(unit_price_minor >= 0),
    quantity integer not null check(quantity > 0),
    line_total_minor integer not null check(line_total_minor = unit_price_minor * quantity),
    metadata_json text not null default '{}' check(json_valid(metadata_json)),
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    unique(order_id, id)
  ) strict`,
  `create index order_items_order_idx on order_items(order_id)`,
  `create table payments (
    id text primary key, order_id text not null references orders(id) on delete restrict,
    provider text not null check(provider in ('wechat','alipay','demo')),
    provider_payment_id text, amount_minor integer not null check(amount_minor >= 0),
    currency text not null default 'CNY' check(length(currency) = 3),
    status text not null check(status in ('pending','succeeded','failed','cancelled','refunded')),
    idempotency_key text not null unique, paid_at text,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    unique(provider, provider_payment_id),
    check(status <> 'succeeded' or paid_at is not null)
  ) strict`,
  `create index payments_order_status_idx on payments(order_id, status)`,
  `create table order_status_history (
    id text primary key, order_id text not null references orders(id) on delete restrict,
    from_status text, to_status text not null, reason text,
    actor_type text not null check(actor_type in ('member','staff','system','payment')),
    idempotency_key text not null unique,
    created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    check(from_status is null or from_status <> to_status)
  ) strict`,
  `create index order_status_history_order_time_idx on order_status_history(order_id, created_at)`,
  `create table outbox_events (
    id text primary key, aggregate_type text not null, aggregate_id text not null,
    event_type text not null, payload_json text not null check(json_valid(payload_json)),
    occurred_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    available_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    claimed_at text, published_at text, attempts integer not null default 0 check(attempts >= 0),
    idempotency_key text not null unique, last_error text
  ) strict`,
  `create index outbox_pending_idx on outbox_events(available_at, occurred_at) where published_at is null`,
] as const;

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const statement of statements) await sql.raw(statement).execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  for (const table of ['outbox_events','order_status_history','payments','order_items','orders','cart_items','carts','inventory_movements','inventories','product_variants','products','categories','stores','auth_identities','members','member_levels']) {
    await sql.raw(`drop table if exists ${table}`).execute(db);
  }
}
