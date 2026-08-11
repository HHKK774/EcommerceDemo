import { CommerceError, CommerceService, DemoPaymentGateway } from '@ecommerce/application';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Kysely } from 'kysely';
import { openDatabase } from './connection.js';
import { migrateToLatest } from './migrate.js';
import { createRepositoryContext, SqliteUnitOfWork } from './repositories.js';
import { seedDatabase } from './seed.js';
import type { Database } from './schema.js';

const address = { recipient: '演示用户', phone: '13800000000', line1: '演示路 1 号', city: '上海' };

describe('minimal commerce vertical slice', () => {
  let db: Kysely<Database>;
  let gateway: DemoPaymentGateway;
  let service: CommerceService;
  let clock: Date;

  beforeEach(async () => {
    db = openDatabase({ filename: ':memory:' });
    await migrateToLatest(db);
    await seedDatabase(db);
    gateway = new DemoPaymentGateway();
    clock = new Date('2026-08-10T10:00:00.000Z');
    let sequence = 0;
    service = new CommerceService({ unitOfWork: new SqliteUnitOfWork(db), paymentGateway: gateway, now: () => clock, id: () => `00000000-0000-4000-8000-${String(++sequence).padStart(12,'0')}` });
  });
  afterEach(async () => db.destroy());

  it('supports catalog and cart add/update/remove', async () => {
    const products = await service.listProducts('store-main');
    expect(products[0]?.variants.map((variant) => variant.available)).toEqual([25, 10]);
    let cart = await service.addCartItem('member-demo','variant-starter-small',2);
    expect(cart.subtotalMinor).toBe(10000);
    cart = await service.updateCartItem('member-demo',cart.items[0]!.id,3);
    expect(cart.items[0]).toMatchObject({ quantity: 3, lineTotalMinor: 15000 });
    cart = await service.removeCartItem('member-demo',cart.items[0]!.id);
    expect(cart.items).toHaveLength(0);
  });

  it('atomically snapshots checkout and reserves stock with idempotency', async () => {
    await service.addCartItem('member-demo','variant-starter-small',2);
    const order = await service.checkout({ memberId: 'member-demo', storeId: 'store-main', address, idempotencyKey: 'checkout-1' });
    await db.updateTable('product_variants').set({ price_minor: 9999 }).where('id','=','variant-starter-small').execute();
    const repeated = await service.checkout({ memberId: 'member-demo', storeId: 'store-main', address, idempotencyKey: 'checkout-1' });
    expect(repeated.id).toBe(order.id);
    expect(repeated.items[0]).toMatchObject({ skuSnapshot: 'KIT-S', unitPriceMinor: 5000, quantity: 2, lineTotalMinor: 10000 });
    expect(repeated.shippingAddress).toEqual(address);
    expect(await createRepositoryContext(db).inventory.find('store-main','variant-starter-small')).toMatchObject({ onHand: 25, reserved: 2, version: 1 });
    expect(await db.selectFrom('orders').select(({ fn }) => fn.countAll<number>().as('count')).executeTakeFirstOrThrow()).toEqual({ count: 1 });
    expect(await db.selectFrom('cart_items').selectAll().execute()).toHaveLength(0);
  });

  it('consumes reserved stock once after simulated payment success', async () => {
    await service.addCartItem('member-demo','variant-starter-small',2);
    const order = await service.checkout({ memberId: 'member-demo', storeId: 'store-main', address, idempotencyKey: 'checkout-pay' });
    const paid = await service.pay({ memberId: 'member-demo', orderId: order.id, idempotencyKey: 'callback-pay' });
    const repeated = await service.pay({ memberId: 'member-demo', orderId: order.id, idempotencyKey: 'callback-pay' });
    expect(paid.status).toBe('paid');
    expect(repeated.paymentStatus).toBe('succeeded');
    expect(gateway.calls).toHaveLength(1);
    expect(await createRepositoryContext(db).inventory.find('store-main','variant-starter-small')).toMatchObject({ onHand: 23, reserved: 0, version: 2 });
  });

  it('releases reservations once on member cancellation', async () => {
    await service.addCartItem('member-demo','variant-starter-large',3);
    const order = await service.checkout({ memberId: 'member-demo', storeId: 'store-main', address, idempotencyKey: 'checkout-cancel' });
    const convertedCart = await db.selectFrom('orders').select('cart_id').where('id','=',order.id).executeTakeFirstOrThrow();
    await db.insertInto('cart_items').values({ id:'legacy-converted-item',cart_id:convertedCart.cart_id!,variant_id:'variant-starter-large',quantity:3 }).execute();
    await service.cancel('member-demo',order.id,'cancel-1');
    await db.insertInto('cart_items').values({ id:'legacy-after-cancel',cart_id:convertedCart.cart_id!,variant_id:'variant-starter-large',quantity:3 }).execute();
    const repeated = await service.cancel('member-demo',order.id,'cancel-1');
    expect(repeated.status).toBe('cancelled');
    expect(await createRepositoryContext(db).inventory.find('store-main','variant-starter-large')).toMatchObject({ onHand: 10, reserved: 0, version: 2 });
    expect(await db.selectFrom('cart_items').selectAll().execute()).toHaveLength(0);
  });

  it('cancels expired pending orders and releases stock', async () => {
    await service.addCartItem('member-demo','variant-starter-large',1);
    const order = await service.checkout({ memberId: 'member-demo', storeId: 'store-main', address, idempotencyKey: 'checkout-timeout' });
    clock = new Date('2026-08-10T10:16:00.000Z');
    expect(await service.expirePending()).toBe(1);
    expect(await service.expirePending()).toBe(0);
    expect((await service.order('member-demo',order.id)).status).toBe('cancelled');
    expect(await createRepositoryContext(db).inventory.find('store-main','variant-starter-large')).toMatchObject({ onHand: 10, reserved: 0 });
  });

  it('rolls back checkout when requested stock is unavailable', async () => {
    await service.addCartItem('member-demo','variant-starter-large',11);
    await expect(service.checkout({ memberId: 'member-demo', storeId: 'store-main', address, idempotencyKey: 'checkout-oos' })).rejects.toEqual(expect.objectContaining<Partial<CommerceError>>({ code: 'OUT_OF_STOCK' }));
    expect(await db.selectFrom('orders').select('id').execute()).toHaveLength(0);
    expect(await createRepositoryContext(db).inventory.find('store-main','variant-starter-large')).toMatchObject({ reserved: 0 });
  });
});
