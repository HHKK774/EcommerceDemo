import { Checkpoint5Error, CommerceError,CustomWorkError, MembershipError, type Checkpoint5Service, type CommerceService,type CustomWorkService, type MembershipService,type NotificationService } from '@ecommerce/application';
import Fastify from 'fastify';
import { z, ZodError } from 'zod';

const memberId = 'member-demo';
const storeId = 'store-main';
const quantitySchema = z.object({ quantity: z.number().int().min(1).max(999) });
const checkoutSchema = z.object({
  idempotencyKey: z.string().min(1).max(100),
  couponId: z.string().min(1).optional(),
  address: z.object({ recipient: z.string().min(1), phone: z.string().min(5), line1: z.string().min(1), city: z.string().min(1), postalCode: z.string().optional() }),
});

export function createApp(service: CommerceService, membership: MembershipService,custom:CustomWorkService,checkpoint5:Checkpoint5Service|undefined,notifications:NotificationService) {
  const app = Fastify({ logger: false });
  app.addHook('onRequest',async(_request,reply)=>{reply.header('x-content-type-options','nosniff').header('x-frame-options','DENY').header('referrer-policy','no-referrer').header('permissions-policy','camera=(), microphone=(), geolocation=()')});
  app.addHook('onSend',async(request,_reply,payload)=>{if(request.method!=='GET'&&!request.url.startsWith('/api/notifications')&&!request.url.startsWith('/api/notification-preferences')&&!request.url.startsWith('/api/maintenance/notifications'))await notifications.process({workerId:'request-worker',limit:100});return payload});

  app.get('/api/health', async () => ({ ok: true }));
  app.get('/api/notifications',async()=>notifications.inbox(memberId));
  app.patch('/api/notifications/:id/read',async(request)=>{await notifications.markRead(memberId,(request.params as {id:string}).id);return notifications.inbox(memberId)});
  app.get('/api/notification-preferences',async()=>notifications.preferences(memberId));
  app.patch('/api/notification-preferences',async(request)=>{const body=z.object({marketingEnabled:z.boolean()}).parse(request.body);return notifications.updatePreferences(memberId,body.marketingEnabled)});
  app.post('/api/maintenance/notifications/enqueue',async(request,reply)=>{const body=z.object({category:z.enum(['system','marketing']),type:z.string().min(1),title:z.string().min(1),body:z.string().min(1),link:z.string().startsWith('/').optional(),imageUrls:z.array(z.string()).max(8).optional(),idempotencyKey:z.string().min(1).max(100)}).parse(request.body);await notifications.publish({memberId,category:body.category,type:`${body.category}.${body.type}`,title:body.title,body:body.body,...(body.link?{link:body.link}:{}),...(body.imageUrls?{imageUrls:body.imageUrls}:{})},body.idempotencyKey);return reply.code(202).send({queued:true})});
  app.post('/api/maintenance/notifications/process',async(request)=>{const body=z.object({workerId:z.string().min(1).default('api-worker'),limit:z.number().int().min(1).max(100).default(20)}).parse(request.body??{});return notifications.process(body)});
  app.post('/api/maintenance/notifications/reminders',async()=>({enqueued:await notifications.enqueueExpiryReminders()}));
  app.get('/api/products', async () => service.listProducts(storeId));
  app.get('/api/products/:id', async (request) => service.productDetail((request.params as { id: string }).id, storeId));
  app.get('/api/cart', async () => service.cart(memberId));
  app.post('/api/cart/items', async (request) => {
    const body = z.object({ variantId: z.string().min(1), quantity: z.number().int().min(1).max(999) }).parse(request.body);
    return service.addCartItem(memberId, body.variantId, body.quantity);
  });
  app.patch('/api/cart/items/:id', async (request) => {
    const body = quantitySchema.parse(request.body);
    return service.updateCartItem(memberId, (request.params as { id: string }).id, body.quantity);
  });
  app.delete('/api/cart/items/:id', async (request) => service.removeCartItem(memberId, (request.params as { id: string }).id));
  app.post('/api/checkout', async (request, reply) => {
    const body = checkoutSchema.parse(request.body);
    const address = { recipient: body.address.recipient, phone: body.address.phone, line1: body.address.line1, city: body.address.city, ...(body.address.postalCode ? { postalCode: body.address.postalCode } : {}) };
    const order = await service.checkout({ memberId, storeId, address, idempotencyKey: body.idempotencyKey, ...(body.couponId ? {couponId:body.couponId}:{}) });
    return reply.code(201).send(order);
  });
  app.get('/api/orders', async () => service.orders(memberId));
  app.get('/api/orders/:id', async (request) => service.order(memberId, (request.params as { id: string }).id));
  app.post('/api/orders/:id/pay', async (request) => {
    const body = z.object({ idempotencyKey: z.string().min(1).max(100),paymentMethod:z.enum(['demo','balance']).optional() }).parse(request.body);
    return service.pay({ memberId, orderId: (request.params as { id: string }).id, idempotencyKey: body.idempotencyKey,...(body.paymentMethod?{paymentMethod:body.paymentMethod}:{}) });
  });
  app.post('/api/orders/:id/cancel', async (request) => {
    const body = z.object({ idempotencyKey: z.string().min(1).max(100) }).parse(request.body);
    return service.cancel(memberId, (request.params as { id: string }).id, body.idempotencyKey);
  });
  app.post('/api/maintenance/expire-orders', async () => ({ expired: await service.expirePending() }));
  app.get('/api/member', async () => membership.overview(memberId));
  app.post('/api/auth/phone/code', async (request) => { const body=z.object({phone:z.string().regex(/^1\d{10}$/)}).parse(request.body); return membership.sendPhoneCode(body.phone); });
  app.post('/api/auth/phone', async (request) => { const body=z.object({phone:z.string().regex(/^1\d{10}$/),code:z.string().length(6)}).parse(request.body); return membership.login({provider:'phone',phone:body.phone,code:body.code,memberId}); });
  app.post('/api/auth/wechat', async (request) => { const body=z.object({code:z.string().min(1)}).parse(request.body); return membership.login({provider:'wechat',code:body.code,memberId}); });
  app.post('/api/recharges', async (request,reply) => { const body=z.object({amountMinor:z.number().int().min(100),idempotencyKey:z.string().min(1).max(100)}).parse(request.body); return reply.code(201).send(await membership.recharge({memberId,...body})); });
  app.post('/api/points/redeem', async (request) => { const body=z.object({points:z.number().int().min(100),idempotencyKey:z.string().min(1).max(100)}).parse(request.body); return membership.redeemPoints({memberId,...body}); });
  app.post('/api/coupons/claim', async (request) => { const body=z.object({definitionId:z.string().min(1),idempotencyKey:z.string().min(1).max(100)}).parse(request.body); return membership.issueCoupon({memberId,...body}); });
  app.get('/api/custom-services',async()=>custom.services());
  app.post('/api/custom-quotes',async(request)=>{const body=z.object({serviceTypeId:z.string().min(1),selections:z.object({base_size:z.string(),difficulty:z.string(),rush:z.string(),packaging:z.string(),design:z.string(),shipping:z.string()}),deliveryMethod:z.enum(['pickup','shipping'])}).parse(request.body);return custom.quote({memberId,...body});});
  app.get('/api/custom-orders',async()=>custom.orders(memberId));
  app.get('/api/custom-orders/:id',async(request)=>custom.order(memberId,(request.params as {id:string}).id));
  app.post('/api/custom-orders',async(request,reply)=>{const body=z.object({serviceTypeId:z.string().min(1),requirement:z.record(z.string(),z.unknown()),selections:z.object({base_size:z.string(),difficulty:z.string(),rush:z.string(),packaging:z.string(),design:z.string(),shipping:z.string()}),deliveryMethod:z.enum(['pickup','shipping']),address:z.object({recipient:z.string(),phone:z.string(),line1:z.string(),city:z.string(),postalCode:z.string().optional()}).optional(),attachmentKeys:z.array(z.string()).default([]),idempotencyKey:z.string().min(1).max(100)}).parse(request.body);const address=body.address?{recipient:body.address.recipient,phone:body.address.phone,line1:body.address.line1,city:body.address.city,...(body.address.postalCode?{postalCode:body.address.postalCode}:{})}:undefined;return reply.code(201).send(await custom.create({memberId,storeId,serviceTypeId:body.serviceTypeId,requirement:body.requirement,selections:body.selections,deliveryMethod:body.deliveryMethod,attachmentKeys:body.attachmentKeys,idempotencyKey:body.idempotencyKey,...(address?{address}:{})}));});
  app.post('/api/custom-orders/:id/pay',async(request)=>{const body=z.object({idempotencyKey:z.string().min(1)}).parse(request.body);return custom.pay(memberId,(request.params as {id:string}).id,body.idempotencyKey);});
  app.post('/api/custom-orders/:id/accept',async(request)=>{const body=z.object({makerId:z.string().min(1).default('staff-maker-lin'),idempotencyKey:z.string().min(1)}).parse(request.body);return custom.accept((request.params as {id:string}).id,storeId,body.makerId,body.idempotencyKey);});
  app.post('/api/custom-orders/:id/progress',async(request)=>{const body=z.object({to:z.enum(['completed','awaiting_delivery']),note:z.string().min(1),attachmentKeys:z.array(z.string()).default([]),idempotencyKey:z.string().min(1)}).parse(request.body);return custom.addProgress((request.params as {id:string}).id,body.to,body.note,body.attachmentKeys,body.idempotencyKey);});
  app.post('/api/custom-orders/:id/messages',async(request)=>{const body=z.object({senderType:z.enum(['member','staff','maker']).default('member'),body:z.string().min(1),attachmentKeys:z.array(z.string()).default([]),idempotencyKey:z.string().min(1)}).parse(request.body);return custom.message((request.params as {id:string}).id,body.senderType,body.body,body.attachmentKeys,body.idempotencyKey);});
  app.post('/api/custom-orders/:id/changes',async(request)=>{const body=z.object({requirement:z.record(z.string(),z.unknown()),priceDeltaMinor:z.number().int(),idempotencyKey:z.string().min(1)}).parse(request.body);return custom.proposeChange((request.params as {id:string}).id,body.requirement,body.priceDeltaMinor,body.idempotencyKey);});
  app.post('/api/custom-orders/:id/changes/:changeId/confirm',async(request)=>{const body=z.object({party:z.enum(['member','store']),idempotencyKey:z.string().min(1)}).parse(request.body);const params=request.params as {id:string;changeId:string};return custom.confirmChange(params.id,params.changeId,body.party,body.idempotencyKey);});
  app.post('/api/custom-orders/:id/delivery',async(request)=>{const body=z.object({carrier:z.enum(['sf','zto']).optional(),trackingNumber:z.string().optional(),idempotencyKey:z.string().min(1)}).parse(request.body);return custom.prepareDelivery((request.params as {id:string}).id,body.carrier,body.trackingNumber,body.idempotencyKey);});
  app.post('/api/custom-orders/:id/deliver',async(request)=>{const body=z.object({callbackKey:z.string().min(1)}).parse(request.body);return custom.deliver((request.params as {id:string}).id,body.callbackKey);});
  app.post('/api/custom-orders/:id/after-sales',async(request)=>{const body=z.object({type:z.enum(['cancel','quality_rework','quality_refund']),reason:z.string().min(1),evidenceKeys:z.array(z.string()).default([]),idempotencyKey:z.string().min(1)}).parse(request.body);return custom.afterSale((request.params as {id:string}).id,body.type,body.reason,body.evidenceKeys,body.idempotencyKey);});

  if(checkpoint5){
    const item=z.object({name:z.string().min(1),size:z.string().min(1),imageUrl:z.string(),note:z.string().default('')});
    const key=z.string().min(1).max(100);
    app.get('/api/consignments',async()=>checkpoint5.consignments(memberId));
    app.get('/api/consignment-listings',async()=>checkpoint5.listings(storeId));
    app.post('/api/consignments',async(request,reply)=>{const body=z.object({item:item.optional(),sourceCustomOrderId:z.string().optional(),askingPriceMinor:z.number().int().positive(),idempotencyKey:key}).parse(request.body);return reply.code(201).send(await checkpoint5.applyConsignment({memberId,storeId,askingPriceMinor:body.askingPriceMinor,idempotencyKey:body.idempotencyKey,...(body.item?{item:body.item}:{}),...(body.sourceCustomOrderId?{sourceCustomOrderId:body.sourceCustomOrderId}:{})}))});
    app.post('/api/consignments/:id/review',async request=>{const body=z.object({approved:z.boolean(),note:z.string(),staffId:z.string().default('staff-manager-main'),idempotencyKey:key}).parse(request.body);return checkpoint5.reviewConsignment({id:(request.params as {id:string}).id,approved:body.approved,note:body.note,staffId:body.staffId,businessKey:body.idempotencyKey})});
    app.post('/api/consignments/:id/sell',async request=>{const body=z.object({saleAmountMinor:z.number().int().positive(),idempotencyKey:key}).parse(request.body);return checkpoint5.sellConsignment({id:(request.params as {id:string}).id,saleAmountMinor:body.saleAmountMinor,businessKey:body.idempotencyKey})});
    app.post('/api/consignments/:id/renew',async request=>{const body=z.object({idempotencyKey:key}).parse(request.body);return checkpoint5.renewConsignment({id:(request.params as {id:string}).id,businessKey:body.idempotencyKey})});
    app.post('/api/consignments/:id/return',async request=>{const body=z.object({idempotencyKey:key}).parse(request.body);return checkpoint5.requestConsignmentReturn({id:(request.params as {id:string}).id,businessKey:body.idempotencyKey})});
    app.get('/api/withdrawals',async()=>checkpoint5.withdrawals(memberId));
    app.post('/api/withdrawals',async(request,reply)=>{const body=z.object({amountMinor:z.number().int().min(1000),channel:z.enum(['wechat','alipay']),account:z.string().min(1),idempotencyKey:key}).parse(request.body);return reply.code(201).send(await checkpoint5.withdraw({memberId,...body}))});
    app.get('/api/storages',async()=>checkpoint5.storages(memberId));
    app.post('/api/storages',async(request,reply)=>{const body=z.object({item:item.optional(),sourceCustomOrderId:z.string().optional(),days:z.number().int().min(1).max(365),idempotencyKey:key}).parse(request.body);return reply.code(201).send(await checkpoint5.applyStorage({memberId,storeId,days:body.days,idempotencyKey:body.idempotencyKey,...(body.item?{item:body.item}:{}),...(body.sourceCustomOrderId?{sourceCustomOrderId:body.sourceCustomOrderId}:{})}))});
    app.post('/api/storages/:id/review',async request=>{const body=z.object({approved:z.boolean(),note:z.string(),staffId:z.string().default('staff-manager-main'),idempotencyKey:key}).parse(request.body);return checkpoint5.reviewStorage({id:(request.params as {id:string}).id,approved:body.approved,note:body.note,staffId:body.staffId,businessKey:body.idempotencyKey})});
    app.post('/api/storages/:id/renew',async request=>{const body=z.object({days:z.number().int().min(1).max(365),idempotencyKey:key}).parse(request.body);return checkpoint5.renewStorage({id:(request.params as {id:string}).id,days:body.days,businessKey:body.idempotencyKey})});
    app.post('/api/storages/:id/dispose',async request=>{const body=z.object({staffId:z.string().default('staff-manager-main'),idempotencyKey:key}).parse(request.body);return checkpoint5.disposeOverdueStorage({id:(request.params as {id:string}).id,staffId:body.staffId,businessKey:body.idempotencyKey})});
    const targetType=z.enum(['order_pickup','consignment_return','storage_pickup','coupon','custom_delivery']);
    app.post('/api/verification-tokens',async(request,reply)=>{const body=z.object({targetType,targetId:z.string().min(1),idempotencyKey:key}).parse(request.body);return reply.code(201).send(await checkpoint5.issueToken({memberId,storeId,...body}))});
    app.post('/api/storage-pickups/preview',async request=>{const body=z.object({token:z.string().min(1),storeId:z.string().default(storeId),verifierId:z.string().default('staff-manager-main')}).parse(request.body);return checkpoint5.previewStoragePickup(body)});
    app.post('/api/storage-pickup-confirmations',async(request,reply)=>{const body=z.object({token:z.string().min(1),storeId:z.string().default(storeId),verifierId:z.string().default('staff-manager-main'),idempotencyKey:key}).parse(request.body);return reply.code(201).send(await checkpoint5.storeConfirmStoragePickup({token:body.token,storeId:body.storeId,verifierId:body.verifierId,requestKey:body.idempotencyKey}))});
    app.post('/api/storage-pickup-confirmations/:id/member-confirm',async request=>{const body=z.object({idempotencyKey:key}).parse(request.body);return checkpoint5.memberConfirmStoragePickup({confirmationId:(request.params as {id:string}).id,memberId,requestKey:body.idempotencyKey})});
    app.post('/api/verifications',async request=>{const body=z.object({token:z.string().min(1),expectedType:targetType,expectedTargetId:z.string().min(1).optional(),storeId:z.string().default(storeId),verifierId:z.string().default('staff-manager-main'),idempotencyKey:key}).parse(request.body);return checkpoint5.verify({token:body.token,expectedType:body.expectedType,...(body.expectedTargetId?{expectedTargetId:body.expectedTargetId}:{}),storeId:body.storeId,verifierId:body.verifierId,requestKey:body.idempotencyKey})});
    app.get('/api/verification-logs',async request=>{const q=z.object({storeId:z.string().optional(),targetType:targetType.optional(),result:z.enum(['success','failed']).optional(),from:z.string().optional(),to:z.string().optional()}).parse(request.query);const filter={requesterId:'staff-manager-main',...(q.storeId?{storeId:q.storeId}:{}),...(q.targetType?{targetType:q.targetType}:{}),...(q.result?{result:q.result}:{}),...(q.from?{from:q.from}:{}),...(q.to?{to:q.to}:{})};return checkpoint5.logs(filter)});
    app.get('/api/verification-logs.csv',async(request,reply)=>{const q=z.object({storeId:z.string().optional(),targetType:targetType.optional(),result:z.enum(['success','failed']).optional(),from:z.string().optional(),to:z.string().optional()}).parse(request.query);const filter={requesterId:'staff-manager-main',...(q.storeId?{storeId:q.storeId}:{}),...(q.targetType?{targetType:q.targetType}:{}),...(q.result?{result:q.result}:{}),...(q.from?{from:q.from}:{}),...(q.to?{to:q.to}:{})};return reply.header('content-type','text/csv; charset=utf-8').header('content-disposition','attachment; filename="verification-logs.csv"').send('\ufeff'+await checkpoint5.exportCsv(filter))});
    app.post('/api/maintenance/expire-checkpoint5',async()=>checkpoint5.expire());
  }

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ZodError) return reply.code(400).send({ error: 'INVALID_REQUEST', details: z.treeifyError(error) });
    if (error instanceof CommerceError) {
      const status = error.code === 'NOT_FOUND' ? 404 : error.code === 'OUT_OF_STOCK' || error.code === 'INVALID_STATE' ? 409 : 400;
      return reply.code(status).send({ error: error.code, message: error.message });
    }
    if (error instanceof MembershipError) { const status=error.code==='NOT_FOUND'?404:error.code==='INSUFFICIENT_POINTS'||error.code==='INVALID_COUPON'?409:400; return reply.code(status).send({error:error.code,message:error.message}); }
    if(error instanceof CustomWorkError){const status=error.code==='NOT_FOUND'?404:error.code==='INVALID_STATE'||error.code==='DEADLINE_EXPIRED'?409:400;return reply.code(status).send({error:error.code,message:error.message});}
    if(error instanceof Checkpoint5Error){const status=error.code==='NOT_FOUND'?404:error.code==='FORBIDDEN'?403:['INVALID_STATE','TOKEN_EXPIRED','TOKEN_CONSUMED','WRONG_STORE','WRONG_TYPE'].includes(error.code)?409:400;return reply.code(status).send({error:error.code,message:error.message});}
    app.log.error(error);
    return reply.code(400).send({ error: 'REQUEST_FAILED', message: error instanceof Error ? error.message : 'Unknown request failure' });
  });
  return app;
}
