import type { PaymentGateway } from './persistence.js';

export class DemoPaymentGateway implements PaymentGateway {
  readonly calls: Array<{ orderId: string; idempotencyKey: string }> = [];
  private readonly results = new Map<string, string>();

  async confirmSuccess(input: { orderId: string; orderNumber: string; amountMinor: number; currency: string; idempotencyKey: string }): Promise<{ providerPaymentId: string }> {
    const existing = this.results.get(input.idempotencyKey);
    if (existing) return { providerPaymentId: existing };
    const providerPaymentId = `demo_${input.orderNumber}_${input.idempotencyKey}`;
    this.results.set(input.idempotencyKey, providerPaymentId);
    this.calls.push({ orderId: input.orderId, idempotencyKey: input.idempotencyKey });
    return { providerPaymentId };
  }
}
