import type { AddressSnapshot,Id,PaymentGateway } from './persistence.js';

export type CustomStatus='pending_payment'|'pending_acceptance'|'in_production'|'completed'|'awaiting_delivery'|'delivered'|'cancelled'|'after_sale';
export type PriceComponent='base_size'|'difficulty'|'rush'|'packaging'|'design'|'shipping';
export interface CustomServiceType { id:Id;code:string;name:string;description:string;requiresDesignConfirmation:boolean;acceptanceMinutes:number;options:readonly {component:PriceComponent;optionCode:string;label:string;amountMinor:number}[]; }
export interface CustomQuoteView { serviceType:{id:Id;name:string};deliveryMethod:'pickup'|'shipping';options:readonly {component:PriceComponent;optionCode:string;label:string;amountMinor:number}[];subtotalMinor:number;discountMinor:number;totalMinor:number; }
export interface QuoteCustomWorkInput { memberId:Id;serviceTypeId:Id;selections:Record<PriceComponent,string>;deliveryMethod:'pickup'|'shipping';now:string; }
export interface CustomOrderView { id:Id;orderId:Id;orderNumber:string;memberId:Id;serviceType:{id:Id;name:string};status:CustomStatus;requirement:Readonly<Record<string,unknown>>;deliveryMethod:'pickup'|'shipping';subtotalMinor:number;discountMinor:number;totalMinor:number;version:number;maker:{id:Id;name:string}|null;options:readonly {component:string;optionCode:string;label:string;amountMinor:number}[];attachments:readonly {id:Id;purpose:string;url:string}[];progress:readonly {fromStatus:string|null;toStatus:string;note:string;actorType:string;createdAt:string}[];messages:readonly {senderType:string;body:string;createdAt:string}[];changes:readonly {id:Id;status:string;priceDeltaMinor:number;requirement:Readonly<Record<string,unknown>>}[];delivery:{method:string;status:string;carrier:string|null;trackingNumber:string|null;events:readonly unknown[]}|null;afterSales:readonly {type:string;status:string;retainedFeeMinor:number;refundMinor:number;rule:string}[];paymentStatus:string; }
export interface CreateCustomOrderInput { memberId:Id;storeId:Id;serviceTypeId:Id;requirement:Record<string,unknown>;selections:Record<PriceComponent,string>;deliveryMethod:'pickup'|'shipping';address?:AddressSnapshot;attachmentKeys?:readonly string[];idempotencyKey:string;now:string; }
export interface CustomWorkRepository {
  listServices(now:string):Promise<readonly CustomServiceType[]>; listByMember(memberId:Id):Promise<readonly CustomOrderView[]>; find(id:Id):Promise<CustomOrderView|undefined>;
  quote(input:QuoteCustomWorkInput):Promise<CustomQuoteView>;
  create(input:CreateCustomOrderInput):Promise<CustomOrderView>;
  markPaid(input:{id:Id;providerPaymentId:string;businessKey:string;now:string}):Promise<CustomOrderView>;
  accept(input:{id:Id;storeId:Id;makerId:Id;businessKey:string;now:string}):Promise<CustomOrderView>;
  progress(input:{id:Id;to:'completed'|'awaiting_delivery';note:string;attachmentKeys:readonly string[];businessKey:string;now:string}):Promise<CustomOrderView>;
  message(input:{id:Id;senderType:'member'|'staff'|'maker';body:string;attachmentKeys:readonly string[];businessKey:string;now:string}):Promise<CustomOrderView>;
  proposeChange(input:{id:Id;requirement:Record<string,unknown>;priceDeltaMinor:number;businessKey:string;now:string}):Promise<CustomOrderView>;
  confirmChange(input:{id:Id;changeId:Id;party:'member'|'store';businessKey:string;now:string}):Promise<CustomOrderView>;
  prepareDelivery(input:{id:Id;carrier?:'sf'|'zto';trackingNumber?:string;businessKey:string;now:string}):Promise<CustomOrderView>;
  deliver(input:{id:Id;callbackKey:string;now:string;events:readonly Record<string,unknown>[]}):Promise<CustomOrderView>;
  afterSale(input:{id:Id;type:'cancel'|'quality_rework'|'quality_refund';reason:string;evidenceKeys:readonly string[];businessKey:string;now:string}):Promise<CustomOrderView>;
}
export interface CustomWorkUnitOfWork { withTransaction<T>(work:(repository:CustomWorkRepository)=>Promise<T>):Promise<T>; }
export interface ObjectStorage { putFixture(input:{key:string;mediaType:string}):Promise<{key:string;url:string;checksum:string}>; url(key:string):string; }
export interface LogisticsGateway { tracking(input:{carrier:string;trackingNumber:string;callbackKey:string}):Promise<readonly Record<string,unknown>[]>; }
export interface MessageGateway { send(input:{aggregateId:string;event:string;businessKey:string}):Promise<void>; }
export class CustomWorkError extends Error { constructor(readonly code:'NOT_FOUND'|'INVALID_STATE'|'INVALID_PRICE'|'DEADLINE_EXPIRED'|'QUALITY_EVIDENCE_REQUIRED',message:string){super(message);} }

export class CustomWorkService {
  constructor(private readonly deps:{unitOfWork:CustomWorkUnitOfWork;paymentGateway:PaymentGateway;objectStorage:ObjectStorage;logistics:LogisticsGateway;messages:MessageGateway;now?:()=>Date}){}
  private now(){return (this.deps.now?.()??new Date()).toISOString();}
  services(){return this.deps.unitOfWork.withTransaction((r)=>r.listServices(this.now()));}
  quote(input:Omit<QuoteCustomWorkInput,'now'>){return this.deps.unitOfWork.withTransaction((r)=>r.quote({...input,now:this.now()}));}
  orders(memberId:string){return this.deps.unitOfWork.withTransaction((r)=>r.listByMember(memberId));}
  order(memberId:string,id:string){return this.deps.unitOfWork.withTransaction(async(r)=>{const order=await r.find(id);if(!order||order.memberId!==memberId)throw new CustomWorkError('NOT_FOUND','Custom order not found');return order;});}
  async create(input:Omit<CreateCustomOrderInput,'now'>){for(const key of input.attachmentKeys??[])await this.deps.objectStorage.putFixture({key,mediaType:'image/jpeg'});return this.deps.unitOfWork.withTransaction((r)=>r.create({...input,now:this.now()}));}
  async pay(memberId:string,id:string,businessKey:string){const current=await this.order(memberId,id);if(current.status!=='pending_payment')return current;const payment=await this.deps.paymentGateway.confirmSuccess({orderId:current.orderId,orderNumber:current.orderNumber,amountMinor:current.totalMinor,currency:'CNY',idempotencyKey:businessKey});const next=await this.deps.unitOfWork.withTransaction((r)=>r.markPaid({id,providerPaymentId:payment.providerPaymentId,businessKey,now:this.now()}));await this.deps.messages.send({aggregateId:id,event:'custom.paid',businessKey:`message:${businessKey}`});return next;}
  accept(id:string,storeId:string,makerId:string,businessKey:string){return this.deps.unitOfWork.withTransaction((r)=>r.accept({id,storeId,makerId,businessKey,now:this.now()}));}
  async addProgress(id:string,to:'completed'|'awaiting_delivery',note:string,attachmentKeys:readonly string[],businessKey:string){for(const key of attachmentKeys)await this.deps.objectStorage.putFixture({key,mediaType:'image/jpeg'});return this.deps.unitOfWork.withTransaction((r)=>r.progress({id,to,note,attachmentKeys,businessKey,now:this.now()}));}
  async message(id:string,senderType:'member'|'staff'|'maker',body:string,attachmentKeys:readonly string[],businessKey:string){for(const key of attachmentKeys)await this.deps.objectStorage.putFixture({key,mediaType:'image/jpeg'});return this.deps.unitOfWork.withTransaction((r)=>r.message({id,senderType,body,attachmentKeys,businessKey,now:this.now()}));}
  proposeChange(id:string,requirement:Record<string,unknown>,priceDeltaMinor:number,businessKey:string){return this.deps.unitOfWork.withTransaction((r)=>r.proposeChange({id,requirement,priceDeltaMinor,businessKey,now:this.now()}));}
  confirmChange(id:string,changeId:string,party:'member'|'store',businessKey:string){return this.deps.unitOfWork.withTransaction((r)=>r.confirmChange({id,changeId,party,businessKey,now:this.now()}));}
  prepareDelivery(id:string,carrier:'sf'|'zto'|undefined,trackingNumber:string|undefined,businessKey:string){return this.deps.unitOfWork.withTransaction((r)=>r.prepareDelivery({id,...(carrier?{carrier}:{}),...(trackingNumber?{trackingNumber}:{}),businessKey,now:this.now()}));}
  async deliver(id:string,callbackKey:string){const current=await this.deps.unitOfWork.withTransaction((r)=>r.find(id));if(!current)throw new CustomWorkError('NOT_FOUND','Custom order not found');const events=current.delivery?.carrier&&current.delivery.trackingNumber?await this.deps.logistics.tracking({carrier:current.delivery.carrier,trackingNumber:current.delivery.trackingNumber,callbackKey}):[{status:'picked_up',at:this.now()}];return this.deps.unitOfWork.withTransaction((r)=>r.deliver({id,callbackKey,now:this.now(),events}));}
  async afterSale(id:string,type:'cancel'|'quality_rework'|'quality_refund',reason:string,evidenceKeys:readonly string[],businessKey:string){for(const key of evidenceKeys)await this.deps.objectStorage.putFixture({key,mediaType:'image/jpeg'});const result=await this.deps.unitOfWork.withTransaction((r)=>r.afterSale({id,type,reason,evidenceKeys,businessKey,now:this.now()}));const refundMinor=result.afterSales.find((item)=>item.type===type)?.refundMinor??0;if(refundMinor)await this.deps.paymentGateway.refund({orderId:result.orderId,amountMinor:refundMinor,currency:'CNY',idempotencyKey:`refund:${businessKey}`});return result;}
}
