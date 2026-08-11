import { CommerceService, DemoPaymentGateway } from '@ecommerce/application';
import { migrateToLatest, openDatabase, seedDatabase, SqliteUnitOfWork } from '@ecommerce/database';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Kysely } from 'kysely';
import type { Database } from '@ecommerce/database';
import { createApp } from './app.js';

describe('commerce HTTP API', () => {
  let db: Kysely<Database>;
  let app: ReturnType<typeof createApp>;
  beforeEach(async () => {
    db = openDatabase({ filename: ':memory:' });
    await migrateToLatest(db); await seedDatabase(db);
    app = createApp(new CommerceService({ unitOfWork: new SqliteUnitOfWork(db), paymentGateway: new DemoPaymentGateway(), now: () => new Date('2026-08-10T10:00:00.000Z') }));
  });
  afterEach(async () => { await app.close(); await db.destroy(); });

  it('serves the browser commerce path from catalog through payment', async () => {
    const products = await app.inject({ method:'GET',url:'/api/products' });
    expect(products.statusCode).toBe(200);
    expect(products.json()[0].variants[0]).toMatchObject({ sku:'KIT-S',available:25 });
    expect((await app.inject({ method:'GET',url:'/api/products/product-starter-kit' })).statusCode).toBe(200);
    expect((await app.inject({ method:'POST',url:'/api/cart/items',payload:{ variantId:'variant-starter-small',quantity:2 } })).statusCode).toBe(200);
    const checkout = await app.inject({ method:'POST',url:'/api/checkout',payload:{ idempotencyKey:'api-checkout',address:{ recipient:'演示用户',phone:'13800000000',line1:'演示路 1 号',city:'上海' } } });
    expect(checkout.statusCode).toBe(201);
    const orderId = checkout.json().id as string;
    const payment = await app.inject({ method:'POST',url:`/api/orders/${orderId}/pay`,payload:{ idempotencyKey:'api-payment' } });
    expect(payment.statusCode).toBe(200);
    expect(payment.json()).toMatchObject({ status:'paid',paymentStatus:'succeeded' });
    expect((await app.inject({ method:'GET',url:`/api/orders/${orderId}` })).json().items[0]).toMatchObject({ unitPriceMinor:5000,quantity:2 });
  });

  it('returns useful validation and conflict responses', async () => {
    expect((await app.inject({ method:'POST',url:'/api/cart/items',payload:{ variantId:'variant-starter-small',quantity:0 } })).statusCode).toBe(400);
    await app.inject({ method:'POST',url:'/api/cart/items',payload:{ variantId:'variant-starter-large',quantity:11 } });
    const response = await app.inject({ method:'POST',url:'/api/checkout',payload:{ idempotencyKey:'api-oos',address:{ recipient:'演示用户',phone:'13800000000',line1:'演示路 1 号',city:'上海' } } });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error:'OUT_OF_STOCK' });
  });

  it('removes the selected cart item from the response and SQLite', async () => {
    const added = await app.inject({ method:'POST',url:'/api/cart/items',payload:{ variantId:'variant-starter-small',quantity:2 } });
    const itemId = added.json().items[0].id as string;

    const removed = await app.inject({ method:'DELETE',url:`/api/cart/items/${itemId}` });

    expect(removed.statusCode).toBe(200);
    expect(removed.json()).toMatchObject({ items:[],subtotalMinor:0 });
    expect(await db.selectFrom('cart_items').selectAll().where('id','=',itemId).executeTakeFirst()).toBeUndefined();
    expect(await db.selectFrom('carts').select(['status']).where('member_id','=','member-demo').executeTakeFirstOrThrow()).toEqual({ status:'active' });
    expect(await db.selectFrom('inventories').select(['on_hand','reserved']).where('store_id','=','store-main').where('variant_id','=','variant-starter-small').executeTakeFirstOrThrow()).toEqual({ on_hand:25,reserved:0 });
  });

});
