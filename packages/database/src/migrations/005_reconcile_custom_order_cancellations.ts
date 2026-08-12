import type { Kysely } from 'kysely';
import { sql } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    insert into custom_progress (
      id, custom_order_id, sequence_no, from_status, to_status, note,
      actor_type, business_key, attachment_ids_json, created_at
    )
    select
      lower(hex(randomblob(16))),
      custom_orders.id,
      coalesce((
        select max(progress.sequence_no)
        from custom_progress as progress
        where progress.custom_order_id = custom_orders.id
      ), 0) + 1,
      custom_orders.status,
      'cancelled',
      'reconciled_parent_order_cancellation',
      'system',
      'reconcile:custom-cancel:' || custom_orders.id,
      '[]',
      orders.updated_at
    from custom_orders
    inner join orders on orders.id = custom_orders.order_id
    where custom_orders.status in ('pending_payment','pending_acceptance','in_production','completed','awaiting_delivery')
      and orders.status = 'cancelled'
    on conflict(business_key) do nothing
  `.execute(db);

  await sql`
    update custom_orders
    set status = 'cancelled', version = version + 1, updated_at = (
      select orders.updated_at from orders where orders.id = custom_orders.order_id
    )
    where status in ('pending_payment','pending_acceptance','in_production','completed','awaiting_delivery')
      and exists (
        select 1 from orders
        where orders.id = custom_orders.order_id and orders.status = 'cancelled'
      )
  `.execute(db);
}

export async function down(_db: Kysely<unknown>): Promise<void> {
  // Reconciliation records are durable audit data and are not reversed.
}
