import type {
  AddressSnapshot, CartRecord, CatalogRepository, InventoryRecord, InventoryRepository,
  MemberRepository, OrderRecord, OrderRepository, OrderStatus, RepositoryContext, UnitOfWork,
} from '@ecommerce/application';
import type { Kysely, Transaction } from 'kysely';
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
    await this.db.insertInto('orders').values({ id: input.id, order_number: input.orderNumber, member_id: input.memberId, store_id: input.storeId, cart_id: input.cartId, type: 'retail', status: 'pending_payment', currency: input.currency, subtotal_minor: input.subtotalMinor, discount_minor: 0, total_minor: input.totalMinor, shipping_address_json: JSON.stringify(input.shippingAddress), idempotency_key: input.idempotencyKey, expires_at: input.expiresAt }).execute();
    await this.db.insertInto('order_items').values(input.items.map((item) => ({ id: crypto.randomUUID(), order_id: input.id, variant_id: item.variantId, sku_snapshot: item.sku, name_snapshot: `${item.productName} · ${item.variantName}`, unit_price_minor: item.unitPriceMinor, quantity: item.quantity, line_total_minor: item.lineTotalMinor, metadata_json: JSON.stringify({ productName: item.productName, variantName: item.variantName }) }))).execute();
    await this.db.insertInto('payments').values({ id: input.paymentId, order_id: input.id, provider: 'demo', provider_payment_id: null, amount_minor: input.totalMinor, currency: input.currency, status: 'pending', idempotency_key: `payment:${input.idempotencyKey}`, paid_at: null }).execute();
    await this.db.insertInto('order_status_history').values({ id: crypto.randomUUID(), order_id: input.id, from_status: null, to_status: 'pending_payment', reason: 'checkout', actor_type: 'member', idempotency_key: `order-created:${input.idempotencyKey}` }).execute();
    await this.writeOutbox(input.id, 'order.created', `outbox:order-created:${input.idempotencyKey}`);
    return (await this.findById(input.id))!;
  }
  async transition(input: Parameters<OrderRepository['transition']>[0]) {
    const duplicate = await this.db.selectFrom('order_status_history').select('id').where('idempotency_key','=',input.idempotencyKey).executeTakeFirst();
    if (duplicate) return (await this.findById(input.orderId))!;
    const result = await this.db.updateTable('orders').set({ status: input.to, updated_at: new Date().toISOString() }).where('id','=',input.orderId).where('status','=',input.from).executeTakeFirst();
    if (Number(result.numUpdatedRows) === 0) throw new Error('Concurrent or invalid order transition');
    await this.db.insertInto('order_status_history').values({ id: crypto.randomUUID(), order_id: input.orderId, from_status: input.from, to_status: input.to, reason: input.reason, actor_type: input.actorType, idempotency_key: input.idempotencyKey }).execute();
    await this.writeOutbox(input.orderId, `order.${input.to}`, `outbox:${input.idempotencyKey}`);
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
    return { id: row.id, orderNumber: row.order_number, memberId: row.member_id, storeId: row.store_id, status: row.status as OrderStatus, currency: row.currency, subtotalMinor: row.subtotal_minor, discountMinor: row.discount_minor, totalMinor: row.total_minor, shippingAddress: row.shipping_address_json ? JSON.parse(row.shipping_address_json) as AddressSnapshot : null, expiresAt: row.expires_at, createdAt: row.created_at, paymentStatus: row.payment_status as OrderRecord['paymentStatus'], items: items.map((item) => ({ id: item.id, variantId: item.variant_id, skuSnapshot: item.sku_snapshot, nameSnapshot: item.name_snapshot, unitPriceMinor: item.unit_price_minor, quantity: item.quantity, lineTotalMinor: item.line_total_minor, metadata: JSON.parse(item.metadata_json) as Record<string, unknown> })) };
  }
  private async writeOutbox(orderId: string, eventType: string, key: string) { await this.db.insertInto('outbox_events').values({ id: crypto.randomUUID(), aggregate_type: 'order', aggregate_id: orderId, event_type: eventType, payload_json: JSON.stringify({ orderId }), claimed_at: null, published_at: null, attempts: 0, idempotency_key: key, last_error: null }).onConflict((oc) => oc.column('idempotency_key').doNothing()).execute(); }
}

export function createRepositoryContext(db: Executor): RepositoryContext {
  return { members: new SqliteMemberRepository(db), catalog: new SqliteCatalogRepository(db), inventory: new SqliteInventoryRepository(db), carts: new SqliteCartRepository(db), orders: new SqliteOrderRepository(db) };
}

export class SqliteUnitOfWork implements UnitOfWork {
  constructor(private readonly db: Kysely<Database>) {}
  async withTransaction<T>(work: (repositories: RepositoryContext) => Promise<T>): Promise<T> { return this.db.transaction().execute((trx) => work(createRepositoryContext(trx))); }
}
