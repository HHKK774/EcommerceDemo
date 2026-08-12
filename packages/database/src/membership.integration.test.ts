import { CommerceService, DemoAuthGateway, DemoPaymentGateway, DemoSmsGateway, MembershipService } from '@ecommerce/application';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Kysely } from 'kysely';
import { migrateToLatest, openDatabase, seedDatabase, SqliteUnitOfWork, type Database } from './index.js';

describe('membership and benefits integration', () => {
  let db: Kysely<Database>;
  let membership: MembershipService;
  let commerce: CommerceService;
  const now = () => new Date('2026-08-11T12:00:00.000Z');
  beforeEach(async () => {
    db=openDatabase({filename:':memory:'}); await migrateToLatest(db); await seedDatabase(db);
    const unitOfWork=new SqliteUnitOfWork(db); const paymentGateway=new DemoPaymentGateway();
    membership=new MembershipService({unitOfWork,paymentGateway,authGateway:new DemoAuthGateway(),smsGateway:new DemoSmsGateway(),now});
    commerce=new CommerceService({unitOfWork,paymentGateway,now});
  });
  afterEach(async()=>db.destroy());

  it('binds simulated phone and WeChat identities idempotently', async () => {
    await membership.sendPhoneCode('13800000000');
    expect(await db.selectFrom('phone_verification_challenges').select(['phone','status','delivery_id']).executeTakeFirstOrThrow()).toMatchObject({phone:'13800000000',status:'delivered',delivery_id:expect.stringMatching(/^demo-sms:/)});
    const unitOfWork=new SqliteUnitOfWork(db),paymentGateway=new DemoPaymentGateway();
    membership=new MembershipService({unitOfWork,paymentGateway,authGateway:new DemoAuthGateway(),smsGateway:new DemoSmsGateway(),now});
    await membership.login({provider:'phone',phone:'13800000000',code:'123456',memberId:'member-demo'});
    expect(await db.selectFrom('phone_verification_challenges').select(['status','consumed_at']).where('phone','=','13800000000').executeTakeFirstOrThrow()).toMatchObject({status:'consumed',consumed_at:now().toISOString()});
    await membership.login({provider:'wechat',code:'demo-member',memberId:'member-demo'});
    await membership.sendPhoneCode('13800000000');
    await membership.login({provider:'phone',phone:'13800000000',code:'123456',memberId:'member-demo'});
    expect(await db.selectFrom('auth_identities').select(({fn})=>fn.countAll<number>().as('count')).where('provider','in',['phone','wechat']).executeTakeFirstOrThrow()).toEqual({count:2});
  });

  it('rejects an expired persisted phone challenge',async()=>{
    await membership.sendPhoneCode('13800000001');
    await db.updateTable('phone_verification_challenges').set({expires_at:'2026-08-11T11:59:59.000Z'}).where('phone','=','13800000001').execute();
    await expect(membership.login({provider:'phone',phone:'13800000001',code:'123456',memberId:'member-demo'})).rejects.toThrow('Invalid or expired');
    expect((await db.selectFrom('phone_verification_challenges').select('status').where('phone','=','13800000001').executeTakeFirstOrThrow()).status).toBe('delivered');
  });

  it('makes concurrent recharge callbacks idempotent and keeps money auditable', async () => {
    const [first,second]=await Promise.all([
      membership.recharge({memberId:'member-demo',amountMinor:5000,idempotencyKey:'recharge-1'}),
      membership.recharge({memberId:'member-demo',amountMinor:5000,idempotencyKey:'recharge-1'}),
    ]);
    expect(first.id).toBe(second.id); expect(first.status).toBe('succeeded');
    const overview=await membership.overview('member-demo');
    expect(overview).toMatchObject({balanceMinor:5000,points:50,member:{level:{code:'silver'},cumulativeRechargeMinor:5000}});
    expect(await db.selectFrom('balance_ledger').selectAll().where('business_key','=',`balance:recharge:${first.id}`).execute()).toHaveLength(1);
    expect((await db.selectFrom('balance_ledger').select('amount_minor').where('member_id','=','member-demo').execute()).reduce((sum,row)=>sum+row.amount_minor,0)).toBe(overview.balanceMinor);
  });

  it('spends earliest-expiring points once and credits exact fen', async () => {
    await membership.recharge({memberId:'member-demo',amountMinor:20000,idempotencyKey:'recharge-points'});
    const [first,second]=await Promise.all([
      membership.redeemPoints({memberId:'member-demo',points:100,idempotencyKey:'redeem-1'}),
      membership.redeemPoints({memberId:'member-demo',points:100,idempotencyKey:'redeem-1'}),
    ]);
    expect(first.points).toBe(100); expect(second.points).toBe(100);
    expect(first.balanceMinor).toBe(20100);
    expect(await db.selectFrom('point_ledger').selectAll().where('business_key','=','redeem:redeem-1').execute()).toHaveLength(1);
  });

  it('expires earned point batches without allowing stale value', async () => {
    await db.updateTable('point_accounts').set({balance:40}).where('member_id','=','member-demo').execute();
    await db.insertInto('point_ledger').values({id:'expired-batch',member_id:'member-demo',points:40,balance_after:40,remaining_points:40,type:'adjustment',reference_type:'test',reference_id:'expiry',business_key:'test:expiry',expires_at:'2026-08-10T00:00:00.000Z',created_at:'2025-08-10T00:00:00.000Z'}).execute();
    const overview=await membership.overview('member-demo');
    expect(overview.points).toBe(0);
    expect(await db.selectFrom('point_ledger').select(['points','type']).where('business_key','=','expire:expired-batch').executeTakeFirstOrThrow()).toEqual({points:-40,type:'expiry'});
  });

  it('snapshots level and coupon discounts, prevents coupon reuse, and consumes benefits once on payment', async () => {
    await membership.recharge({memberId:'member-demo',amountMinor:5000,idempotencyKey:'level-up'});
    await commerce.addCartItem('member-demo','variant-starter-large',1);
    const order=await commerce.checkout({memberId:'member-demo',storeId:'store-main',couponId:'member-coupon-welcome',idempotencyKey:'benefit-order',address:{recipient:'演示用户',phone:'13800000000',line1:'演示路 1 号',city:'上海'}});
    expect(order).toMatchObject({subtotalMinor:10000,discountMinor:700,totalMinor:9300});
    expect(order.adjustments).toEqual(expect.arrayContaining([expect.objectContaining({type:'member_discount',amountMinor:200}),expect.objectContaining({type:'coupon',amountMinor:500})]));
    await commerce.addCartItem('member-demo','variant-starter-small',1);
    await expect(commerce.checkout({memberId:'member-demo',storeId:'store-main',couponId:'member-coupon-welcome',idempotencyKey:'reuse-coupon',address:{recipient:'演示用户',phone:'13800000000',line1:'演示路 1 号',city:'上海'}})).rejects.toThrow('Coupon');
    const paid=await commerce.pay({memberId:'member-demo',orderId:order.id,idempotencyKey:'pay-benefit'});
    await commerce.pay({memberId:'member-demo',orderId:order.id,idempotencyKey:'pay-benefit'});
    expect(paid.status).toBe('paid');
    expect(await db.selectFrom('member_coupons').select(['status','used_order_id']).where('id','=','member-coupon-welcome').executeTakeFirstOrThrow()).toEqual({status:'used',used_order_id:order.id});
    expect(await db.selectFrom('point_ledger').selectAll().where('business_key','=',`points:order:${order.id}`).execute()).toHaveLength(1);
  });

  it('releases a reserved coupon when its order is cancelled', async () => {
    await commerce.addCartItem('member-demo','variant-starter-small',1);
    const order=await commerce.checkout({memberId:'member-demo',storeId:'store-main',couponId:'member-coupon-welcome',idempotencyKey:'cancel-benefit',address:{recipient:'演示用户',phone:'13800000000',line1:'演示路 1 号',city:'上海'}});
    await commerce.cancel('member-demo',order.id,'cancel-benefit');
    expect(await db.selectFrom('member_coupons').select(['status','reserved_order_id']).where('id','=','member-coupon-welcome').executeTakeFirstOrThrow()).toEqual({status:'available',reserved_order_id:null});
  });

  it('debits balance atomically and audits a repeated order payment once', async () => {
    await membership.recharge({memberId:'member-demo',amountMinor:10000,idempotencyKey:'balance-funding'});
    await commerce.addCartItem('member-demo','variant-starter-small',1);
    const order=await commerce.checkout({memberId:'member-demo',storeId:'store-main',idempotencyKey:'balance-order',address:{recipient:'演示用户',phone:'13800000000',line1:'演示路 1 号',city:'上海'}});
    const [first,second]=await Promise.all([
      commerce.pay({memberId:'member-demo',orderId:order.id,idempotencyKey:'balance-pay',paymentMethod:'balance'}),
      commerce.pay({memberId:'member-demo',orderId:order.id,idempotencyKey:'balance-pay',paymentMethod:'balance'}),
    ]);
    expect(first.status).toBe('paid'); expect(second.status).toBe('paid');
    expect((await membership.overview('member-demo')).balanceMinor).toBe(10000-order.totalMinor);
    expect(await db.selectFrom('balance_ledger').selectAll().where('business_key','=',`balance:order:${order.id}`).execute()).toHaveLength(1);
  });
});
