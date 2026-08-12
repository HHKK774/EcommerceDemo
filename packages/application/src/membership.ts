import type { AuthGateway, IdentityProvider, MemberBenefitSnapshot, PaymentGateway, RechargeRecord, SmsGateway, UnitOfWork } from './persistence.js';

const demoPhoneCode='123456';
const demoPhoneCodeHash='8d969eef6ecad3c29a3a629280e686cff8ca611c3ddbe644d5a2f9fe7c0';

export class MembershipError extends Error {
  constructor(public readonly code: 'NOT_FOUND' | 'INVALID_AMOUNT' | 'INSUFFICIENT_POINTS' | 'INVALID_IDENTITY' | 'INVALID_COUPON', message: string) { super(message); }
}

export class MembershipService {
  private readonly now: () => Date;
  private readonly id: () => string;
  constructor(private readonly options: { unitOfWork: UnitOfWork; paymentGateway: PaymentGateway; authGateway: AuthGateway; smsGateway:SmsGateway; now?: () => Date; id?: () => string }) {
    this.now = options.now ?? (() => new Date());
    this.id = options.id ?? (() => crypto.randomUUID());
  }

  overview(memberId: string): Promise<MemberBenefitSnapshot> {
    return this.options.unitOfWork.withTransaction(async ({ benefits }) => {
      await benefits.expirePoints(memberId, this.now().toISOString());
      return benefits.overview(memberId, this.now().toISOString());
    });
  }

  async sendPhoneCode(phone:string) {
    const id=this.id(),now=this.now(),expiresAt=new Date(now.getTime()+5*60_000).toISOString();
    await this.options.unitOfWork.withTransaction(({benefits})=>benefits.createPhoneChallenge({id,phone,codeHash:demoPhoneCodeHash,expiresAt,now:now.toISOString()}));
    try {
      const delivery=await this.options.smsGateway.sendPhoneCode({phone,code:demoPhoneCode,deliveryKey:id});
      await this.options.unitOfWork.withTransaction(({benefits})=>benefits.markPhoneChallengeDelivered({id,deliveryId:delivery.deliveryId,now:this.now().toISOString()}));
      return {phone,expiresAt,deliveryId:delivery.deliveryId};
    } catch(error) { await this.options.unitOfWork.withTransaction(({benefits})=>benefits.markPhoneChallengeDeliveryFailed(id,this.now().toISOString())); throw error; }
  }

  async login(input: { provider: IdentityProvider; phone?: string; code: string; memberId: string }): Promise<MemberBenefitSnapshot> {
    if(input.provider==='phone') {
      return this.options.unitOfWork.withTransaction(async({benefits})=>{
        const phone=input.phone??'';
        if(!await benefits.consumePhoneChallenge({phone,codeHash:input.code===demoPhoneCode?demoPhoneCodeHash:'invalid',now:this.now().toISOString()})) throw new MembershipError('INVALID_IDENTITY','Invalid or expired verification code');
        const existing=await benefits.findMemberByIdentity('phone',phone);
        if(existing&&existing!==input.memberId)throw new MembershipError('INVALID_IDENTITY','Identity belongs to another member');
        await benefits.bindIdentity(input.memberId,'phone',phone,this.now().toISOString());
        return benefits.overview(input.memberId,this.now().toISOString());
      });
    }
    let subject: string;
    try {
      subject = await this.options.authGateway.wechatSubject({ code: input.code });
    } catch (error) { throw new MembershipError('INVALID_IDENTITY', error instanceof Error ? error.message : 'Identity verification failed'); }
    return this.options.unitOfWork.withTransaction(async ({ benefits }) => {
      const existing = await benefits.findMemberByIdentity(input.provider, subject);
      if (existing && existing !== input.memberId) throw new MembershipError('INVALID_IDENTITY', 'Identity belongs to another member');
      await benefits.bindIdentity(input.memberId, input.provider, subject, this.now().toISOString());
      return benefits.overview(input.memberId, this.now().toISOString());
    });
  }


  async recharge(input: { memberId: string; amountMinor: number; idempotencyKey: string }): Promise<RechargeRecord> {
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor < 100) throw new MembershipError('INVALID_AMOUNT', 'Recharge must be at least 100 minor units');
    const now = this.now();
    const recharge = await this.options.unitOfWork.withTransaction(({ benefits }) => benefits.createRecharge({ id: this.id(), memberId: input.memberId, amountMinor: input.amountMinor, idempotencyKey: input.idempotencyKey, now: now.toISOString() }));
    if (recharge.status === 'succeeded') return recharge;
    const payment = await this.options.paymentGateway.confirmSuccess({ orderId: recharge.id, orderNumber: recharge.rechargeNumber, amountMinor: recharge.amountMinor, currency: 'CNY', idempotencyKey: input.idempotencyKey });
    return this.options.unitOfWork.withTransaction(({ benefits }) => benefits.completeRecharge({ rechargeId: recharge.id, callbackKey: input.idempotencyKey, providerPaymentId: payment.providerPaymentId, paidAt: this.now().toISOString() }));
  }

  redeemPoints(input: { memberId: string; points: number; idempotencyKey: string }): Promise<MemberBenefitSnapshot> {
    if (!Number.isSafeInteger(input.points) || input.points < 100) throw new MembershipError('INVALID_AMOUNT', 'Redeem at least 100 points');
    return this.options.unitOfWork.withTransaction(async ({ benefits }) => {
      try { return await benefits.redeemPoints({ memberId: input.memberId, points: input.points, businessKey: `redeem:${input.idempotencyKey}`, now: this.now().toISOString() }); }
      catch (error) { if (error instanceof Error && error.message.includes('Insufficient points')) throw new MembershipError('INSUFFICIENT_POINTS', error.message); throw error; }
    });
  }

  issueCoupon(input: { memberId: string; definitionId: string; idempotencyKey: string }): Promise<MemberBenefitSnapshot> {
    return this.options.unitOfWork.withTransaction(async ({ benefits }) => {
      try { await benefits.issueCoupon({ memberId: input.memberId, definitionId: input.definitionId, businessKey: `coupon:${input.idempotencyKey}`, issuedBy: 'member_claim', now: this.now().toISOString() }); }
      catch (error) { if (error instanceof Error && error.message.includes('Coupon')) throw new MembershipError('INVALID_COUPON', error.message); throw error; }
      return benefits.overview(input.memberId, this.now().toISOString());
    });
  }
}
