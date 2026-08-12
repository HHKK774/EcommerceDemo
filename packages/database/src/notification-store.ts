import { sql, type Kysely } from 'kysely';
import type { ClaimedNotificationEvent, NotificationEvent, NotificationMessage, NotificationStore } from '@ecommerce/application';
import type { Database } from './schema.js';

export class SqliteNotificationStore implements NotificationStore {
  constructor(private readonly db:Kysely<Database>){}

  async publish(event:NotificationEvent){
    await this.db.insertInto('outbox_events').values({id:crypto.randomUUID(),aggregate_type:event.aggregateType,aggregate_id:event.aggregateId,event_type:event.eventType,payload_json:JSON.stringify(event.payload),occurred_at:event.occurredAt,available_at:event.availableAt??event.occurredAt,claimed_at:null,published_at:null,attempts:0,idempotency_key:event.idempotencyKey,last_error:null}).onConflict((oc)=>oc.column('idempotency_key').doNothing()).execute();
  }

  async claim(input:{workerId:string;now:string;leaseUntil:string;limit:number}){
    return this.db.transaction().execute(async(trx)=>{
      const candidates=await trx.selectFrom('outbox_events').select('id').where('published_at','is',null).where('dead_lettered_at','is',null).where('available_at','<=',input.now).where((eb)=>eb.or([eb('lease_expires_at','is',null),eb('lease_expires_at','<=',input.now)])).orderBy('occurred_at').orderBy('id').limit(input.limit).execute();
      if(!candidates.length)return [];
      const ids=candidates.map(({id})=>id);
      await trx.updateTable('outbox_events').set({claimed_at:input.now,lease_owner:input.workerId,lease_expires_at:input.leaseUntil,attempts:sql`attempts + 1`}).where('id','in',ids).where('published_at','is',null).where('dead_lettered_at','is',null).where((eb)=>eb.or([eb('lease_expires_at','is',null),eb('lease_expires_at','<=',input.now)])).execute();
      const rows=await trx.selectFrom('outbox_events').selectAll().where('id','in',ids).where('lease_owner','=',input.workerId).execute();
      return rows.map((row):ClaimedNotificationEvent=>({id:row.id,aggregateType:row.aggregate_type,aggregateId:row.aggregate_id,eventType:row.event_type,payload:JSON.parse(row.payload_json) as Record<string,unknown>,idempotencyKey:row.idempotency_key,occurredAt:row.occurred_at,availableAt:row.available_at,attempts:row.attempts,maxAttempts:row.max_attempts}));
    });
  }

  async materialize(event:ClaimedNotificationEvent,message:NotificationMessage,now:string){
    const memberId=await this.resolveMember(event,message.memberId);
    const preferences=await this.preferences(memberId);
    if(message.category==='marketing'&&!preferences.marketingEnabled)return {notificationId:'',suppressed:true};
    const businessKey=`notification:${event.id}`;
    await this.db.insertInto('notifications').values({id:crypto.randomUUID(),member_id:memberId,category:message.category,type:message.type,title:message.title,body:message.body,link:message.link??null,image_urls_json:JSON.stringify(message.imageUrls??[]),source_event_id:event.id,business_key:businessKey,read_at:null,created_at:now}).onConflict((oc)=>oc.column('business_key').doNothing()).execute();
    const row=await this.db.selectFrom('notifications').select('id').where('business_key','=',businessKey).executeTakeFirstOrThrow();
    return {notificationId:row.id,suppressed:false};
  }

  async recordDelivery(input:{notificationId:string;channel:'wechat_service'|'mini_program_inbox';status:'delivered'|'failed'|'suppressed';attempt:number;idempotencyKey:string;deliveryId?:string;error?:string;now:string}){
    await this.db.insertInto('notification_deliveries').values({id:crypto.randomUUID(),notification_id:input.notificationId,channel:input.channel,status:input.status,provider_delivery_id:input.deliveryId??null,attempt:input.attempt,error:input.error??null,delivered_at:input.status==='delivered'?input.now:null,idempotency_key:input.idempotencyKey,created_at:input.now}).onConflict((oc)=>oc.column('idempotency_key').doNothing()).execute();
  }

  async complete(eventId:string,workerId:string,now:string){await this.db.updateTable('outbox_events').set({published_at:now,lease_owner:null,lease_expires_at:null,last_error:null}).where('id','=',eventId).where('lease_owner','=',workerId).execute()}
  async retry(eventId:string,workerId:string,error:string,availableAt:string,now:string){
    await this.db.updateTable('outbox_events').set((eb)=>({last_error:error.slice(0,1000),available_at:availableAt,lease_owner:null,lease_expires_at:null,dead_lettered_at:eb.case().when('attempts','>=',eb.ref('max_attempts')).then(now).else(null).end()})).where('id','=',eventId).where('lease_owner','=',workerId).execute();
  }

  async inbox(memberId:string){
    const rows=await this.db.selectFrom('notifications').selectAll().where('member_id','=',memberId).orderBy('created_at','desc').orderBy('id','desc').execute();
    const preferences=await this.preferences(memberId);
    const items=rows.map((row)=>({id:row.id,category:row.category as 'system'|'marketing',type:row.type,title:row.title,body:row.body,link:row.link,imageUrls:JSON.parse(row.image_urls_json) as string[],readAt:row.read_at,createdAt:row.created_at}));
    return {items,unreadCount:items.filter((item)=>item.readAt===null).length,preferences};
  }
  async markRead(memberId:string,notificationId:string,now:string){await this.db.updateTable('notifications').set({read_at:now}).where('id','=',notificationId).where('member_id','=',memberId).where('read_at','is',null).execute()}
  async preferences(memberId:string){const row=await this.db.selectFrom('notification_preferences').selectAll().where('member_id','=',memberId).executeTakeFirst();return {marketingEnabled:row?.marketing_enabled!==0,updatedAt:row?.updated_at??'1970-01-01T00:00:00.000Z'}}
  async updatePreferences(memberId:string,marketingEnabled:boolean,now:string){await this.db.insertInto('notification_preferences').values({member_id:memberId,marketing_enabled:marketingEnabled?1:0,updated_at:now}).onConflict((oc)=>oc.column('member_id').doUpdateSet({marketing_enabled:marketingEnabled?1:0,updated_at:now})).execute();return {marketingEnabled,updatedAt:now}}

  async enqueueExpiryReminders(now:string){
    const until=new Date(new Date(now).getTime()+7*86_400_000).toISOString(); let count=0;
    const pointRows=await this.db.selectFrom('point_ledger').select(['member_id','expires_at']).where('remaining_points','>',0).where('expires_at','>',now).where('expires_at','<=',until).groupBy(['member_id','expires_at']).execute();
    for(const row of pointRows){const key=`reminder:points:${row.member_id}:${row.expires_at}`;const result=await this.db.insertInto('outbox_events').values({id:crypto.randomUUID(),aggregate_type:'member',aggregate_id:row.member_id,event_type:'member.points_expiring',payload_json:JSON.stringify({memberId:row.member_id,expiresAt:row.expires_at}),occurred_at:now,available_at:now,claimed_at:null,published_at:null,attempts:0,idempotency_key:key,last_error:null}).onConflict((oc)=>oc.column('idempotency_key').doNothing()).executeTakeFirst();count+=Number(result.numInsertedOrUpdatedRows??0)}
    const coupons=await this.db.selectFrom('member_coupons').select(['member_id','id','expires_at']).where('status','=','available').where('expires_at','>',now).where('expires_at','<=',until).execute();
    for(const row of coupons){const key=`reminder:coupon:${row.id}:${row.expires_at}`;const result=await this.db.insertInto('outbox_events').values({id:crypto.randomUUID(),aggregate_type:'member',aggregate_id:row.member_id,event_type:'member.coupon_expiring',payload_json:JSON.stringify({memberId:row.member_id,couponId:row.id,expiresAt:row.expires_at}),occurred_at:now,available_at:now,claimed_at:null,published_at:null,attempts:0,idempotency_key:key,last_error:null}).onConflict((oc)=>oc.column('idempotency_key').doNothing()).executeTakeFirst();count+=Number(result.numInsertedOrUpdatedRows??0)}
    return count;
  }

  private async resolveMember(event:ClaimedNotificationEvent,suggested:string){
    if(event.aggregateType==='member')return event.aggregateId;
    if(event.aggregateType==='order'){const row=await this.db.selectFrom('orders').select('member_id').where('id','=',event.aggregateId).executeTakeFirst();if(row)return row.member_id}
    if(event.aggregateType==='custom_order'){const row=await this.db.selectFrom('custom_orders as c').innerJoin('orders as o','o.id','c.order_id').select('o.member_id').where('c.id','=',event.aggregateId).executeTakeFirst();if(row)return row.member_id}
    if(event.aggregateType==='consignment'){const row=await this.db.selectFrom('consignments').select('member_id').where('id','=',event.aggregateId).executeTakeFirst();if(row)return row.member_id}
    if(event.aggregateType==='storage'){const row=await this.db.selectFrom('storages').select('member_id').where('id','=',event.aggregateId).executeTakeFirst();if(row)return row.member_id}
    return suggested;
  }
}
