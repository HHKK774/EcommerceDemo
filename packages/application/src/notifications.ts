export type NotificationCategory = 'system' | 'marketing';
export type NotificationChannel = 'wechat_service' | 'mini_program_inbox';

export interface NotificationEvent {
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  payload: Record<string, unknown>;
  idempotencyKey: string;
  occurredAt: string;
  availableAt?: string;
}

export interface ClaimedNotificationEvent extends NotificationEvent { id: string; attempts: number;maxAttempts:number }
export interface InboxNotification { id:string;category:NotificationCategory;type:string;title:string;body:string;link:string|null;imageUrls:string[];readAt:string|null;createdAt:string }
export interface NotificationPreferences { marketingEnabled:boolean;updatedAt:string }
export interface NotificationMessage { memberId:string;category:NotificationCategory;type:string;title:string;body:string;link?:string;imageUrls?:string[] }

/** Generic producer seam for future bounded contexts, including Checkpoint 5. */
export interface NotificationEventPublisher { publish(event: NotificationEvent): Promise<void> }
export interface NotificationMessageGateway {
  deliver(input:{memberId:string;title:string;body:string;link:string|null;imageUrls:string[];idempotencyKey:string}):Promise<{deliveryId:string}>;
}
export interface NotificationStore extends NotificationEventPublisher {
  claim(input:{workerId:string;now:string;leaseUntil:string;limit:number}):Promise<ClaimedNotificationEvent[]>;
  materialize(event:ClaimedNotificationEvent,message:NotificationMessage,now:string):Promise<{notificationId:string;suppressed:boolean}>;
  recordDelivery(input:{notificationId:string;channel:NotificationChannel;status:'delivered'|'failed'|'suppressed';attempt:number;idempotencyKey:string;deliveryId?:string;error?:string;now:string}):Promise<void>;
  complete(eventId:string,workerId:string,now:string):Promise<void>;
  retry(eventId:string,workerId:string,error:string,availableAt:string,now:string):Promise<void>;
  inbox(memberId:string):Promise<{items:InboxNotification[];unreadCount:number;preferences:NotificationPreferences}>;
  markRead(memberId:string,notificationId:string,now:string):Promise<void>;
  preferences(memberId:string):Promise<NotificationPreferences>;
  updatePreferences(memberId:string,marketingEnabled:boolean,now:string):Promise<NotificationPreferences>;
  enqueueExpiryReminders(now:string):Promise<number>;
}

const eventCopy:Record<string,{title:string;body:string}> = {
  'member.recharged':{title:'充值到账',body:'充值已到账，余额和赠送积分已更新。'},
  'member.level_upgraded':{title:'会员等级升级',body:'恭喜，您的会员等级与权益已更新。'},
  'member.points_expiring':{title:'积分即将过期',body:'部分积分将在 7 天内过期，请及时使用。'},
  'member.points_expired':{title:'积分已过期',body:'一批到期积分已完成结转。'},
  'member.coupon_issued':{title:'优惠券到账',body:'一张新优惠券已放入您的账户。'},
  'member.coupon_expiring':{title:'优惠券即将过期',body:'一张优惠券将在 7 天内过期。'},
  'order.created':{title:'订单已创建',body:'订单已创建，请在有效期内完成支付。'},
  'order.paid':{title:'支付成功',body:'订单支付成功，我们将尽快处理。'},
  'order.cancelled':{title:'订单已取消',body:'订单已取消，相关占用资源已释放。'},
  'custom.pending_acceptance':{title:'代拼订单待接单',body:'付款成功，正在等待门店接单。'},
  'custom.accepted':{title:'代拼已接单',body:'门店已接单并安排拼豆师制作。'},
  'custom.progress_updated':{title:'代拼进度更新',body:'代拼订单有新的制作进度。'},
  'custom.message_added':{title:'代拼新留言',body:'代拼订单收到一条新留言。'},
  'custom.shipped':{title:'代拼已发货',body:'代拼成品已交给物流。'},
  'custom.pickup_ready':{title:'代拼可取货',body:'代拼成品已准备好，可到店领取。'},
  'custom.delivered':{title:'代拼已交付',body:'代拼成品已完成交付。'},
  'consignment.expiry_7d':{title:'寄售即将到期',body:'寄售将在 7 天内到期，请及时续期或安排退回。'},
  'consignment.expired':{title:'寄售已到期',body:'寄售已到期，可前往门店办理退回。'},
  'storage.expiry_3d':{title:'寄存即将到期',body:'寄存将在 3 天内到期，可在寄售寄存页面一键续期。'},
  'storage.overdue':{title:'寄存已逾期',body:'寄存已进入逾期保管期，请及时续期或取出。'},
};

export class NotificationService {
  constructor(private readonly store:NotificationStore,private readonly gateway:NotificationMessageGateway,private readonly now=()=>new Date()){}
  inbox(memberId:string){return this.store.inbox(memberId)}
  markRead(memberId:string,id:string){return this.store.markRead(memberId,id,this.now().toISOString())}
  preferences(memberId:string){return this.store.preferences(memberId)}
  updatePreferences(memberId:string,enabled:boolean){return this.store.updatePreferences(memberId,enabled,this.now().toISOString())}
  enqueueExpiryReminders(){return this.store.enqueueExpiryReminders(this.now().toISOString())}
  async publish(message:NotificationMessage,idempotencyKey:string){const occurredAt=this.now().toISOString();await this.store.publish({aggregateType:'member',aggregateId:message.memberId,eventType:message.type,payload:{memberId:message.memberId,title:message.title,body:message.body,...(message.link?{link:message.link}:{}),...(message.imageUrls?{imageUrls:message.imageUrls}:{})},idempotencyKey,occurredAt});}
  async process(input:{workerId:string;limit?:number;leaseMs?:number}):Promise<{claimed:number;delivered:number;retried:number;deadLettered:number}> {
    const now=this.now(); const nowIso=now.toISOString(); const leaseUntil=new Date(now.getTime()+(input.leaseMs??30_000)).toISOString();
    const events=await this.store.claim({workerId:input.workerId,now:nowIso,leaseUntil,limit:input.limit??20});
    let delivered=0,retried=0,deadLettered=0;
    for(const event of events){let notificationId:string|undefined;
      try{
        const message=this.toMessage(event);
        if(!message){await this.store.complete(event.id,input.workerId,nowIso);continue}
        const materialized=await this.store.materialize(event,message,nowIso);notificationId=materialized.notificationId;
        if(materialized.suppressed){await this.store.complete(event.id,input.workerId,nowIso);continue}
        const result=await this.gateway.deliver({memberId:message.memberId,title:message.title,body:message.body,link:message.link??null,imageUrls:message.imageUrls??[],idempotencyKey:`${event.id}:wechat`});
        await this.store.recordDelivery({notificationId:materialized.notificationId,channel:'wechat_service',status:'delivered',attempt:event.attempts,idempotencyKey:`${event.id}:wechat`,deliveryId:result.deliveryId,now:nowIso});
        await this.store.recordDelivery({notificationId:materialized.notificationId,channel:'mini_program_inbox',status:'delivered',attempt:event.attempts,idempotencyKey:`${event.id}:inbox`,deliveryId:`inbox:${materialized.notificationId}`,now:nowIso});
        await this.store.complete(event.id,input.workerId,nowIso); delivered++;
      }catch(error){const message=error instanceof Error?error.message:String(error);if(notificationId)await this.store.recordDelivery({notificationId,channel:'wechat_service',status:'failed',attempt:event.attempts,idempotencyKey:`${event.id}:wechat:attempt:${event.attempts}`,error:message,now:nowIso});const delay=Math.min(300_000,1000*2**Math.max(0,event.attempts-1));await this.store.retry(event.id,input.workerId,message,new Date(now.getTime()+delay).toISOString(),nowIso);if(event.attempts>=event.maxAttempts)deadLettered++;else retried++;}
    }
    return {claimed:events.length,delivered,retried,deadLettered};
  }
  private toMessage(event:ClaimedNotificationEvent):NotificationMessage|null {
    const payload=event.payload; const memberId=typeof payload.memberId==='string'?payload.memberId:undefined;
    const resolved=eventCopy[event.eventType];
    if(!memberId&&!['order','custom_order','member','consignment','storage'].includes(event.aggregateType))return null;
    const category:NotificationCategory=event.eventType.startsWith('marketing.')?'marketing':'system';
    const defaultLink=event.aggregateType==='order'?`/orders/${event.aggregateId}`:event.aggregateType==='custom_order'?`/custom-orders/${event.aggregateId}`:['consignment','storage'].includes(event.aggregateType)?'/custody':'/member';
    return {memberId:memberId??event.aggregateId,category,type:event.eventType,title:typeof payload.title==='string'?payload.title:(resolved?.title??'状态更新'),body:typeof payload.body==='string'?payload.body:(resolved?.body??'您关注的业务状态已更新。'),link:typeof payload.link==='string'?payload.link:defaultLink,...(Array.isArray(payload.imageUrls)?{imageUrls:payload.imageUrls.filter((item):item is string=>typeof item==='string')}:{})};
  }
}

export class DemoWechatMessageGateway implements NotificationMessageGateway {
  readonly deliveries=new Map<string,{deliveryId:string}>();
  constructor(private failuresRemaining=0){}
  async deliver(input:Parameters<NotificationMessageGateway['deliver']>[0]){const existing=this.deliveries.get(input.idempotencyKey);if(existing)return existing;if(this.failuresRemaining-->0)throw new Error('demo-wechat-temporary-failure');const value={deliveryId:`demo-wechat:${input.idempotencyKey}`};this.deliveries.set(input.idempotencyKey,value);return value;}
}
