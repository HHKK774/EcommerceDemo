import type { ColumnType, Generated } from 'kysely';

export type Timestamp = ColumnType<string, string | undefined, string>;

interface AuditColumns {
  created_at: Generated<string>;
  updated_at: Generated<string>;
}

export interface Database {
  member_levels: AuditColumns & { id: string; code: string; name: string; rank: number; discount_bps: number; recharge_threshold_minor: number; spend_threshold_minor: number; point_multiplier_bps: number };
  members: AuditColumns & { id: string; member_number: string; nickname: string; avatar_url: string | null; level_id: string; status: string; cumulative_recharge_minor: number; cumulative_spend_minor: number };
  auth_identities: AuditColumns & { id: string; member_id: string; provider: string; provider_subject: string; verified_at: string | null };
  phone_verification_challenges: AuditColumns & { id:string;phone:string;purpose:string;code_hash:string;status:string;delivery_id:string|null;failed_attempts:number;expires_at:string;consumed_at:string|null };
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
  outbox_events: { id: string; aggregate_type: string; aggregate_id: string; event_type: string; payload_json: string; occurred_at: Generated<string>; available_at: Generated<string>; claimed_at: string | null; published_at: string | null; attempts: number; idempotency_key: string; last_error: string | null; lease_owner:Generated<string|null>;lease_expires_at:Generated<string|null>;max_attempts:Generated<number>;dead_lettered_at:Generated<string|null> };
  notification_preferences:{member_id:string;marketing_enabled:number;updated_at:Generated<string>};
  notifications:{id:string;member_id:string;category:string;type:string;title:string;body:string;link:string|null;image_urls_json:string;source_event_id:string;business_key:string;read_at:string|null;created_at:Generated<string>};
  notification_deliveries:{id:string;notification_id:string;channel:string;status:string;provider_delivery_id:string|null;attempt:number;error:string|null;delivered_at:string|null;idempotency_key:string;created_at:Generated<string>};
  balance_accounts: AuditColumns & { member_id: string; balance_minor: number; version: number };
  balance_ledger: { id: string; member_id: string; amount_minor: number; balance_after_minor: number; type: string; reference_type: string; reference_id: string; business_key: string; created_at: Generated<string> };
  point_accounts: AuditColumns & { member_id: string; balance: number; version: number };
  point_ledger: { id: string; member_id: string; points: number; balance_after: number; remaining_points: number; type: string; reference_type: string; reference_id: string; business_key: string; expires_at: string | null; created_at: Generated<string> };
  recharge_orders: AuditColumns & { id: string; recharge_number: string; member_id: string; amount_minor: number; paid_minor: number; provider: string; provider_payment_id: string | null; status: string; idempotency_key: string; callback_key: string | null; expires_at: string; paid_at: string | null };
  coupon_definitions: AuditColumns & { id: string; code: string; name: string; amount_minor: number; minimum_spend_minor: number; minimum_level_rank: number; validity_days: number; status: string };
  member_coupons: AuditColumns & { id: string; definition_id: string; member_id: string; status: string; issued_by: string; issue_business_key: string; valid_from: string; expires_at: string; reserved_order_id: string | null; used_order_id: string | null; used_at: string | null };
  order_adjustments: { id: string; order_id: string; type: string; amount_minor: number; source_id: string | null; label: string; business_key: string; created_at: Generated<string> };
  staff_accounts: AuditColumns & { id: string; store_id: string; code: string; display_name: string; role: string; status: string };
  custom_service_types: AuditColumns & { id: string; code: string; name: string; description: string; requires_design_confirmation: number; acceptance_minutes: number; status: string; sort_order: number };
  custom_pricing_rules: AuditColumns & { id: string; service_type_id: string | null; component: string; option_code: string; label: string; amount_minor: number; status: string; effective_from: string; effective_to: string | null };
  custom_orders: AuditColumns & { id: string; order_id: string; service_type_id: string; requirement_json: string; delivery_method: string; delivery_address_json: string | null; status: string; acceptance_deadline: string | null; accepted_at: string | null; completed_at: string | null; delivered_at: string | null; accepted_store_id: string | null; maker_id: string | null; member_discount_minor: number; version: number };
  custom_order_options: { id: string; custom_order_id: string; component: string; option_code: string; label_snapshot: string; amount_minor: number; pricing_rule_id: string | null; created_at: Generated<string> };
  custom_attachments: { id: string; custom_order_id: string; purpose: string; object_key: string; media_type: string; checksum: string; uploaded_by: string; created_at: Generated<string> };
  custom_progress: { id: string; custom_order_id: string; sequence_no: number; from_status: string | null; to_status: string; note: string; actor_type: string; business_key: string; attachment_ids_json: string; created_at: Generated<string> };
  custom_messages: { id: string; custom_order_id: string; sender_type: string; body: string; attachment_ids_json: string; business_key: string; created_at: Generated<string> };
  custom_requirement_changes: AuditColumns & { id: string; custom_order_id: string; proposed_requirement_json: string; price_delta_minor: number; status: string; member_confirmed_at: string | null; store_confirmed_at: string | null; business_key: string };
  custom_deliveries: AuditColumns & { id: string; custom_order_id: string; method: string; carrier: string | null; tracking_number: string | null; status: string; tracking_snapshot_json: string; business_key: string };
  custom_after_sales: AuditColumns & { id: string; custom_order_id: string; type: string; status: string; reason: string; rule_snapshot: string; retained_fee_minor: number; refund_minor: number; evidence_attachment_ids_json: string; business_key: string };
  consignment_policies: { store_id:string;commission_bps:number;duration_days:number;renewal_days:number;renewal_fee_minor:number;overdue_fee_daily_minor:number;updated_at:string };
  consignments: { id:string;consignment_number:string;member_id:string;store_id:string;source_custom_order_id:string|null;item_snapshot_json:string;asking_price_minor:number;commission_bps:number;status:string;review_note:string|null;reviewed_by:string|null;reviewed_at:string|null;listed_at:string|null;expires_at:string|null;sold_at:string|null;returned_at:string|null;version:number;idempotency_key:string;created_at:string;updated_at:string };
  consignment_history: { id:string;consignment_id:string;from_status:string|null;to_status:string;action:string;note:string;fee_minor:number;actor_type:string;business_key:string;created_at:string };
  consignment_settlements: { id:string;consignment_id:string;sale_amount_minor:number;commission_bps:number;commission_minor:number;net_minor:number;status:string;business_key:string;settled_at:string };
  withdrawal_requests: { id:string;withdrawal_number:string;member_id:string;amount_minor:number;channel:string;account_snapshot:string;status:string;provider_request_id:string|null;provider_available_at:string|null;idempotency_key:string;created_at:string;updated_at:string };
  storage_policies: { store_id:string;daily_fee_minor:number;renewal_fee_minor:number;overdue_daily_fee_minor:number;overdue_grace_days:number;updated_at:string };
  storages: { id:string;storage_number:string;member_id:string;store_id:string;source_custom_order_id:string|null;item_snapshot_json:string;requested_days:number;fee_minor:number;status:string;credential_number:string|null;review_note:string|null;reviewed_by:string|null;reviewed_at:string|null;starts_at:string|null;expires_at:string|null;picked_up_at:string|null;version:number;idempotency_key:string;created_at:string;updated_at:string };
  storage_renewals: { id:string;storage_id:string;days:number;fee_minor:number;previous_expires_at:string;new_expires_at:string;business_key:string;created_at:string };
  storage_history: { id:string;storage_id:string;from_status:string|null;to_status:string;action:string;note:string;fee_minor:number;actor_type:string;business_key:string;created_at:string };
  staff_permissions: { staff_id:string;permission:string;created_at:string };
  verification_tokens: { id:string;token_hash:string;token_hint:string;target_type:string;target_id:string;member_id:string;store_id:string;status:string;idempotency_key:string;expires_at:string;consumed_at:string|null;created_at:string;updated_at:string };
  verification_logs: { id:string;token_id:string|null;token_hint:string;target_type:string|null;target_id:string|null;store_id:string;verifier_id:string;result:string;failure_reason:string|null;amount_minor:number;member_id:string|null;request_key:string;created_at:string };
  storage_pickup_confirmations: { id:string;token_id:string;storage_id:string;member_id:string;store_id:string;verifier_id:string;status:string;store_request_key:string;member_request_key:string|null;store_confirmed_at:string;member_confirmed_at:string|null;created_at:string;updated_at:string };
}
