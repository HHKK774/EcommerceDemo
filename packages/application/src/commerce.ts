import { assertOrderTransition } from '@ecommerce/domain';
import type { AddressSnapshot, CartRecord, OrderRecord, PaymentGateway, ProductDetailRecord, UnitOfWork } from './persistence.js';

export class CommerceError extends Error {
  constructor(public readonly code: 'NOT_FOUND' | 'EMPTY_CART' | 'OUT_OF_STOCK' | 'INVALID_STATE' | 'INVALID_QUANTITY', message: string) { super(message); }
}

export interface CommerceServiceOptions {
  unitOfWork: UnitOfWork;
  paymentGateway: PaymentGateway;
  now?: () => Date;
  id?: () => string;
}

export class CommerceService {
  private readonly now: () => Date;
  private readonly id: () => string;
  constructor(private readonly options: CommerceServiceOptions) {
    this.now = options.now ?? (() => new Date());
    this.id = options.id ?? (() => crypto.randomUUID());
  }

  listProducts(storeId: string): Promise<readonly ProductDetailRecord[]> {
    return this.options.unitOfWork.withTransaction(({ catalog }) => catalog.listProductDetails(storeId));
  }

  productDetail(productId: string, storeId: string): Promise<ProductDetailRecord> {
    return this.options.unitOfWork.withTransaction(async ({ catalog }) => {
      const product = await catalog.findProductDetail(productId, storeId);
      if (!product) throw new CommerceError('NOT_FOUND', 'Product not found');
      return product;
    });
  }

  cart(memberId: string): Promise<CartRecord> {
    return this.options.unitOfWork.withTransaction(({ carts }) => carts.getOrCreateActive(memberId));
  }

  addCartItem(memberId: string, variantId: string, quantity: number): Promise<CartRecord> {
    this.assertQuantity(quantity);
    return this.options.unitOfWork.withTransaction(({ carts }) => carts.addItem(memberId, variantId, quantity));
  }

  updateCartItem(memberId: string, itemId: string, quantity: number): Promise<CartRecord> {
    this.assertQuantity(quantity);
    return this.options.unitOfWork.withTransaction(({ carts }) => carts.updateItem(memberId, itemId, quantity));
  }

  removeCartItem(memberId: string, itemId: string): Promise<CartRecord> {
    return this.options.unitOfWork.withTransaction(({ carts }) => carts.removeItem(memberId, itemId));
  }

  checkout(input: { memberId: string; storeId: string; address: AddressSnapshot; idempotencyKey: string; couponId?: string }): Promise<OrderRecord> {
    return this.options.unitOfWork.withTransaction(async (repositories) => {
      const existing = await repositories.orders.findByIdempotencyKey(input.idempotencyKey);
      if (existing) return existing;
      const cart = await repositories.carts.getOrCreateActive(input.memberId);
      if (cart.items.length === 0) throw new CommerceError('EMPTY_CART', 'Cart is empty');
      for (const item of cart.items) {
        if (item.quantity > item.available) throw new CommerceError('OUT_OF_STOCK', `${item.variantName} has insufficient stock`);
      }
      const now = this.now();
      const orderId = this.id();
      const quote = await repositories.benefits.quote(input.memberId, cart.subtotalMinor, input.couponId, now.toISOString());
      const order = await repositories.orders.create({
        id: orderId,
        orderNumber: `D${now.toISOString().replace(/\D/g, '').slice(0, 14)}${orderId.replace(/-/g, '').slice(0, 6).toUpperCase()}`,
        memberId: input.memberId,
        storeId: input.storeId,
        cartId: cart.id,
        currency: cart.currency,
        subtotalMinor: cart.subtotalMinor,
        discountMinor: quote.discountMinor,
        totalMinor: cart.subtotalMinor - quote.discountMinor,
        shippingAddress: input.address,
        idempotencyKey: input.idempotencyKey,
        expiresAt: new Date(now.getTime() + 15 * 60_000).toISOString(),
        items: cart.items,
        paymentId: this.id(),
        adjustments: quote.adjustments,
      });
      if (quote.couponId) await repositories.benefits.reserveCoupon(input.memberId, quote.couponId, order.id, now.toISOString());
      for (const item of cart.items) {
        await repositories.inventory.adjust({ storeId: input.storeId, variantId: item.variantId, onHandDelta: 0, reservedDelta: item.quantity, reason: 'checkout_reservation', businessKey: `reserve:${order.id}:${item.variantId}` });
      }
      await repositories.carts.markConverted(cart.id);
      return order;
    });
  }

  async pay(input: { memberId: string; orderId: string; idempotencyKey: string; paymentMethod?: 'demo' | 'balance' }): Promise<OrderRecord> {
    const order = await this.order(input.memberId, input.orderId);
    if (order.status === 'paid') return order;
    if (order.status !== 'pending_payment') throw new CommerceError('INVALID_STATE', 'Order is not pending payment');
    const result = input.paymentMethod === 'balance' ? {providerPaymentId:`balance:${order.id}`} : await this.options.paymentGateway.confirmSuccess({ orderId: order.id, orderNumber: order.orderNumber, amountMinor: order.totalMinor, currency: order.currency, idempotencyKey: input.idempotencyKey });
    const now=this.now().toISOString();
    return this.options.unitOfWork.withTransaction(async (repositories) => {
      const current = await repositories.orders.findById(order.id);
      if (!current) throw new CommerceError('NOT_FOUND', 'Order not found');
      if (current.status === 'paid') return current;
      if (current.status !== 'pending_payment') throw new CommerceError('INVALID_STATE', 'Order is not pending payment');
      assertOrderTransition(current.status, 'paid');
      if (input.paymentMethod === 'balance') await repositories.benefits.debitBalance(current.memberId,current.totalMinor,current.id,`balance:order:${current.id}`,this.now().toISOString());
      for (const item of current.items) {
        if (item.variantId) await repositories.inventory.adjust({ storeId: current.storeId, variantId: item.variantId, onHandDelta: -item.quantity, reservedDelta: -item.quantity, reason: 'payment_consumption', businessKey: `consume:${current.id}:${item.variantId}` });
      }
      await repositories.orders.markPaymentSucceeded({ orderId: current.id, providerPaymentId: result.providerPaymentId, paidAt: this.now().toISOString(), idempotencyKey: input.idempotencyKey });
      await repositories.benefits.applyPaidOrder(current.memberId, current.id, current.totalMinor, this.now().toISOString());
      return repositories.orders.transition({ orderId: current.id, from: 'pending_payment', to: 'paid', reason: 'simulated_payment_success', actorType: 'payment', idempotencyKey: `order-paid:${input.idempotencyKey}`,now });
    });
  }

  cancel(memberId: string, orderId: string, idempotencyKey: string): Promise<OrderRecord> {
    return this.releaseAndCancel(memberId, orderId, 'member_cancelled', 'member', idempotencyKey);
  }

  async expirePending(): Promise<number> {
    const expired = await this.options.unitOfWork.withTransaction(({ orders }) => orders.listExpiredPending(this.now().toISOString()));
    let count = 0;
    for (const order of expired) {
      await this.releaseAndCancel(order.memberId, order.id, 'payment_timeout', 'system', `timeout:${order.id}`);
      count += 1;
    }
    return count;
  }

  orders(memberId: string): Promise<readonly OrderRecord[]> {
    return this.options.unitOfWork.withTransaction(({ orders }) => orders.listByMember(memberId));
  }

  order(memberId: string, orderId: string): Promise<OrderRecord> {
    return this.options.unitOfWork.withTransaction(async ({ orders }) => {
      const order = await orders.findById(orderId);
      if (!order || order.memberId !== memberId) throw new CommerceError('NOT_FOUND', 'Order not found');
      return order;
    });
  }

  private releaseAndCancel(memberId: string, orderId: string, reason: string, actorType: 'member' | 'system', idempotencyKey: string): Promise<OrderRecord> {
    const now=this.now().toISOString();
    return this.options.unitOfWork.withTransaction(async (repositories) => {
      const current = await repositories.orders.findById(orderId);
      if (!current || current.memberId !== memberId) throw new CommerceError('NOT_FOUND', 'Order not found');
      if (current.status === 'cancelled') {
        await repositories.orders.markPaymentCancelled(current.id);
        return current;
      }
      if (current.status !== 'pending_payment') throw new CommerceError('INVALID_STATE', 'Only pending orders can be cancelled');
      assertOrderTransition(current.status, 'cancelled');
      for (const item of current.items) {
        if (item.variantId) await repositories.inventory.adjust({ storeId: current.storeId, variantId: item.variantId, onHandDelta: 0, reservedDelta: -item.quantity, reason, businessKey: `release:${current.id}:${item.variantId}` });
      }
      await repositories.orders.markPaymentCancelled(current.id);
      await repositories.benefits.releaseOrderCoupon(current.id, this.now().toISOString());
      return repositories.orders.transition({ orderId: current.id, from: 'pending_payment', to: 'cancelled', reason, actorType, idempotencyKey: `order-cancelled:${idempotencyKey}`,now });
    });
  }

  private assertQuantity(quantity: number): void {
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 999) throw new CommerceError('INVALID_QUANTITY', 'Quantity must be an integer from 1 to 999');
  }
}
