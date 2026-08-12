import {
  CommerceService,
  CustomWorkService,
  DemoLogisticsGateway,
  DemoMessageGateway,
  DemoObjectStorage,
  DemoPaymentGateway,
} from '@ecommerce/application';
import type { Kysely } from 'kysely';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase } from './connection.js';
import { SqliteCustomWorkUnitOfWork } from './custom-work-repository.js';
import { migrateToLatest } from './migrate.js';
import * as reconcileCustomOrderCancellations from './migrations/005_reconcile_custom_order_cancellations.js';
import { SqliteUnitOfWork } from './repositories.js';
import type { Database } from './schema.js';
import { seedDatabase } from './seed.js';

const selections = {
  base_size: 'small',
  difficulty: 'standard',
  rush: 'normal',
  packaging: 'basic',
  design: 'none',
  shipping: 'pickup',
} as const;

describe('custom order cancellation synchronization', () => {
  let db: Kysely<Database>;
  let clock: Date;
  let custom: CustomWorkService;
  let commerce: CommerceService;

  beforeEach(async () => {
    db = openDatabase({ filename: ':memory:' });
    await migrateToLatest(db);
    await seedDatabase(db);
    clock = new Date('2026-08-11T10:00:00.000Z');
    const paymentGateway = new DemoPaymentGateway();
    const storage = new DemoObjectStorage();
    custom = new CustomWorkService({
      unitOfWork: new SqliteCustomWorkUnitOfWork(db, storage),
      paymentGateway,
      objectStorage: storage,
      logistics: new DemoLogisticsGateway(),
      messages: new DemoMessageGateway(),
      now: () => clock,
    });
    commerce = new CommerceService({
      unitOfWork: new SqliteUnitOfWork(db),
      paymentGateway,
      now: () => clock,
    });
  });

  afterEach(async () => db.destroy());

  async function createCustom(key: string) {
    return custom.create({
      memberId: 'member-demo',
      storeId: 'store-main',
      serviceTypeId: 'custom-basic',
      requirement: { subject: key },
      selections,
      deliveryMethod: 'pickup',
      idempotencyKey: key,
    });
  }

  it.each([
    ['member cancellation', async (orderId: string) => commerce.cancel('member-demo', orderId, 'member-cancel')],
    ['payment timeout', async () => { clock = new Date('2026-08-11T10:16:00.000Z'); return commerce.expirePending(); }],
  ])('keeps the custom extension synchronized after %s', async (_label, cancel) => {
    const created = await createCustom(`sync-${_label}`);

    await cancel(created.orderId);

    const genericOrder = await commerce.order('member-demo', created.orderId);
    const customOrder = await custom.order('member-demo', created.id);
    expect(genericOrder.status).toBe('cancelled');
    expect(customOrder.status).toBe('cancelled');
    expect(customOrder.paymentStatus).toBe('cancelled');
    expect(customOrder.progress.at(-1)).toMatchObject({
      fromStatus: 'pending_payment',
      toStatus: 'cancelled',
    });
  });

  it('idempotently repairs custom rows left pending by an earlier generic cancellation', async () => {
    const created = await createCustom('repair-existing-mismatch');
    await db.updateTable('payments').set({ status:'cancelled' }).where('order_id','=',created.orderId).execute();
    await db.updateTable('orders').set({ status:'cancelled',updated_at:'2026-08-11T10:16:00.000Z' }).where('id','=',created.orderId).execute();
    await db.updateTable('custom_orders').set({ status:'pending_acceptance' }).where('id','=',created.id).execute();

    await reconcileCustomOrderCancellations.up(db as Kysely<unknown>);
    await reconcileCustomOrderCancellations.up(db as Kysely<unknown>);

    const repaired = await custom.order('member-demo', created.id);
    expect(repaired.status).toBe('cancelled');
    expect(repaired.progress.filter((item) => item.toStatus === 'cancelled')).toEqual([
      expect.objectContaining({ fromStatus:'pending_acceptance',actorType:'system' }),
    ]);
  });
});
