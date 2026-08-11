import { CommerceError, MembershipError, type CommerceService, type MembershipService } from '@ecommerce/application';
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

export function createApp(service: CommerceService, membership: MembershipService) {
  const app = Fastify({ logger: false });

  app.get('/api/health', async () => ({ ok: true }));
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
  app.post('/api/auth/phone', async (request) => { const body=z.object({phone:z.string().regex(/^1\d{10}$/),code:z.string().length(6)}).parse(request.body); return membership.login({provider:'phone',phone:body.phone,code:body.code,memberId}); });
  app.post('/api/auth/wechat', async (request) => { const body=z.object({code:z.string().min(1)}).parse(request.body); return membership.login({provider:'wechat',code:body.code,memberId}); });
  app.post('/api/recharges', async (request,reply) => { const body=z.object({amountMinor:z.number().int().min(100),idempotencyKey:z.string().min(1).max(100)}).parse(request.body); return reply.code(201).send(await membership.recharge({memberId,...body})); });
  app.post('/api/points/redeem', async (request) => { const body=z.object({points:z.number().int().min(100),idempotencyKey:z.string().min(1).max(100)}).parse(request.body); return membership.redeemPoints({memberId,...body}); });
  app.post('/api/coupons/claim', async (request) => { const body=z.object({definitionId:z.string().min(1),idempotencyKey:z.string().min(1).max(100)}).parse(request.body); return membership.issueCoupon({memberId,...body}); });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ZodError) return reply.code(400).send({ error: 'INVALID_REQUEST', details: z.treeifyError(error) });
    if (error instanceof CommerceError) {
      const status = error.code === 'NOT_FOUND' ? 404 : error.code === 'OUT_OF_STOCK' || error.code === 'INVALID_STATE' ? 409 : 400;
      return reply.code(status).send({ error: error.code, message: error.message });
    }
    if (error instanceof MembershipError) { const status=error.code==='NOT_FOUND'?404:error.code==='INSUFFICIENT_POINTS'||error.code==='INVALID_COUPON'?409:400; return reply.code(status).send({error:error.code,message:error.message}); }
    app.log.error(error);
    return reply.code(400).send({ error: 'REQUEST_FAILED', message: error instanceof Error ? error.message : 'Unknown request failure' });
  });
  return app;
}
