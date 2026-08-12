import { afterEach,beforeEach,describe,expect,it } from 'vitest';
import type { Kysely } from 'kysely';
import { DemoWechatMessageGateway,NotificationService } from '@ecommerce/application';
import { openDatabase } from './connection.js';
import { migrateToLatest } from './migrate.js';
import { SqliteNotificationStore } from './notification-store.js';
import { seedDatabase } from './seed.js';
import type { Database } from './schema.js';

describe('notification outbox and inbox',()=>{
  let db:Kysely<Database>;let store:SqliteNotificationStore;let now:Date;
  beforeEach(async()=>{db=openDatabase({filename:':memory:'});await migrateToLatest(db);await seedDatabase(db);store=new SqliteNotificationStore(db);now=new Date('2026-08-12T10:00:00.000Z')});
  afterEach(async()=>db.destroy());

  it('claims each event once across concurrent workers and delivers idempotently',async()=>{
    await store.publish({aggregateType:'member',aggregateId:'member-demo',eventType:'member.recharged',payload:{memberId:'member-demo'},idempotencyKey:'event:recharge:1',occurredAt:now.toISOString()});
    const gateway=new DemoWechatMessageGateway();const worker=new NotificationService(store,gateway,()=>now);
    const [a,b]=await Promise.all([worker.process({workerId:'a'}),worker.process({workerId:'b'})]);
    expect(a.claimed+b.claimed).toBe(1);expect(gateway.deliveries.size).toBe(1);
    expect((await worker.inbox('member-demo')).items).toHaveLength(1);
    expect((await db.selectFrom('notification_deliveries').selectAll().execute())).toHaveLength(2);
    expect((await worker.process({workerId:'c'})).claimed).toBe(0);
  });

  it('leases, retries with backoff, records failure, then succeeds without duplicate inbox rows',async()=>{
    await store.publish({aggregateType:'member',aggregateId:'member-demo',eventType:'member.level_upgraded',payload:{memberId:'member-demo'},idempotencyKey:'event:level:1',occurredAt:now.toISOString()});
    const worker=new NotificationService(store,new DemoWechatMessageGateway(1),()=>now);
    expect(await worker.process({workerId:'retry'})).toMatchObject({retried:1});
    const failed=await db.selectFrom('outbox_events').selectAll().where('idempotency_key','=','event:level:1').executeTakeFirstOrThrow();
    expect(failed.last_error).toBe('demo-wechat-temporary-failure');expect(failed.lease_owner).toBeNull();expect(await db.selectFrom('notification_deliveries').selectAll().where('status','=','failed').execute()).toHaveLength(1);
    now=new Date(now.getTime()+1001);
    expect(await worker.process({workerId:'retry'})).toMatchObject({delivered:1});
    expect((await worker.inbox('member-demo')).items).toHaveLength(1);
  });

  it('always delivers system messages while suppressing opted-out marketing',async()=>{
    const worker=new NotificationService(store,new DemoWechatMessageGateway(),()=>now);
    await worker.updatePreferences('member-demo',false);
    await store.publish({aggregateType:'member',aggregateId:'member-demo',eventType:'marketing.new_product',payload:{memberId:'member-demo',title:'新品',body:'新品上架'},idempotencyKey:'event:marketing:1',occurredAt:now.toISOString()});
    await store.publish({aggregateType:'member',aggregateId:'member-demo',eventType:'system.account_security',payload:{memberId:'member-demo',title:'账号安全',body:'登录状态更新'},idempotencyKey:'event:system:1',occurredAt:now.toISOString()});
    expect(await worker.process({workerId:'preferences'})).toMatchObject({claimed:2,delivered:1});
    const inbox=await worker.inbox('member-demo');expect(inbox.preferences.marketingEnabled).toBe(false);expect(inbox.items.map((item)=>item.title)).toEqual(['账号安全']);
  });

  it('deduplicates seven-day point and coupon reminders',async()=>{
    await db.insertInto('point_ledger').values({id:'expiring-points',member_id:'member-demo',points:50,balance_after:50,remaining_points:50,type:'recharge_earn',reference_type:'test',reference_id:'expiring',business_key:'points:expiring',expires_at:'2026-08-18T10:00:00.000Z',created_at:now.toISOString()}).execute();
    await db.updateTable('member_coupons').set({expires_at:'2026-08-18T10:00:00.000Z'}).where('id','=','member-coupon-welcome').execute();
    const worker=new NotificationService(store,new DemoWechatMessageGateway(),()=>now);
    expect(await worker.enqueueExpiryReminders()).toBe(2);expect(await worker.enqueueExpiryReminders()).toBe(0);
    expect(await worker.process({workerId:'reminders'})).toMatchObject({claimed:2,delivered:2});
    expect((await worker.inbox('member-demo')).items).toHaveLength(2);
  });

  it('persists read state idempotently',async()=>{
    await store.publish({aggregateType:'member',aggregateId:'member-demo',eventType:'system.feature',payload:{memberId:'member-demo',title:'功能更新',body:'通知中心已上线'},idempotencyKey:'event:read:1',occurredAt:now.toISOString()});
    const worker=new NotificationService(store,new DemoWechatMessageGateway(),()=>now);await worker.process({workerId:'read'});
    const id=(await worker.inbox('member-demo')).items[0]!.id;await worker.markRead('member-demo',id);await worker.markRead('member-demo',id);
    expect(await worker.inbox('member-demo')).toMatchObject({unreadCount:0,items:[{readAt:now.toISOString()}]});
  });

  it('dead-letters an event after the configured retry budget',async()=>{
    await store.publish({aggregateType:'member',aggregateId:'member-demo',eventType:'system.failure',payload:{memberId:'member-demo'},idempotencyKey:'event:dead:1',occurredAt:now.toISOString()});
    const worker=new NotificationService(store,new DemoWechatMessageGateway(9),()=>now);
    for(let attempt=0;attempt<5;attempt++){await worker.process({workerId:'dead'});now=new Date(now.getTime()+Math.min(300_000,1000*2**attempt)+1)}
    const row=await db.selectFrom('outbox_events').select(['attempts','dead_lettered_at','last_error']).where('idempotency_key','=','event:dead:1').executeTakeFirstOrThrow();
    expect(row).toMatchObject({attempts:5,last_error:'demo-wechat-temporary-failure'});expect(row.dead_lettered_at).not.toBeNull();expect((await worker.process({workerId:'dead'})).claimed).toBe(0);
  });
});
