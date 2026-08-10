import type { ColumnType, Generated } from 'kysely';

export type Timestamp = ColumnType<string, string | undefined, string>;

interface AuditColumns {
  created_at: Generated<string>;
  updated_at: Generated<string>;
}

export interface Database {
  member_levels: AuditColumns & { id: string; code: string; name: string; rank: number; discount_bps: number };
  members: AuditColumns & { id: string; member_number: string; nickname: string; avatar_url: string | null; level_id: string; status: string };
  auth_identities: AuditColumns & { id: string; member_id: string; provider: string; provider_subject: string; verified_at: string | null };
  stores: AuditColumns & { id: string; code: string; name: string; status: string };
  categories: AuditColumns & { id: string; parent_id: string | null; slug: string; name: string; sort_order: number; status: string };
  products: AuditColumns & { id: string; category_id: string; slug: string; name: string; description: string; status: string; published_at: string | null };
  product_variants: AuditColumns & { id: string; product_id: string; sku: string; name: string; price_minor: number; compare_at_minor: number | null; status: string };
  inventories: AuditColumns & { store_id: string; variant_id: string; on_hand: number; reserved: number; version: number };
  inventory_movements: { id: string; store_id: string; variant_id: string; on_hand_delta: number; reserved_delta: number; reason: string; business_key: string; created_at: Generated<string> };
  carts: AuditColumns & { id: string; member_id: string; status: string; currency: string };
  cart_items: AuditColumns & { id: string; cart_id: string; variant_id: string; quantity: number };
  orders: AuditColumns & { id: string; order_number: string; member_id: string; store_id: string; cart_id: string | null; type: string; status: string; currency: string; subtotal_minor: number; discount_minor: number; total_minor: number; shipping_address_json: string | null; idempotency_key: string; expires_at: string | null };
  order_items: { id: string; order_id: string; variant_id: string | null; sku_snapshot: string; name_snapshot: string; unit_price_minor: number; quantity: number; line_total_minor: number; metadata_json: string; created_at: Generated<string> };
  payments: AuditColumns & { id: string; order_id: string; provider: string; provider_payment_id: string | null; amount_minor: number; currency: string; status: string; idempotency_key: string; paid_at: string | null };
  order_status_history: { id: string; order_id: string; from_status: string | null; to_status: string; reason: string | null; actor_type: string; idempotency_key: string; created_at: Generated<string> };
  outbox_events: { id: string; aggregate_type: string; aggregate_id: string; event_type: string; payload_json: string; occurred_at: Generated<string>; available_at: Generated<string>; claimed_at: string | null; published_at: string | null; attempts: number; idempotency_key: string; last_error: string | null };
}
