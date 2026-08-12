import type {
  AddressSnapshot, BenefitQuote, BenefitsRepository, CartRecord, CatalogRepository, IdentityProvider, InventoryRecord, InventoryRepository,
  MemberBenefitSnapshot, MemberRepository, OrderRecord, OrderRepository, OrderStatus, RechargeRecord, RepositoryContext, UnitOfWork,
} from '@ecommerce/application';
import { basisPointDiscount, earnedPoints } from '@ecommerce/domain';
import type { Kysely, Selectable, Transaction } from 'kysely';
import type { Database } from './schema.js';

type Executor = Kysely<Database> | Transaction<Database>;

class SqliteMemberRepository implements MemberRepository {
  constructor(private readonly db: Executor) {}
  async findById(id: string) { return this.find('id', id); }
  async findByMemberNumber(memberNumber: string) { return this.find('member_number', memberNumber); }
  private async find(column: 'id' | 'member_number', value: string) {
    const row = await this.db.selectFrom('members').select(['id','member_number','nickname','level_id','status']).where(column, '=', value).executeTakeFirst();
    if (!row) return undefined;
    return { id: row.id, memberNumber: row.member_number, nickname: row.nickname, levelId: row.level_id, status: row.status as 'active' | 'locked' | 'anonymized' };
  }
}

class SqliteCatalogRepository implements CatalogRepository {
  constructor(private readonly db: Executor) {}
  async findProductById(id: string) {
    const row = await this.db.selectFrom('products').select(['id','slug','name','description','status']).where('id', '=', id).executeTakeFirst();
    return row ? { ...row, status: row.status as 'draft' | 'published' | 'archived' } : undefined;
  }
  async listPublishedProducts() {
    const rows = await this.db.selectFrom('products').select(['id','slug','name','description','status']).where('status', '=', 'published').orderBy('name').execute();
    return rows.map((row) => ({ ...row, status: row.status as 'published' }));
  }
  async listProductDetails(storeId: string) {
    const products = await this.listPublishedProducts();
    return Promise.all(products.map((product) => this.detail(product, storeId)));
  }
  async findProductDetail(id: string, storeId: string) {
    const product = await this.findProductById(id);
    if (!product || product.status !== 'published') return undefined;
    return this.detail(product, storeId);
  }
  private async detail(product: Awaited<ReturnType<SqliteCatalogRepository['findProductById']>> & {}, storeId: string) {
    const rows = await this.db.selectFrom('product_variants as v')
      .leftJoin('inventories as i', (join) => join.onRef('i.variant_id','=','v.id').on('i.store_id','=',storeId))
      .select(['v.id','v.product_id','v.sku','v.name','v.price_minor','v.compare_at_minor','i.on_hand','i.reserved'])
      .where('v.product_id','=',product.id).where('v.status','=','active').orderBy('v.price_minor').execute();
    return { ...product, variants: rows.map((row) => ({ id: row.id, productId: row.product_id, sku: row.sku, name: row.name, priceMinor: row.price_minor, compareAtMinor: row.compare_at_minor, available: (row.on_hand ?? 0) - (row.reserved ?? 0) })) };
  }
}

class SqliteInventoryRepository implements InventoryRepository {
  constructor(private readonly db: Executor) {}
  async find(storeId: string, variantId: string): Promise<InventoryRecord | undefined> {
    const row = await this.db.selectFrom('inventories').select(['store_id','variant_id','on_hand','reserved','version']).where('store_id', '=', storeId).where('variant_id', '=', variantId).executeTakeFirst();
    return row && { storeId: row.store_id, variantId: row.variant_id, onHand: row.on_hand, reserved: row.reserved, version: row.version };
  }
  async adjust(input: { storeId: string; variantId: string; onHandDelta: number; reservedDelta: number; reason: string; businessKey: string }): Promise<InventoryRecord> {
    const existing = await this.db.selectFrom('inventory_movements').select(['store_id','variant_id']).where('business_key', '=', input.businessKey).executeTakeFirst();
    if (existing) {
      if (existing.store_id !== input.storeId || existing.variant_id !== input.variantId) throw new Error('Inventory business key reused for another item');
      const current = await this.find(input.storeId, input.variantId);
      if (!current) throw new Error('Inventory movement exists without inventory');
      return current;
    }
    const updated = await this.db.updateTable('inventories').set((eb) => ({
      on_hand: eb('on_hand', '+', input.onHandDelta), reserved: eb('reserved', '+', input.reservedDelta),
      version: eb('version', '+', 1), updated_at: new Date().toISOString(),
    })).where('store_id', '=', input.storeId).where('variant_id', '=', input.variantId)
      .where((eb) => eb('on_hand','+',input.onHandDelta),'>=',0)
      .where((eb) => eb('reserved','+',input.reservedDelta),'>=',0)
      .where((eb) => eb(eb('reserved','+',input.reservedDelta),'<=',eb('on_hand','+',input.onHandDelta)))
      .returning(['store_id','variant_id','on_hand','reserved','version']).executeTakeFirst();
    if (!updated) throw new Error('Insufficient or missing inventory');
    await this.db.insertInto('inventory_movements').values({ id: crypto.randomUUID(), store_id: input.storeId, variant_id: input.variantId, on_hand_delta: input.onHandDelta, reserved_delta: input.reservedDelta, reason: input.reason, business_key: input.businessKey }).execute();
    return { storeId: updated.store_id, variantId: updated.variant_id, onHand: updated.on_hand, reserved: updated.reserved, version: updated.version };
  }
}

class SqliteCartRepository {
  constructor(private readonly db: Executor) {}
  async getOrCreateActive(memberId: string): Promise<CartRecord> {
    let cart = await this.db.selectFrom('carts').select(['id','member_id','currency']).where('member_id','=',memberId).where('status','=','active').executeTakeFirst();
    if (!cart) {
      cart = { id: crypto.randomUUID(), member_id: memberId, currency: 'CNY' };
      await this.db.insertInto('carts').values({ id: cart.id, member_id: memberId, status: 'active', currency: cart.currency }).execute();
    }
    return this.load(cart.id);
  }
  async addItem(memberId: string, variantId: string, quantity: number) {
    const cart = await this.getOrCreateActive(memberId);
    const variant = await this.db.selectFrom('product_variants as v').innerJoin('products as p','p.id','v.product_id').select('v.id').where('v.id','=',variantId).where('v.status','=','active').where('p.status','=','published').executeTakeFirst();
    if (!variant) throw new Error('Variant not found');
    const existing = await this.db.selectFrom('cart_items').select(['id','quantity']).where('cart_id','=',cart.id).where('variant_id','=',variantId).executeTakeFirst();
    if (existing) {
      const next = existing.quantity + quantity;
      if (next > 999) throw new Error('Cart quantity exceeds 999');
      await this.db.updateTable('cart_items').set({ quantity: next, updated_at: new Date().toISOString() }).where('id','=',existing.id).execute();
    } else await this.db.insertInto('cart_items').values({ id: crypto.randomUUID(), cart_id: cart.id, variant_id: variantId, quantity }).execute();
    return this.load(cart.id);
  }
  async updateItem(memberId: string, itemId: string, quantity: number) {
    const cart = await this.getOrCreateActive(memberId);
    const changed = await this.db.updateTable('cart_items').set({ quantity, updated_at: new Date().toISOString() }).where('id','=',itemId).where('cart_id','=',cart.id).executeTakeFirst();
    if (Number(changed.numUpdatedRows) === 0) throw new Error('Cart item not found');
    return this.load(cart.id);
  }
  async removeItem(memberId: string, itemId: string) {
    const cart = await this.getOrCreateActive(memberId);
    await this.db.deleteFrom('cart_items').where('id','=',itemId).where('cart_id','=',cart.id).execute();
    return this.load(cart.id);
  }
  async markConverted(cartId: string) {
    await this.db.updateTable('carts').set({ status: 'converted', updated_at: new Date().toISOString() }).where('id','=',cartId).where('status','=','active').execute();
    await this.db.deleteFrom('cart_items').where('cart_id','=',cartId).execute();
  }
  private async load(cartId: string): Promise<CartRecord> {
    const cart = await this.db.selectFrom('carts').select(['id','member_id','currency']).where('id','=',cartId).executeTakeFirstOrThrow();
    const rows = await this.db.selectFrom('cart_items as ci').innerJoin('product_variants as v','v.id','ci.variant_id').innerJoin('products as p','p.id','v.product_id')
      .leftJoin('inventories as i','i.variant_id','v.id')
      .select(['ci.id','ci.variant_id','ci.quantity','v.sku','v.name as variant_name','v.price_minor','p.name as product_name','i.on_hand','i.reserved']).where('ci.cart_id','=',cartId).orderBy('ci.created_at').execute();
    const items = rows.map((row) => ({ id: row.id, variantId: row.variant_id, sku: row.sku, productName: row.product_name, variantName: row.variant_name, unitPriceMinor: row.price_minor, quantity: row.quantity, lineTotalMinor: row.price_minor * row.quantity, available: (row.on_hand ?? 0) - (row.reserved ?? 0) }));
    return { id: cart.id, memberId: cart.member_id, currency: cart.currency, items, subtotalMinor: items.reduce((sum,item) => sum + item.lineTotalMinor, 0) };
  }
}

class SqliteOrderRepository implements OrderRepository {
  constructor(private readonly db: Executor) {}
  async findById(id: string) { return this.loadOne('id', id); }
  async findByIdempotencyKey(key: string) { return this.loadOne('idempotency_key', key); }
  async listByMember(memberId: string) {
    const rows = await this.db.selectFrom('orders').select('id').where('member_id','=',memberId).orderBy('created_at','desc').execute();
    return Promise.all(rows.map((row) => this.findById(row.id))).then((orders) => orders.filter((order): order is OrderRecord => Boolean(order)));
  }
  async listExpiredPending(now: string) {
    const rows = await this.db.selectFrom('orders').select('id').where('status','=','pending_payment').where('expires_at','is not',null).where('expires_at','<=',now).execute();
    return Promise.all(rows.map((row) => this.findById(row.id))).then((orders) => orders.filter((order): order is OrderRecord => Boolean(order)));
  }
  async create(input: Parameters<OrderRepository['create']>[0]) {
    await this.db.insertInto('orders').values({ id: input.id, order_number: input.orderNumber, member_id: input.memberId, store_id: input.storeId, cart_id: input.cartId, type: 'retail', status: 'pending_payment', currency: input.currency, subtotal_minor: input.subtotalMinor, discount_minor: input.discountMinor, total_minor: input.totalMinor, shipping_address_json: JSON.stringify(input.shippingAddress), idempotency_key: input.idempotencyKey, expires_at: input.expiresAt }).execute();
    await this.db.insertInto('order_items').values(input.items.map((item) => ({ id: crypto.randomUUID(), order_id: input.id, variant_id: item.variantId, sku_snapshot: item.sku, name_snapshot: `${item.productName} · ${item.variantName}`, unit_price_minor: item.unitPriceMinor, quantity: item.quantity, line_total_minor: item.lineTotalMinor, metadata_json: JSON.stringify({ productName: item.productName, variantName: item.variantName }) }))).execute();
    await this.db.insertInto('payments').values({ id: input.paymentId, order_id: input.id, provider: 'demo', provider_payment_id: null, amount_minor: input.totalMinor, currency: input.currency, status: 'pending', idempotency_key: `payment:${input.idempotencyKey}`, paid_at: null }).execute();
    if (input.adjustments.length) await this.db.insertInto('order_adjustments').values(input.adjustments.map((adjustment) => ({ id: crypto.randomUUID(), order_id: input.id, type: adjustment.type, amount_minor: adjustment.amountMinor, source_id: adjustment.sourceId, label: adjustment.label, business_key: `adjustment:${input.id}:${adjustment.type}` }))).execute();
    await this.db.insertInto('order_status_history').values({ id: crypto.randomUUID(), order_id: input.id, from_status: null, to_status: 'pending_payment', reason: 'checkout', actor_type: 'member', idempotency_key: `order-created:${input.idempotencyKey}` }).execute();
    await this.writeOutbox(input.id, 'order.created', `outbox:order-created:${input.idempotencyKey}`,new Date(new Date(input.expiresAt).getTime()-15*60_000).toISOString());
    return (await this.findById(input.id))!;
  }
  async transition(input: Parameters<OrderRepository['transition']>[0]) {
    const duplicate = await this.db.selectFrom('order_status_history').select('id').where('idempotency_key','=',input.idempotencyKey).executeTakeFirst();
    if (duplicate) return (await this.findById(input.orderId))!;
    const now = input.now;
    const result = await this.db.updateTable('orders').set({ status: input.to, updated_at: now }).where('id','=',input.orderId).where('status','=',input.from).executeTakeFirst();
    if (Number(result.numUpdatedRows) === 0) throw new Error('Concurrent or invalid order transition');
    await this.db.insertInto('order_status_history').values({ id: crypto.randomUUID(), order_id: input.orderId, from_status: input.from, to_status: input.to, reason: input.reason, actor_type: input.actorType, idempotency_key: input.idempotencyKey }).execute();
    if (input.to === 'cancelled') await this.synchronizeCustomCancellation(input, now);
    await this.writeOutbox(input.orderId, `order.${input.to}`, `outbox:${input.idempotencyKey}`,now);
    return (await this.findById(input.orderId))!;
  }
  async markPaymentSucceeded(input: Parameters<OrderRepository['markPaymentSucceeded']>[0]) {
    const payment = await this.db.selectFrom('payments').select(['id','status']).where('order_id','=',input.orderId).executeTakeFirstOrThrow();
    if (payment.status === 'succeeded') return;
    await this.db.updateTable('payments').set({ status: 'succeeded', provider_payment_id: input.providerPaymentId, paid_at: input.paidAt, updated_at: input.paidAt }).where('id','=',payment.id).where('status','=','pending').execute();
  }
  async markPaymentCancelled(orderId: string) {
    await this.db.updateTable('payments').set({ status: 'cancelled', updated_at: new Date().toISOString() }).where('order_id','=',orderId).where('status','=','pending').execute();
    const order = await this.db.selectFrom('orders').select('cart_id').where('id','=',orderId).executeTakeFirst();
    if (order?.cart_id) await this.db.deleteFrom('cart_items').where('cart_id','=',order.cart_id).execute();
  }
  private async loadOne(column: 'id' | 'idempotency_key', value: string): Promise<OrderRecord | undefined> {
    const row = await this.db.selectFrom('orders as o').leftJoin('payments as p','p.order_id','o.id').select(['o.id','o.order_number','o.member_id','o.store_id','o.status','o.currency','o.subtotal_minor','o.discount_minor','o.total_minor','o.shipping_address_json','o.expires_at','o.created_at','p.status as payment_status']).where(`o.${column}`,'=',value).executeTakeFirst();
    if (!row) return undefined;
    const items = await this.db.selectFrom('order_items').selectAll().where('order_id','=',row.id).orderBy('created_at').execute();
    const adjustments = await this.db.selectFrom('order_adjustments').select(['type','amount_minor','source_id','label']).where('order_id','=',row.id).orderBy('created_at').execute();
    return { id: row.id, orderNumber: row.order_number, memberId: row.member_id, storeId: row.store_id, status: row.status as OrderStatus, currency: row.currency, subtotalMinor: row.subtotal_minor, discountMinor: row.discount_minor, totalMinor: row.total_minor, shippingAddress: row.shipping_address_json ? JSON.parse(row.shipping_address_json) as AddressSnapshot : null, expiresAt: row.expires_at, createdAt: row.created_at, paymentStatus: row.payment_status as OrderRecord['paymentStatus'], items: items.map((item) => ({ id: item.id, variantId: item.variant_id, skuSnapshot: item.sku_snapshot, nameSnapshot: item.name_snapshot, unitPriceMinor: item.unit_price_minor, quantity: item.quantity, lineTotalMinor: item.line_total_minor, metadata: JSON.parse(item.metadata_json) as Record<string, unknown> })), adjustments: adjustments.map((item) => ({ type: item.type as 'member_discount' | 'coupon', amountMinor: item.amount_minor, sourceId: item.source_id, label: item.label })) };
  }
  private async synchronizeCustomCancellation(input: Parameters<OrderRepository['transition']>[0], now: string): Promise<void> {
    const custom = await this.db.selectFrom('custom_orders').select(['id','status']).where('order_id','=',input.orderId).executeTakeFirst();
    if (!custom || custom.status === 'cancelled') return;
    if (custom.status !== 'pending_payment') throw new Error(`Cannot cancel custom order from ${custom.status} through the generic pending-order path`);
    const lastProgress = await this.db.selectFrom('custom_progress').select('sequence_no').where('custom_order_id','=',custom.id).orderBy('sequence_no','desc').executeTakeFirst();
    const changed = await this.db.updateTable('custom_orders').set((eb) => ({ status:'cancelled',version:eb('version','+',1),updated_at:now })).where('id','=',custom.id).where('status','=','pending_payment').executeTakeFirst();
    if (Number(changed.numUpdatedRows) !== 1) throw new Error('Concurrent custom-order cancellation');
    await this.db.insertInto('custom_progress').values({
      id:crypto.randomUUID(),custom_order_id:custom.id,sequence_no:(lastProgress?.sequence_no??0)+1,
      from_status:'pending_payment',to_status:'cancelled',note:input.reason,actor_type:input.actorType,
      business_key:`custom-cancel:${input.idempotencyKey}`,attachment_ids_json:'[]',created_at:now,
    }).execute();
    await this.db.insertInto('outbox_events').values({
      id:crypto.randomUUID(),aggregate_type:'custom_order',aggregate_id:custom.id,event_type:'custom.cancelled',
      payload_json:JSON.stringify({customOrderId:custom.id,orderId:input.orderId,reason:input.reason}),
      occurred_at:now,available_at:now,claimed_at:null,published_at:null,attempts:0,
      idempotency_key:`custom-outbox:${input.idempotencyKey}`,last_error:null,
    }).onConflict((oc)=>oc.column('idempotency_key').doNothing()).execute();
  }
  private async writeOutbox(orderId: string, eventType: string, key: string,now:string) { await this.db.insertInto('outbox_events').values({ id: crypto.randomUUID(), aggregate_type: 'order', aggregate_id: orderId, event_type: eventType, payload_json: JSON.stringify({ orderId }),occurred_at:now,available_at:now, claimed_at: null, published_at: null, attempts: 0, idempotency_key: key, last_error: null }).onConflict((oc) =>oc.column('idempotency_key').doNothing()).execute(); }
}

export class SqliteBenefitsRepository implements BenefitsRepository {
  constructor(private readonly db: Executor) {}

  async overview(memberId: string, now: string): Promise<MemberBenefitSnapshot> {
    await this.db.updateTable('member_coupons').set({ status: 'expired', updated_at: now }).where('member_id','=',memberId).where('status','=','available').where('expires_at','<=',now).execute();
    const member = await this.db.selectFrom('members as m').innerJoin('member_levels as l','l.id','m.level_id')
      .select(['m.id','m.member_number','m.nickname','m.cumulative_recharge_minor','m.cumulative_spend_minor','l.id as level_id','l.code','l.name','l.rank','l.discount_bps','l.point_multiplier_bps']).where('m.id','=',memberId).executeTakeFirstOrThrow();
    const balance = await this.db.selectFrom('balance_accounts').select('balance_minor').where('member_id','=',memberId).executeTakeFirstOrThrow();
    const points = await this.db.selectFrom('point_accounts').select('balance').where('member_id','=',memberId).executeTakeFirstOrThrow();
    const identities = await this.db.selectFrom('auth_identities').select(['provider','provider_subject','verified_at']).where('member_id','=',memberId).where('provider','in',['phone','wechat']).orderBy('provider').execute();
    const next = await this.db.selectFrom('member_levels').select(['name','recharge_threshold_minor','spend_threshold_minor']).where('rank','>',member.rank).orderBy('rank').executeTakeFirst();
    const coupons = await this.db.selectFrom('member_coupons as mc').innerJoin('coupon_definitions as cd','cd.id','mc.definition_id').select(['mc.id','cd.name','cd.amount_minor','cd.minimum_spend_minor','mc.status','mc.expires_at']).where('mc.member_id','=',memberId).orderBy('mc.expires_at').execute();
    const balanceLedger = await this.db.selectFrom('balance_ledger').select(['amount_minor','balance_after_minor','type','reference_id','created_at']).where('member_id','=',memberId).orderBy('created_at','desc').limit(20).execute();
    const pointLedger = await this.db.selectFrom('point_ledger').select(['points','balance_after','type','expires_at','created_at']).where('member_id','=',memberId).orderBy('created_at','desc').limit(20).execute();
    return {
      member: { id: member.id, memberNumber: member.member_number, nickname: member.nickname, level: { id: member.level_id, code: member.code, name: member.name, rank: member.rank, discountBps: member.discount_bps, pointMultiplierBps: member.point_multiplier_bps }, cumulativeRechargeMinor: member.cumulative_recharge_minor, cumulativeSpendMinor: member.cumulative_spend_minor },
      balanceMinor: balance.balance_minor, points: points.balance,
      identities: identities.map((row) => ({ provider: row.provider as IdentityProvider, subject: row.provider_subject, verifiedAt: row.verified_at })),
      nextLevel: next ? { name: next.name, rechargeThresholdMinor: next.recharge_threshold_minor, spendThresholdMinor: next.spend_threshold_minor } : null,
      coupons: coupons.map((row) => ({ id: row.id, name: row.name, amountMinor: row.amount_minor, minimumSpendMinor: row.minimum_spend_minor, status: row.status as 'available'|'reserved'|'used'|'expired', expiresAt: row.expires_at })),
      balanceLedger: balanceLedger.map((row) => ({ amountMinor: row.amount_minor, balanceAfterMinor: row.balance_after_minor, type: row.type, referenceId: row.reference_id, createdAt: row.created_at })),
      pointLedger: pointLedger.map((row) => ({ points: row.points, balanceAfter: row.balance_after, type: row.type, expiresAt: row.expires_at, createdAt: row.created_at })),
    };
  }

  async findMemberByIdentity(provider: IdentityProvider, subject: string) { return (await this.db.selectFrom('auth_identities').select('member_id').where('provider','=',provider).where('provider_subject','=',subject).executeTakeFirst())?.member_id; }
  async bindIdentity(memberId: string, provider: IdentityProvider, subject: string, now: string) {
    await this.db.insertInto('auth_identities').values({ id: crypto.randomUUID(), member_id: memberId, provider, provider_subject: subject, verified_at: now, created_at: now, updated_at: now }).onConflict((oc) => oc.columns(['provider','provider_subject']).doUpdateSet({ verified_at: now, updated_at: now })).execute();
  }
  async createPhoneChallenge(input:{id:string;phone:string;codeHash:string;expiresAt:string;now:string}) {
    await this.db.updateTable('phone_verification_challenges').set({status:'superseded',updated_at:input.now}).where('phone','=',input.phone).where('purpose','=','bind_identity').where('status','in',['pending_delivery','delivered']).execute();
    await this.db.insertInto('phone_verification_challenges').values({id:input.id,phone:input.phone,purpose:'bind_identity',code_hash:input.codeHash,status:'pending_delivery',delivery_id:null,failed_attempts:0,expires_at:input.expiresAt,consumed_at:null,created_at:input.now,updated_at:input.now}).execute();
  }
  async markPhoneChallengeDelivered(input:{id:string;deliveryId:string;now:string}) {
    const result=await this.db.updateTable('phone_verification_challenges').set({status:'delivered',delivery_id:input.deliveryId,updated_at:input.now}).where('id','=',input.id).where('status','=','pending_delivery').executeTakeFirst();
    if(Number(result.numUpdatedRows)!==1)throw new Error('Phone challenge is not pending delivery');
  }
  async markPhoneChallengeDeliveryFailed(id:string,now:string) { await this.db.updateTable('phone_verification_challenges').set({status:'delivery_failed',updated_at:now}).where('id','=',id).where('status','=','pending_delivery').execute(); }
  async consumePhoneChallenge(input:{phone:string;codeHash:string;now:string}) {
    const challenge=await this.db.selectFrom('phone_verification_challenges').select(['id','code_hash']).where('phone','=',input.phone).where('purpose','=','bind_identity').where('status','=','delivered').where('expires_at','>',input.now).where('failed_attempts','<',5).orderBy('created_at','desc').executeTakeFirst();
    if(!challenge)return false;
    if(challenge.code_hash!==input.codeHash){await this.db.updateTable('phone_verification_challenges').set((eb)=>({failed_attempts:eb('failed_attempts','+',1),updated_at:input.now})).where('id','=',challenge.id).where('status','=','delivered').where('failed_attempts','<',5).execute();return false;}
    const result=await this.db.updateTable('phone_verification_challenges').set({status:'consumed',consumed_at:input.now,updated_at:input.now}).where('id','=',challenge.id).where('status','=','delivered').where('code_hash','=',input.codeHash).where('expires_at','>',input.now).where('failed_attempts','<',5).executeTakeFirst();
    return Number(result.numUpdatedRows)===1;
  }

  async createRecharge(input: { id: string; memberId: string; amountMinor: number; idempotencyKey: string; now: string }): Promise<RechargeRecord> {
    const existing = await this.db.selectFrom('recharge_orders').selectAll().where('idempotency_key','=',input.idempotencyKey).executeTakeFirst();
    if (existing) return this.recharge(existing);
    await this.db.insertInto('recharge_orders').values({ id: input.id, recharge_number: `R${input.now.replace(/\D/g,'').slice(0,14)}${input.id.slice(0,6).toUpperCase()}`, member_id: input.memberId, amount_minor: input.amountMinor, paid_minor: 0, provider: 'demo', provider_payment_id: null, status: 'pending', idempotency_key: input.idempotencyKey, callback_key: null, expires_at: new Date(new Date(input.now).getTime()+15*60_000).toISOString(), paid_at: null, created_at: input.now, updated_at: input.now }).execute();
    return this.recharge(await this.db.selectFrom('recharge_orders').selectAll().where('id','=',input.id).executeTakeFirstOrThrow());
  }

  async completeRecharge(input: { rechargeId: string; callbackKey: string; providerPaymentId: string; paidAt: string }): Promise<RechargeRecord> {
    const current = await this.db.selectFrom('recharge_orders').selectAll().where('id','=',input.rechargeId).executeTakeFirstOrThrow();
    if (current.status === 'succeeded') return this.recharge(current);
    const changed = await this.db.updateTable('recharge_orders').set({ status: 'succeeded', paid_minor: current.amount_minor, callback_key: input.callbackKey, provider_payment_id: input.providerPaymentId, paid_at: input.paidAt, updated_at: input.paidAt }).where('id','=',input.rechargeId).where('status','=','pending').executeTakeFirst();
    if (Number(changed.numUpdatedRows) === 0) return this.recharge(await this.db.selectFrom('recharge_orders').selectAll().where('id','=',input.rechargeId).executeTakeFirstOrThrow());
    await this.creditBalance(current.member_id, current.amount_minor, 'recharge', 'recharge', current.id, `balance:recharge:${current.id}`, input.paidAt);
    const level = await this.db.selectFrom('members as m').innerJoin('member_levels as l','l.id','m.level_id').select('l.point_multiplier_bps').where('m.id','=',current.member_id).executeTakeFirstOrThrow();
    await this.creditPoints(current.member_id, earnedPoints(current.amount_minor, level.point_multiplier_bps), 'recharge_earn', 'recharge', current.id, `points:recharge:${current.id}`, input.paidAt);
    await this.db.updateTable('members').set((eb) => ({ cumulative_recharge_minor: eb('cumulative_recharge_minor','+',current.amount_minor), updated_at: input.paidAt })).where('id','=',current.member_id).execute();
    await this.upgrade(current.member_id, input.paidAt);
    await this.outbox(current.member_id, 'member.recharged', `outbox:recharge:${current.id}`, { rechargeId: current.id, amountMinor: current.amount_minor });
    return this.recharge(await this.db.selectFrom('recharge_orders').selectAll().where('id','=',input.rechargeId).executeTakeFirstOrThrow());
  }

  async redeemPoints(input: { memberId: string; points: number; businessKey: string; now: string }): Promise<MemberBenefitSnapshot> {
    const duplicate = await this.db.selectFrom('point_ledger').select('id').where('business_key','=',input.businessKey).executeTakeFirst();
    if (duplicate) return this.overview(input.memberId, input.now);
    await this.expirePoints(input.memberId, input.now);
    const account = await this.db.selectFrom('point_accounts').select('balance').where('member_id','=',input.memberId).executeTakeFirstOrThrow();
    if (account.balance < input.points) throw new Error('Insufficient points');
    let remaining = input.points;
    const batches = await this.db.selectFrom('point_ledger').select(['id','remaining_points']).where('member_id','=',input.memberId).where('remaining_points','>',0).where((eb) => eb.or([eb('expires_at','is',null),eb('expires_at','>',input.now)])).orderBy('expires_at').orderBy('created_at').execute();
    for (const batch of batches) { const used = Math.min(remaining,batch.remaining_points); if (used) await this.db.updateTable('point_ledger').set({ remaining_points: batch.remaining_points-used }).where('id','=',batch.id).where('remaining_points','=',batch.remaining_points).execute(); remaining -= used; if (!remaining) break; }
    if (remaining) throw new Error('Insufficient unexpired points');
    await this.db.updateTable('point_accounts').set((eb) => ({ balance: eb('balance','-',input.points), version: eb('version','+',1), updated_at: input.now })).where('member_id','=',input.memberId).where('balance','>=',input.points).execute();
    await this.db.insertInto('point_ledger').values({ id: crypto.randomUUID(), member_id: input.memberId, points: -input.points, balance_after: account.balance-input.points, remaining_points: 0, type: 'redemption', reference_type: 'balance', reference_id: input.businessKey, business_key: input.businessKey, expires_at: null, created_at: input.now }).execute();
    await this.creditBalance(input.memberId, input.points, 'point_redemption', 'points', input.businessKey, `balance:${input.businessKey}`, input.now);
    return this.overview(input.memberId, input.now);
  }

  async expirePoints(memberId: string, now: string): Promise<number> {
    const batches = await this.db.selectFrom('point_ledger').select(['id','remaining_points']).where('member_id','=',memberId).where('remaining_points','>',0).where('expires_at','is not',null).where('expires_at','<=',now).orderBy('expires_at').execute();
    let expired = 0;
    for (const batch of batches) {
      const account = await this.db.selectFrom('point_accounts').select('balance').where('member_id','=',memberId).executeTakeFirstOrThrow();
      const amount = Math.min(batch.remaining_points,account.balance); if (!amount) continue;
      await this.db.updateTable('point_ledger').set({ remaining_points: 0 }).where('id','=',batch.id).where('remaining_points','=',batch.remaining_points).execute();
      await this.db.updateTable('point_accounts').set((eb) => ({ balance: eb('balance','-',amount), version: eb('version','+',1), updated_at: now })).where('member_id','=',memberId).execute();
      await this.db.insertInto('point_ledger').values({ id: crypto.randomUUID(), member_id: memberId, points: -amount, balance_after: account.balance-amount, remaining_points: 0, type: 'expiry', reference_type: 'point_batch', reference_id: batch.id, business_key: `expire:${batch.id}`, expires_at: null, created_at: now }).onConflict((oc) => oc.column('business_key').doNothing()).execute();
      await this.outbox(memberId,'member.points_expired',`outbox:points-expired:${batch.id}`,{memberId,points:amount});
      expired += amount;
    }
    return expired;
  }

  async issueCoupon(input: { memberId: string; definitionId: string; businessKey: string; issuedBy: string; now: string }) {
    const definition = await this.db.selectFrom('coupon_definitions').select(['id','validity_days']).where('id','=',input.definitionId).where('status','=','active').executeTakeFirst();
    if (!definition) throw new Error('Coupon definition not found');
    await this.db.insertInto('member_coupons').values({ id: crypto.randomUUID(), definition_id: definition.id, member_id: input.memberId, status: 'available', issued_by: input.issuedBy, issue_business_key: input.businessKey, valid_from: input.now, expires_at: new Date(new Date(input.now).getTime()+definition.validity_days*86400_000).toISOString(), reserved_order_id: null, used_order_id: null, used_at: null, created_at: input.now, updated_at: input.now }).onConflict((oc) => oc.column('issue_business_key').doNothing()).execute();
    await this.outbox(input.memberId,'member.coupon_issued',`outbox:coupon-issued:${input.businessKey}`,{memberId:input.memberId,definitionId:input.definitionId});
  }

  async quote(memberId: string, subtotalMinor: number, couponId: string | undefined, now: string): Promise<BenefitQuote> {
    const level = await this.db.selectFrom('members as m').innerJoin('member_levels as l','l.id','m.level_id').select(['l.rank','l.name','l.discount_bps']).where('m.id','=',memberId).executeTakeFirstOrThrow();
    const adjustments: BenefitQuote['adjustments'][number][] = [];
    const levelDiscount = basisPointDiscount(subtotalMinor,level.discount_bps);
    if (levelDiscount) adjustments.push({ type:'member_discount', amountMinor:levelDiscount, sourceId:null, label:`${level.name}会员折扣` });
    if (couponId) {
      const coupon = await this.db.selectFrom('member_coupons as mc').innerJoin('coupon_definitions as cd','cd.id','mc.definition_id').select(['mc.id','mc.status','mc.valid_from','mc.expires_at','cd.name','cd.amount_minor','cd.minimum_spend_minor','cd.minimum_level_rank']).where('mc.id','=',couponId).where('mc.member_id','=',memberId).executeTakeFirst();
      if (!coupon || coupon.status !== 'available' || coupon.valid_from > now || coupon.expires_at <= now || subtotalMinor < coupon.minimum_spend_minor || level.rank < coupon.minimum_level_rank) throw new Error('Coupon is not eligible');
      const amount = Math.min(coupon.amount_minor,subtotalMinor-levelDiscount); if (amount) adjustments.push({ type:'coupon', amountMinor:amount, sourceId:coupon.id, label:coupon.name });
    }
    return { discountMinor: adjustments.reduce((sum,item) => sum+item.amountMinor,0), couponId: couponId ?? null, adjustments };
  }

  async reserveCoupon(memberId: string, couponId: string, orderId: string, now: string) {
    const result = await this.db.updateTable('member_coupons').set({ status:'reserved', reserved_order_id:orderId, updated_at:now }).where('id','=',couponId).where('member_id','=',memberId).where('status','=','available').where('expires_at','>',now).executeTakeFirst();
    if (Number(result.numUpdatedRows) === 0) throw new Error('Coupon was concurrently selected');
  }

  async applyPaidOrder(memberId: string, orderId: string, paidMinor: number, now: string) {
    const duplicate = await this.db.selectFrom('point_ledger').select('id').where('business_key','=',`points:order:${orderId}`).executeTakeFirst(); if (duplicate) return;
    await this.db.updateTable('member_coupons').set({ status:'used', used_order_id:orderId, used_at:now, reserved_order_id:null, updated_at:now }).where('reserved_order_id','=',orderId).where('status','=','reserved').execute();
    const level = await this.db.selectFrom('members as m').innerJoin('member_levels as l','l.id','m.level_id').select('l.point_multiplier_bps').where('m.id','=',memberId).executeTakeFirstOrThrow();
    await this.creditPoints(memberId,earnedPoints(paidMinor,level.point_multiplier_bps),'purchase_earn','order',orderId,`points:order:${orderId}`,now);
    await this.db.updateTable('members').set((eb) => ({ cumulative_spend_minor: eb('cumulative_spend_minor','+',paidMinor), updated_at:now })).where('id','=',memberId).execute();
    await this.upgrade(memberId,now);
  }
  async releaseOrderCoupon(orderId: string, now: string) { await this.db.updateTable('member_coupons').set({ status:'available', reserved_order_id:null, updated_at:now }).where('reserved_order_id','=',orderId).where('status','=','reserved').execute(); }
  async debitBalance(memberId:string,amountMinor:number,orderId:string,businessKey:string,now:string){await this.creditBalance(memberId,-amountMinor,'purchase','order',orderId,businessKey,now);}

  private recharge(row: Selectable<Database['recharge_orders']>): RechargeRecord { return { id:row.id,rechargeNumber:row.recharge_number,amountMinor:row.amount_minor,status:row.status as RechargeRecord['status'],providerPaymentId:row.provider_payment_id,createdAt:row.created_at }; }
  private async creditBalance(memberId:string, amount:number, type:string, referenceType:string, referenceId:string, key:string, now:string) {
    if (!amount || await this.db.selectFrom('balance_ledger').select('id').where('business_key','=',key).executeTakeFirst()) return;
    const account=await this.db.selectFrom('balance_accounts').select('balance_minor').where('member_id','=',memberId).executeTakeFirstOrThrow(); const after=account.balance_minor+amount;
    if(after<0) throw new Error('Insufficient balance');
    const changed=await this.db.updateTable('balance_accounts').set((eb)=>({balance_minor:eb('balance_minor','+',amount),version:eb('version','+',1),updated_at:now})).where('member_id','=',memberId).where('balance_minor','>=',Math.max(0,-amount)).executeTakeFirst();
    if(Number(changed.numUpdatedRows)===0) throw new Error('Insufficient balance');
    await this.db.insertInto('balance_ledger').values({id:crypto.randomUUID(),member_id:memberId,amount_minor:amount,balance_after_minor:after,type,reference_type:referenceType,reference_id:referenceId,business_key:key,created_at:now}).execute();
  }
  private async creditPoints(memberId:string, points:number, type:string, referenceType:string, referenceId:string, key:string, now:string) {
    if (!points || await this.db.selectFrom('point_ledger').select('id').where('business_key','=',key).executeTakeFirst()) return;
    const account=await this.db.selectFrom('point_accounts').select('balance').where('member_id','=',memberId).executeTakeFirstOrThrow();
    await this.db.updateTable('point_accounts').set((eb)=>({balance:eb('balance','+',points),version:eb('version','+',1),updated_at:now})).where('member_id','=',memberId).execute();
    await this.db.insertInto('point_ledger').values({id:crypto.randomUUID(),member_id:memberId,points,balance_after:account.balance+points,remaining_points:points,type,reference_type:referenceType,reference_id:referenceId,business_key:key,expires_at:new Date(new Date(now).setUTCFullYear(new Date(now).getUTCFullYear()+1)).toISOString(),created_at:now}).execute();
  }
  private async upgrade(memberId:string, now:string) {
    const member=await this.db.selectFrom('members').select(['level_id','cumulative_recharge_minor','cumulative_spend_minor']).where('id','=',memberId).executeTakeFirstOrThrow();
    const level=await this.db.selectFrom('member_levels').select(['id','rank']).where('recharge_threshold_minor','<=',member.cumulative_recharge_minor).where('spend_threshold_minor','<=',member.cumulative_spend_minor).orderBy('rank','desc').executeTakeFirstOrThrow();
    if(level.id!==member.level_id){await this.db.updateTable('members').set({level_id:level.id,updated_at:now}).where('id','=',memberId).execute();await this.outbox(memberId,'member.level_upgraded',`outbox:level:${memberId}:${level.id}`,{memberId,levelId:level.id});}
  }
  private async outbox(memberId:string,eventType:string,key:string,payload:Record<string,unknown>){await this.db.insertInto('outbox_events').values({id:crypto.randomUUID(),aggregate_type:'member',aggregate_id:memberId,event_type:eventType,payload_json:JSON.stringify(payload),claimed_at:null,published_at:null,attempts:0,idempotency_key:key,last_error:null}).onConflict((oc)=>oc.column('idempotency_key').doNothing()).execute();}
}

export function createRepositoryContext(db: Executor): RepositoryContext {
  return { members: new SqliteMemberRepository(db), catalog: new SqliteCatalogRepository(db), inventory: new SqliteInventoryRepository(db), carts: new SqliteCartRepository(db), orders: new SqliteOrderRepository(db), benefits: new SqliteBenefitsRepository(db) };
}

export class SqliteUnitOfWork implements UnitOfWork {
  constructor(private readonly db: Kysely<Database>) {}
  async withTransaction<T>(work: (repositories: RepositoryContext) => Promise<T>): Promise<T> { return this.db.transaction().execute((trx) => work(createRepositoryContext(trx))); }
}
