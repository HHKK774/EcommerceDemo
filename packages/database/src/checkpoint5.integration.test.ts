import { Checkpoint5Error, Checkpoint5Service, DemoPayoutGateway } from '@ecommerce/application';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Kysely } from 'kysely';
import { openDatabase } from './connection.js';
import { migrateToLatest } from './migrate.js';
import { seedDatabase } from './seed.js';
import type { Database } from './schema.js';
import { SqliteCheckpoint5Repository } from './checkpoint5-repository.js';
import * as reconcileStoragePickupRequests from './migrations/007_reconcile_storage_pickup_requests.js';

describe('checkpoint 5 consignment, storage, and verification',()=>{
  let db:Kysely<Database>;let service:Checkpoint5Service;let now:string;
  beforeEach(async()=>{db=openDatabase({filename:':memory:'});await migrateToLatest(db);await seedDatabase(db);now='2026-08-12T10:00:00.000Z';service=new Checkpoint5Service(new SqliteCheckpoint5Repository(db),new DemoPayoutGateway(),()=>now)});
  afterEach(async()=>db.destroy());

  it('reviews, lists, settles with configured commission, credits balance, and withdraws idempotently',async()=>{
    const applied=await service.applyConsignment({memberId:'member-demo',storeId:'store-main',item:{name:'星空画',size:'20x20',imageUrl:'local://star.jpg',note:'完整'},askingPriceMinor:10000,idempotencyKey:'cs-apply'});
    expect(applied).toMatchObject({status:'pending_review',commissionBps:1000});
    expect((await service.applyConsignment({memberId:'member-demo',storeId:'store-main',item:{name:'ignored',size:'x',imageUrl:'',note:''},askingPriceMinor:10000,idempotencyKey:'cs-apply'})).id).toBe(applied.id);
    const listed=await service.reviewConsignment({id:applied.id,approved:true,note:'24 小时内审核通过',staffId:'staff-manager-main',businessKey:'cs-review'});
    expect(listed.status).toBe('listed');expect(listed.expiresAt).toBe('2026-11-10T10:00:00.000Z');
    const sold=await service.sellConsignment({id:applied.id,saleAmountMinor:10000,businessKey:'cs-sale'});
    expect(sold).toMatchObject({status:'sold',settlement:{saleAmountMinor:10000,commissionMinor:1000,netMinor:9000}});
    expect((await service.sellConsignment({id:applied.id,saleAmountMinor:10000,businessKey:'cs-sale'})).history).toHaveLength(3);
    expect(await db.selectFrom('balance_accounts').select('balance_minor').where('member_id','=','member-demo').executeTakeFirstOrThrow()).toEqual({balance_minor:9000});
    expect(await db.selectFrom('balance_ledger').select(['amount_minor','balance_after_minor','type','reference_type']).where('reference_id','=',applied.id).executeTakeFirstOrThrow()).toEqual({amount_minor:9000,balance_after_minor:9000,type:'adjustment',reference_type:'consignment'});
    const withdrawal=await service.withdraw({memberId:'member-demo',amountMinor:1000,channel:'wechat',account:'openid-demo',idempotencyKey:'wd-1'});expect(withdrawal).toMatchObject({amountMinor:1000,status:'succeeded',providerRequestId:expect.stringMatching(/^payout_/)});
    expect((await service.withdraw({memberId:'member-demo',amountMinor:1000,channel:'wechat',account:'openid-demo',idempotencyKey:'wd-1'})).id).toBe(withdrawal.id);
    expect(await db.selectFrom('balance_accounts').select('balance_minor').where('member_id','=','member-demo').executeTakeFirstOrThrow()).toEqual({balance_minor:8000});
    expect(()=>service.withdraw({memberId:'member-demo',amountMinor:999,channel:'alipay',account:'demo',idempotencyKey:'wd-small'})).toThrow(Checkpoint5Error);
  });

  it('handles consignment rejection, renewal, expiry, return and illegal transitions',async()=>{
    const rejected=await service.applyConsignment({memberId:'member-demo',storeId:'store-main',item:{name:'损坏品',size:'10x10',imageUrl:'',note:''},askingPriceMinor:2000,idempotencyKey:'reject-apply'});
    expect(await service.reviewConsignment({id:rejected.id,approved:false,note:'边角破损',staffId:'staff-manager-main',businessKey:'reject-review'})).toMatchObject({status:'rejected',reviewNote:'边角破损'});
    await expect(service.sellConsignment({id:rejected.id,saleAmountMinor:2000,businessKey:'reject-sell'})).rejects.toMatchObject({code:'INVALID_STATE'});
    const active=await service.applyConsignment({memberId:'member-demo',storeId:'store-main',item:{name:'续期品',size:'10x10',imageUrl:'',note:''},askingPriceMinor:3000,idempotencyKey:'renew-apply'});await service.reviewConsignment({id:active.id,approved:true,note:'ok',staffId:'staff-manager-main',businessKey:'renew-review'});
    await db.updateTable('consignments').set({expires_at:'2026-08-18T10:00:00.000Z'}).where('id','=',active.id).execute();expect((await service.expire()).consignments).toBe(0);expect(await db.selectFrom('outbox_events').selectAll().where('event_type','=','consignment.expiry_7d').execute()).toHaveLength(1);
    await db.updateTable('consignments').set({expires_at:'2026-08-12T09:59:59.000Z'}).where('id','=',active.id).execute();expect((await service.expire()).consignments).toBe(1);expect((await service.consignments('member-demo')).find(x=>x.id===active.id)?.status).toBe('expired');
    const renewed=await service.renewConsignment({id:active.id,businessKey:'renew-action'});expect(renewed).toMatchObject({status:'listed',history:expect.arrayContaining([expect.objectContaining({action:'renew',feeMinor:500})])});
    expect((await service.requestConsignmentReturn({id:active.id,businessKey:'return-action'})).status).toBe('return_requested');
  });

  it('creates a credential, renews storage, marks overdue, and verifies pickup once',async()=>{
    const storage=await service.applyStorage({memberId:'member-demo',storeId:'store-main',item:{name:'寄存成品',size:'30x30',imageUrl:'local://stored.jpg',note:''},days:30,idempotencyKey:'st-apply'});expect(storage.feeMinor).toBe(1500);
    const stored=await service.reviewStorage({id:storage.id,approved:true,note:'已入柜',staffId:'staff-manager-main',businessKey:'st-review'});expect(stored).toMatchObject({status:'stored',credentialNumber:`CR-${storage.number}`});
    const renewed=await service.renewStorage({id:storage.id,days:10,businessKey:'st-renew'});expect(renewed).toMatchObject({feeMinor:2200,renewals:[{days:10,feeMinor:700,newExpiresAt:'2026-09-21T10:00:00.000Z'}]});
    await db.updateTable('storages').set({expires_at:'2026-08-14T10:00:00.000Z'}).where('id','=',storage.id).execute();expect((await service.expire()).storages).toBe(0);expect(await db.selectFrom('outbox_events').selectAll().where('event_type','=','storage.expiry_3d').execute()).toHaveLength(1);
    await db.updateTable('storages').set({expires_at:'2026-08-12T09:00:00.000Z'}).where('id','=',storage.id).execute();expect((await service.expire()).storages).toBe(1);expect((await service.storages('member-demo'))[0]?.status).toBe('overdue');
    const token=await service.issueToken({memberId:'member-demo',storeId:'store-main',targetType:'storage_pickup',targetId:storage.id,idempotencyKey:'token-storage'});expect(Date.parse(token.expiresAt)-Date.parse(now)).toBe(900000);
    expect((await service.storages('member-demo'))[0]).toMatchObject({status:'overdue',feeMinor:2200,history:expect.not.arrayContaining([expect.objectContaining({action:'request_pickup'})])});
    expect(await service.previewStoragePickup({token:token.token,storeId:'store-main',verifierId:'staff-manager-main'})).toMatchObject({id:storage.id,status:'overdue'});expect(await db.selectFrom('storage_pickup_confirmations').selectAll().execute()).toHaveLength(0);
    const handedOver=await service.storeConfirmStoragePickup({token:token.token,storeId:'store-main',verifierId:'staff-manager-main',requestKey:'store-confirm-storage'});expect(handedOver).toMatchObject({status:'pending_member',storage:{id:storage.id,status:'overdue',pickupConfirmation:{status:'pending_member'}}});
    expect((await service.storages('member-demo'))[0]?.status).toBe('overdue');
    const verified=await service.memberConfirmStoragePickup({confirmationId:handedOver.id,memberId:'member-demo',requestKey:'member-confirm-storage'});expect(verified).toMatchObject({status:'confirmed',storage:{status:'picked_up',feeMinor:2300,history:expect.arrayContaining([expect.objectContaining({action:'verify_pickup',feeMinor:100})])}});
    expect((await service.memberConfirmStoragePickup({confirmationId:handedOver.id,memberId:'member-demo',requestKey:'member-confirm-storage'})).status).toBe('confirmed');
  });

  it('audits expired token, wrong store, wrong type, and missing permission failures',async()=>{
    await db.insertInto('stores').values({id:'store-alt',code:'ALT',name:'另一门店',status:'active',created_at:now,updated_at:now}).execute();
    const storage=await service.applyStorage({memberId:'member-demo',storeId:'store-main',item:{name:'核销错误矩阵',size:'10x10',imageUrl:'',note:''},days:10,idempotencyKey:'matrix-apply'});await service.reviewStorage({id:storage.id,approved:true,note:'ok',staffId:'staff-manager-main',businessKey:'matrix-review'});
    const wrongType=await service.issueToken({memberId:'member-demo',storeId:'store-main',targetType:'storage_pickup',targetId:storage.id,idempotencyKey:'matrix-type'});
    await expect(service.verify({token:wrongType.token,expectedType:'coupon',storeId:'store-main',verifierId:'staff-manager-main',requestKey:'matrix-type-verify'})).rejects.toMatchObject({code:'WRONG_TYPE'});
    const wrongTarget=await service.issueToken({memberId:'member-demo',storeId:'store-main',targetType:'storage_pickup',targetId:storage.id,idempotencyKey:'matrix-target'});
    await expect(service.verify({token:wrongTarget.token,expectedType:'storage_pickup',expectedTargetId:'another-storage',storeId:'store-main',verifierId:'staff-manager-main',requestKey:'matrix-target-verify'})).rejects.toMatchObject({code:'WRONG_TARGET'});
    const wrongStore=await service.issueToken({memberId:'member-demo',storeId:'store-main',targetType:'storage_pickup',targetId:storage.id,idempotencyKey:'matrix-store'});
    await expect(service.verify({token:wrongStore.token,expectedType:'storage_pickup',storeId:'store-alt',verifierId:'staff-manager-main',requestKey:'matrix-store-verify'})).rejects.toMatchObject({code:'WRONG_STORE'});
    const forbidden=await service.issueToken({memberId:'member-demo',storeId:'store-main',targetType:'storage_pickup',targetId:storage.id,idempotencyKey:'matrix-permission'});
    await expect(service.verify({token:forbidden.token,expectedType:'storage_pickup',storeId:'store-main',verifierId:'staff-maker-lin',requestKey:'matrix-permission-verify'})).rejects.toMatchObject({code:'FORBIDDEN'});
    const expired=await service.issueToken({memberId:'member-demo',storeId:'store-main',targetType:'storage_pickup',targetId:storage.id,idempotencyKey:'matrix-expired'});now='2026-08-12T10:16:00.000Z';
    await expect(service.verify({token:expired.token,expectedType:'storage_pickup',storeId:'store-main',verifierId:'staff-manager-main',requestKey:'matrix-expired-verify'})).rejects.toMatchObject({code:'TOKEN_EXPIRED'});
    expect(await service.logs({result:'failed'})).toHaveLength(5);
    expect(await service.exportCsv({requesterId:'staff-manager-main',result:'failed'})).toContain('Token has expired');await expect(service.exportCsv({requesterId:'staff-maker-lin'})).rejects.toMatchObject({code:'FORBIDDEN'});
  });

  it('copies completed custom-work snapshots without repeated item entry',async()=>{
    await db.insertInto('orders').values({id:'order-transfer',order_number:'O-TRANSFER',member_id:'member-demo',store_id:'store-main',cart_id:null,type:'custom',status:'completed',currency:'CNY',subtotal_minor:6000,discount_minor:0,total_minor:6000,shipping_address_json:null,idempotency_key:'order-transfer',expires_at:null,created_at:now,updated_at:now}).execute();
    await db.insertInto('custom_orders').values({id:'custom-transfer',order_id:'order-transfer',service_type_id:'custom-basic',requirement_json:JSON.stringify({subject:'柴犬杯垫',size:'medium',card:'快照备注'}),delivery_method:'pickup',delivery_address_json:null,status:'completed',acceptance_deadline:null,accepted_at:now,completed_at:now,delivered_at:null,accepted_store_id:'store-main',maker_id:'staff-maker-lin',member_discount_minor:0,version:1,created_at:now,updated_at:now}).execute();
    await db.insertInto('custom_attachments').values({id:'transfer-attachment',custom_order_id:'custom-transfer',purpose:'progress',object_key:'local://custom/final.jpg',media_type:'image/jpeg',checksum:'fixture',uploaded_by:'staff',created_at:now}).execute();
    const consignment=await service.applyConsignment({memberId:'member-demo',storeId:'store-main',sourceCustomOrderId:'custom-transfer',askingPriceMinor:8000,idempotencyKey:'transfer-cs'});expect(consignment.item).toMatchObject({name:'柴犬杯垫',size:'medium',imageUrl:'local://custom/final.jpg',requirement:{subject:'柴犬杯垫'}});
    const storage=await service.applyStorage({memberId:'member-demo',storeId:'store-main',sourceCustomOrderId:'custom-transfer',days:15,idempotencyKey:'transfer-st'});expect(storage.item).toMatchObject({name:'柴犬杯垫',note:'快照备注'});
  });

  it('supports all verification target categories and seven-day overdue disposal',async()=>{
    const consignment=await service.applyConsignment({memberId:'member-demo',storeId:'store-main',item:{name:'退回核销',size:'10x10',imageUrl:'',note:''},askingPriceMinor:4000,idempotencyKey:'all-cs'});await service.reviewConsignment({id:consignment.id,approved:true,note:'ok',staffId:'staff-manager-main',businessKey:'all-cs-review'});await service.requestConsignmentReturn({id:consignment.id,businessKey:'all-cs-return'});const csToken=await service.issueToken({memberId:'member-demo',storeId:'store-main',targetType:'consignment_return',targetId:consignment.id,idempotencyKey:'all-cs-token'});await service.verify({token:csToken.token,expectedType:'consignment_return',storeId:'store-main',verifierId:'staff-manager-main',requestKey:'all-cs-verify'});expect((await service.consignments('member-demo'))[0]?.status).toBe('returned');
    const couponToken=await service.issueToken({memberId:'member-demo',storeId:'store-main',targetType:'coupon',targetId:'member-coupon-welcome',idempotencyKey:'all-coupon-token'});await service.verify({token:couponToken.token,expectedType:'coupon',storeId:'store-main',verifierId:'staff-manager-main',requestKey:'all-coupon-verify'});expect((await db.selectFrom('member_coupons').select('status').where('id','=','member-coupon-welcome').executeTakeFirstOrThrow()).status).toBe('used');
    await db.insertInto('orders').values({id:'order-pickup',order_number:'O-PICKUP',member_id:'member-demo',store_id:'store-main',cart_id:null,type:'retail',status:'ready',currency:'CNY',subtotal_minor:1000,discount_minor:0,total_minor:1000,shipping_address_json:null,idempotency_key:'order-pickup',expires_at:null,created_at:now,updated_at:now}).execute();const orderToken=await service.issueToken({memberId:'member-demo',storeId:'store-main',targetType:'order_pickup',targetId:'order-pickup',idempotencyKey:'all-order-token'});await service.verify({token:orderToken.token,expectedType:'order_pickup',storeId:'store-main',verifierId:'staff-manager-main',requestKey:'all-order-verify'});expect((await db.selectFrom('orders').select('status').where('id','=','order-pickup').executeTakeFirstOrThrow()).status).toBe('completed');
    await db.insertInto('orders').values({id:'order-custom-verify',order_number:'O-CUSTOM-VERIFY',member_id:'member-demo',store_id:'store-main',cart_id:null,type:'custom',status:'paid',currency:'CNY',subtotal_minor:1000,discount_minor:0,total_minor:1000,shipping_address_json:null,idempotency_key:'order-custom-verify',expires_at:null,created_at:now,updated_at:now}).execute();await db.insertInto('custom_orders').values({id:'custom-verify',order_id:'order-custom-verify',service_type_id:'custom-basic',requirement_json:'{}',delivery_method:'pickup',delivery_address_json:null,status:'awaiting_delivery',acceptance_deadline:null,accepted_at:now,completed_at:now,delivered_at:null,accepted_store_id:'store-main',maker_id:'staff-maker-lin',member_discount_minor:0,version:1,created_at:now,updated_at:now}).execute();const customToken=await service.issueToken({memberId:'member-demo',storeId:'store-main',targetType:'custom_delivery',targetId:'custom-verify',idempotencyKey:'all-custom-token'});await service.verify({token:customToken.token,expectedType:'custom_delivery',storeId:'store-main',verifierId:'staff-manager-main',requestKey:'all-custom-verify'});expect((await db.selectFrom('custom_orders').select('status').where('id','=','custom-verify').executeTakeFirstOrThrow()).status).toBe('delivered');
    const storage=await service.applyStorage({memberId:'member-demo',storeId:'store-main',item:{name:'超期处理',size:'10x10',imageUrl:'',note:''},days:1,idempotencyKey:'dispose-st'});await service.reviewStorage({id:storage.id,approved:true,note:'ok',staffId:'staff-manager-main',businessKey:'dispose-review'});await db.updateTable('storages').set({status:'overdue',expires_at:'2026-08-01T10:00:00.000Z'}).where('id','=',storage.id).execute();expect((await service.disposeOverdueStorage({id:storage.id,staffId:'staff-manager-main',businessKey:'dispose-action'})).status).toBe('disposed');
  });

  it('reconciles legacy pickup-pending rows back to an ordinary storage state idempotently',async()=>{
    const storage=await service.applyStorage({memberId:'member-demo',storeId:'store-main',item:{name:'旧取出申请',size:'10x10',imageUrl:'',note:''},days:30,idempotencyKey:'legacy-pickup'});
    await service.reviewStorage({id:storage.id,approved:true,note:'ok',staffId:'staff-manager-main',businessKey:'legacy-pickup-review'});
    await db.updateTable('storages').set({status:'pickup_pending',expires_at:'2099-01-01T00:00:00.000Z'}).where('id','=',storage.id).execute();
    await reconcileStoragePickupRequests.up(db);const once=await db.selectFrom('storages').select(['status','version']).where('id','=',storage.id).executeTakeFirstOrThrow();await reconcileStoragePickupRequests.up(db);
    expect(once).toMatchObject({status:'stored'});expect(await db.selectFrom('storages').select(['status','version']).where('id','=',storage.id).executeTakeFirstOrThrow()).toEqual(once);
  });
});
