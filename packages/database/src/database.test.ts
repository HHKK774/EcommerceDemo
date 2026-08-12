import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Kysely } from 'kysely';
import { assertForeignKeys, openDatabase } from './connection.js';
import { migrateToLatest } from './migrate.js';
import { createRepositoryContext, SqliteUnitOfWork } from './repositories.js';
import { seedDatabase } from './seed.js';
import type { Database } from './schema.js';

describe('database foundation', () => {
  let db: Kysely<Database>;
  beforeEach(async () => {
    db = openDatabase({ filename: ':memory:' });
    await migrateToLatest(db);
  });
  afterEach(async () => db.destroy());

  it('migrates an empty database and safely reruns migrations', async () => {
    await assertForeignKeys(db);
    await migrateToLatest(db);
    const tables = await db.introspection.getTables();
    expect(tables.map((table) => table.name)).toEqual(expect.arrayContaining([
      'members','member_levels','auth_identities','stores','categories','products',
      'phone_verification_challenges',
      'product_variants','inventories','carts','orders','order_items','payments',
      'order_status_history','outbox_events',
      'balance_accounts','balance_ledger','point_accounts','point_ledger','recharge_orders',
      'coupon_definitions','member_coupons','order_adjustments',
    ]));
  });

  it('seeds repeatedly without duplicating or drifting fixed fixtures', async () => {
    await seedDatabase(db);
    await seedDatabase(db);
    expect(await db.selectFrom('member_levels').select(({ fn }) => fn.countAll<number>().as('count')).executeTakeFirstOrThrow()).toEqual({ count: 4 });
    expect(await db.selectFrom('members').select(({ fn }) => fn.countAll<number>().as('count')).executeTakeFirstOrThrow()).toEqual({ count: 1 });
    expect(await db.selectFrom('inventory_movements').select(({ fn }) => fn.countAll<number>().as('count')).executeTakeFirstOrThrow()).toEqual({ count: 2 });
    expect(await db.selectFrom('balance_accounts').select(({ fn }) => fn.countAll<number>().as('count')).executeTakeFirstOrThrow()).toEqual({ count: 1 });
    expect(await db.selectFrom('member_coupons').select(({ fn }) => fn.countAll<number>().as('count')).executeTakeFirstOrThrow()).toEqual({ count: 1 });
    expect(await createRepositoryContext(db).inventory.find('store-main','variant-starter-small')).toMatchObject({ onHand: 25, reserved: 0, version: 0 });
  });

  it('enforces monetary, stock, identity, and referential constraints', async () => {
    await seedDatabase(db);
    await expect(db.insertInto('product_variants').values({ id: 'bad', product_id: 'product-starter-kit', sku: 'BAD', name: 'Bad', price_minor: -1, compare_at_minor: null, status: 'active' }).execute()).rejects.toThrow();
    await expect(db.updateTable('inventories').set({ reserved: 26 }).where('store_id','=','store-main').where('variant_id','=','variant-starter-small').execute()).rejects.toThrow();
    await expect(db.insertInto('auth_identities').values({ id: 'duplicate', member_id: 'member-demo', provider: 'demo', provider_subject: 'demo-member', verified_at: null }).execute()).rejects.toThrow();
    await expect(db.deleteFrom('member_levels').where('id','=','level-normal').execute()).rejects.toThrow();
  });

  it('commits repository work and makes inventory business keys idempotent', async () => {
    await seedDatabase(db);
    const uow = new SqliteUnitOfWork(db);
    await uow.withTransaction(async ({ inventory }) => {
      await inventory.adjust({ storeId: 'store-main', variantId: 'variant-starter-small', onHandDelta: 0, reservedDelta: 2, reason: 'checkout reservation', businessKey: 'checkout:1' });
      await inventory.adjust({ storeId: 'store-main', variantId: 'variant-starter-small', onHandDelta: 0, reservedDelta: 2, reason: 'checkout reservation', businessKey: 'checkout:1' });
    });
    expect(await createRepositoryContext(db).inventory.find('store-main','variant-starter-small')).toMatchObject({ reserved: 2, version: 1 });
  });

  it('rolls back all repository changes when transactional work fails', async () => {
    await seedDatabase(db);
    const uow = new SqliteUnitOfWork(db);
    await expect(uow.withTransaction(async ({ inventory }) => {
      await inventory.adjust({ storeId: 'store-main', variantId: 'variant-starter-small', onHandDelta: 0, reservedDelta: 3, reason: 'rollback test', businessKey: 'rollback:1' });
      throw new Error('force rollback');
    })).rejects.toThrow('force rollback');
    expect(await createRepositoryContext(db).inventory.find('store-main','variant-starter-small')).toMatchObject({ reserved: 0, version: 0 });
    expect(await db.selectFrom('inventory_movements').select('id').where('business_key','=','rollback:1').executeTakeFirst()).toBeUndefined();
  });
});
