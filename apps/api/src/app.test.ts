import { Checkpoint5Service, CommerceService,CustomWorkService,DemoPayoutGateway,DemoLogisticsGateway,DemoMessageGateway,DemoObjectStorage, DemoAuthGateway, DemoPaymentGateway, DemoSmsGateway, MembershipService,DemoWechatMessageGateway,NotificationService } from '@ecommerce/application';
import { migrateToLatest, openDatabase, seedDatabase,SqliteCheckpoint5Repository,SqliteCustomWorkUnitOfWork, SqliteUnitOfWork,SqliteNotificationStore } from '@ecommerce/database';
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
    const unitOfWork=new SqliteUnitOfWork(db); const paymentGateway=new DemoPaymentGateway(); const now=()=>new Date('2026-08-10T10:00:00.000Z');
    const storage=new DemoObjectStorage();
    app = createApp(new CommerceService({ unitOfWork, paymentGateway, now }),new MembershipService({unitOfWork,paymentGateway,authGateway:new DemoAuthGateway(),smsGateway:new DemoSmsGateway(),now}),new CustomWorkService({unitOfWork:new SqliteCustomWorkUnitOfWork(db,storage),paymentGateway,objectStorage:storage,logistics:new DemoLogisticsGateway(),messages:new DemoMessageGateway(),now}),new Checkpoint5Service(new SqliteCheckpoint5Repository(db),new DemoPayoutGateway(),()=>now().toISOString()),new NotificationService(new SqliteNotificationStore(db),new DemoWechatMessageGateway(),now));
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
    expect((await app.inject({method:'GET',url:'/api/notifications'})).json().items.map((item:{type:string})=>item.type)).toEqual(expect.arrayContaining(['order.created','order.paid']));
  });

  it('sets baseline browser security headers',async()=>{const response=await app.inject({method:'GET',url:'/api/health'});expect(response.headers).toMatchObject({'x-content-type-options':'nosniff','x-frame-options':'DENY','referrer-policy':'no-referrer'});});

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

  it('exposes simulated identity, recharge, points, coupon and member benefit APIs', async () => {
    const challenge=await app.inject({method:'POST',url:'/api/auth/phone/code',payload:{phone:'13800000000'}});
    expect(challenge.statusCode).toBe(200);
    expect(challenge.json()).toMatchObject({phone:'13800000000',deliveryId:expect.stringMatching(/^demo-sms:/)});
    expect(challenge.json()).not.toHaveProperty('demoCode');
    const swappedPhone=await app.inject({method:'POST',url:'/api/auth/phone',payload:{phone:'13900000000',code:'123456'}});
    expect(swappedPhone.statusCode).toBe(400);
    expect(swappedPhone.json()).toMatchObject({error:'INVALID_IDENTITY'});
    const phone=await app.inject({method:'POST',url:'/api/auth/phone',payload:{phone:'13800000000',code:'123456'}});
    expect(phone.statusCode).toBe(200);
    expect(phone.json().identities).toEqual(expect.arrayContaining([expect.objectContaining({provider:'phone',subject:'13800000000'})]));
    const wechat=await app.inject({method:'POST',url:'/api/auth/wechat',payload:{code:'demo-api'}});
    expect(wechat.statusCode).toBe(200);
    expect(wechat.json().identities).toEqual(expect.arrayContaining([expect.objectContaining({provider:'phone'}),expect.objectContaining({provider:'wechat'})]));
    const recharge=await app.inject({method:'POST',url:'/api/recharges',payload:{amountMinor:10000,idempotencyKey:'api-recharge'}});
    expect(recharge.statusCode).toBe(201); expect(recharge.json()).toMatchObject({amountMinor:10000,status:'succeeded'});
    const duplicate=await app.inject({method:'POST',url:'/api/recharges',payload:{amountMinor:10000,idempotencyKey:'api-recharge'}});
    expect(duplicate.json().id).toBe(recharge.json().id);
    const redeemed=await app.inject({method:'POST',url:'/api/points/redeem',payload:{points:100,idempotencyKey:'api-redeem'}});
    expect(redeemed.statusCode).toBe(200); expect(redeemed.json()).toMatchObject({balanceMinor:10100,points:0});
    const member=await app.inject({method:'GET',url:'/api/member'});
    expect(member.json()).toMatchObject({member:{level:{code:'silver'}},balanceMinor:10100});
  });

  it('exposes the custom quote through delivery audit path',async()=>{
    expect((await app.inject({method:'GET',url:'/api/custom-services'})).json()).toHaveLength(5);
    const preview=await app.inject({method:'POST',url:'/api/custom-quotes',payload:{serviceTypeId:'custom-gift',selections:{base_size:'small',difficulty:'standard',rush:'normal',packaging:'gift',design:'none',shipping:'pickup'},deliveryMethod:'pickup'}});
    expect(preview.json()).toMatchObject({subtotalMinor:7800,discountMinor:0,totalMinor:7800,options:expect.any(Array)});
    expect(await db.selectFrom('orders').selectAll().execute()).toHaveLength(0);
    expect(await db.selectFrom('custom_orders').selectAll().execute()).toHaveLength(0);
    const created=await app.inject({method:'POST',url:'/api/custom-orders',payload:{serviceTypeId:'custom-gift',requirement:{subject:'小熊',card:'生日快乐'},selections:{base_size:'small',difficulty:'standard',rush:'normal',packaging:'gift',design:'none',shipping:'pickup'},deliveryMethod:'pickup',attachmentKeys:['api/reference.jpg'],idempotencyKey:'api-custom-create'}});expect(created.statusCode).toBe(201);const id=created.json().id as string;
    expect((await app.inject({method:'POST',url:`/api/custom-orders/${id}/pay`,payload:{idempotencyKey:'api-custom-pay'}})).json().status).toBe('pending_acceptance');
    expect((await app.inject({method:'POST',url:`/api/custom-orders/${id}/accept`,payload:{idempotencyKey:'api-custom-accept'}})).json().maker.name).toBe('拼豆师小林');
    await app.inject({method:'POST',url:`/api/custom-orders/${id}/progress`,payload:{to:'completed',note:'完成',attachmentKeys:['api/final.jpg'],idempotencyKey:'api-complete'}});await app.inject({method:'POST',url:`/api/custom-orders/${id}/progress`,payload:{to:'awaiting_delivery',note:'待自取',idempotencyKey:'api-awaiting'}});await app.inject({method:'POST',url:`/api/custom-orders/${id}/delivery`,payload:{idempotencyKey:'api-delivery'}});const delivered=await app.inject({method:'POST',url:`/api/custom-orders/${id}/deliver`,payload:{callbackKey:'api-pickup'}});expect(delivered.json()).toMatchObject({status:'delivered',delivery:{method:'pickup',status:'delivered'}});
  });

  it('returns persisted consignment, storage, verification and CSV state after every write',async()=>{
    const consignment=await app.inject({method:'POST',url:'/api/consignments',payload:{item:{name:'API 成品',size:'20x20',imageUrl:'local://api.jpg',note:'reload'},askingPriceMinor:5000,idempotencyKey:'api-cs'}});expect(consignment.statusCode,consignment.body).toBe(201);const consignmentId=consignment.json().id as string;
    const review=await app.inject({method:'POST',url:`/api/consignments/${consignmentId}/review`,payload:{approved:true,note:'上线',idempotencyKey:'api-cs-review'}});expect(review.json()).toMatchObject({status:'listed',history:expect.any(Array)});
    expect((await app.inject({method:'GET',url:'/api/consignments'})).json()[0]).toMatchObject({id:consignmentId,status:'listed',item:{name:'API 成品'}});expect((await app.inject({method:'GET',url:'/api/consignment-listings'})).json()[0]).toMatchObject({id:consignmentId,status:'listed'});
    const storage=await app.inject({method:'POST',url:'/api/storages',payload:{item:{name:'API 寄存',size:'10x10',imageUrl:'',note:''},days:30,idempotencyKey:'api-storage'}});const storageId=storage.json().id as string;
    await app.inject({method:'POST',url:`/api/storages/${storageId}/review`,payload:{approved:true,note:'入柜',idempotencyKey:'api-storage-review'}});expect((await app.inject({method:'POST',url:`/api/storages/${storageId}/pickup`,payload:{idempotencyKey:'removed-pickup-action'}})).statusCode).toBe(404);expect((await app.inject({method:'GET',url:'/api/storages'})).json()[0]).toMatchObject({id:storageId,status:'stored',history:expect.not.arrayContaining([expect.objectContaining({action:'request_pickup'})])});
    const token=await app.inject({method:'POST',url:'/api/verification-tokens',payload:{targetType:'storage_pickup',targetId:storageId,idempotencyKey:'api-storage-token'}});expect(token.statusCode,token.body).toBe(201);
    const preview=await app.inject({method:'POST',url:'/api/storage-pickups/preview',payload:{token:token.json().token}});expect(preview.json()).toMatchObject({id:storageId,status:'stored'});
    const storeConfirmed=await app.inject({method:'POST',url:'/api/storage-pickup-confirmations',payload:{token:token.json().token,idempotencyKey:'api-storage-store-confirm'}});expect(storeConfirmed.json()).toMatchObject({status:'pending_member',storage:{id:storageId,status:'stored'}});expect((await app.inject({method:'GET',url:'/api/storages'})).json()[0]).toMatchObject({id:storageId,status:'stored',pickupConfirmation:{status:'pending_member'}});
    const verified=await app.inject({method:'POST',url:`/api/storage-pickup-confirmations/${storeConfirmed.json().id}/member-confirm`,payload:{idempotencyKey:'api-storage-member-confirm'}});expect(verified.json()).toMatchObject({status:'confirmed',storage:{status:'picked_up'}});
    expect((await app.inject({method:'GET',url:'/api/storages'})).json()[0]).toMatchObject({id:storageId,status:'picked_up',credentialNumber:expect.stringMatching(/^CR-/)});
    const csv=await app.inject({method:'GET',url:'/api/verification-logs.csv?result=success'});expect(csv.headers['content-type']).toContain('text/csv');expect(csv.body).toContain('storage_pickup');
  });

  it('closes notification write, query, read, preference and refresh loops',async()=>{
    const queued=await app.inject({method:'POST',url:'/api/maintenance/notifications/enqueue',payload:{category:'system',type:'feature_update',title:'功能更新',body:'消息中心已上线',link:'/member',idempotencyKey:'api-notification-system'}});expect(queued.statusCode).toBe(202);
    expect((await app.inject({method:'POST',url:'/api/maintenance/notifications/process',payload:{workerId:'api-test'}})).json()).toMatchObject({delivered:1});
    const inbox=await app.inject({method:'GET',url:'/api/notifications'});expect(inbox.json()).toMatchObject({unreadCount:1,items:[{title:'功能更新',readAt:null}]});
    const id=inbox.json().items[0].id as string;
    expect((await app.inject({method:'PATCH',url:`/api/notifications/${id}/read`})).json()).toMatchObject({unreadCount:0,items:[{readAt:'2026-08-10T10:00:00.000Z'}]});
    expect((await app.inject({method:'GET',url:'/api/notifications'})).json().unreadCount).toBe(0);
    await app.inject({method:'PATCH',url:'/api/notification-preferences',payload:{marketingEnabled:false}});
    await app.inject({method:'POST',url:'/api/maintenance/notifications/enqueue',payload:{category:'marketing',type:'new_product',title:'新品',body:'新品上架',idempotencyKey:'api-notification-marketing'}});
    await app.inject({method:'POST',url:'/api/maintenance/notifications/process',payload:{workerId:'api-test'}});
    expect((await app.inject({method:'GET',url:'/api/notifications'})).json().items).toHaveLength(1);
  });

  it('dispatches Checkpoint 5 expiry events through the notification worker',async()=>{
    const storage=await app.inject({method:'POST',url:'/api/storages',payload:{item:{name:'待提醒寄存',size:'10x10',imageUrl:'',note:''},days:30,idempotencyKey:'api-reminder-storage'}});
    const storageId=storage.json().id as string;
    await app.inject({method:'POST',url:`/api/storages/${storageId}/review`,payload:{approved:true,note:'入柜',idempotencyKey:'api-reminder-review'}});
    await db.updateTable('storages').set({expires_at:'2026-08-12T10:00:00.000Z'}).where('id','=',storageId).execute();
    expect((await app.inject({method:'POST',url:'/api/maintenance/expire-checkpoint5'})).statusCode).toBe(200);
    const inbox=await app.inject({method:'GET',url:'/api/notifications'});
    expect(inbox.json().items).toEqual(expect.arrayContaining([expect.objectContaining({type:'storage.expiry_3d',title:'寄存即将到期',link:'/custody'})]));
  });

});
