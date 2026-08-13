import type { Id } from './persistence.js';

export type ConsignmentStatus='pending_review'|'listed'|'sold'|'return_requested'|'returned'|'expired'|'rejected';
export type StorageStatus='pending_review'|'stored'|'overdue'|'picked_up'|'rejected'|'disposed';
export type VerificationTargetType='order_pickup'|'consignment_return'|'storage_pickup'|'coupon'|'custom_delivery';
export interface ItemSnapshot { name:string;size:string;imageUrl:string;note:string;requirement?:Readonly<Record<string,unknown>>;attachments?:readonly string[] }
export interface ConsignmentView { id:Id;number:string;memberId:Id;storeId:Id;sourceCustomOrderId:Id|null;item:ItemSnapshot;askingPriceMinor:number;commissionBps:number;status:ConsignmentStatus;reviewNote:string|null;expiresAt:string|null;settlement:{saleAmountMinor:number;commissionMinor:number;netMinor:number}|null;history:readonly HistoryView[];createdAt:string }
export interface StorageView { id:Id;number:string;memberId:Id;storeId:Id;sourceCustomOrderId:Id|null;item:ItemSnapshot;requestedDays:number;feeMinor:number;status:StorageStatus;credentialNumber:string|null;reviewNote:string|null;expiresAt:string|null;renewals:readonly {days:number;feeMinor:number;newExpiresAt:string}[];history:readonly HistoryView[];pickupConfirmation:{id:Id;status:'pending_member'|'confirmed';storeConfirmedAt:string}|null;createdAt:string }
export interface StoragePickupConfirmationView { id:Id;status:'pending_member'|'confirmed';storeConfirmedAt:string;memberConfirmedAt:string|null;storage:StorageView }
export interface HistoryView { fromStatus:string|null;toStatus:string;action:string;note:string;feeMinor:number;createdAt:string }
export interface WithdrawalView { id:Id;number:string;amountMinor:number;channel:'wechat'|'alipay';status:'processing'|'succeeded'|'failed';providerRequestId:string|null;availableAt:string|null;createdAt:string }
export interface VerificationTokenView { id:Id;token:string;hint:string;targetType:VerificationTargetType;targetId:Id;storeId:Id;status:string;expiresAt:string }
export interface VerificationLogView { id:Id;targetType:string|null;targetId:string|null;storeId:Id;verifierId:Id;result:'success'|'failed';failureReason:string|null;amountMinor:number;memberId:Id|null;createdAt:string }

export interface PayoutGateway { request(input:{memberId:Id;amountMinor:number;channel:'wechat'|'alipay';account:string;idempotencyKey:string;now:string}):Promise<{providerRequestId:string;status:'succeeded';availableAt:string}> }
export class DemoPayoutGateway implements PayoutGateway {
  async request(input:{memberId:Id;amountMinor:number;channel:'wechat'|'alipay';account:string;idempotencyKey:string;now:string}) { let hash=2166136261;for(const char of input.idempotencyKey)hash=Math.imul(hash^char.charCodeAt(0),16777619);const digest=(hash>>>0).toString(16).padStart(8,'0');return {providerRequestId:`payout_${digest}`,status:'succeeded' as const,availableAt:new Date(Date.parse(input.now)+86_400_000).toISOString()}; }
}

export interface Checkpoint5Repository {
  listConsignments(memberId:Id):Promise<readonly ConsignmentView[]>;
  listConsignmentListings(storeId:Id):Promise<readonly ConsignmentView[]>;
  findConsignment(id:Id):Promise<ConsignmentView|undefined>;
  applyConsignment(input:{memberId:Id;storeId:Id;item?:ItemSnapshot;sourceCustomOrderId?:Id;askingPriceMinor:number;idempotencyKey:string;now:string}):Promise<ConsignmentView>;
  reviewConsignment(input:{id:Id;approved:boolean;note:string;staffId:Id;businessKey:string;now:string}):Promise<ConsignmentView>;
  sellConsignment(input:{id:Id;saleAmountMinor:number;businessKey:string;now:string}):Promise<ConsignmentView>;
  renewConsignment(input:{id:Id;businessKey:string;now:string}):Promise<ConsignmentView>;
  requestConsignmentReturn(input:{id:Id;businessKey:string;now:string}):Promise<ConsignmentView>;
  expireConsignments(now:string):Promise<number>;
  withdraw(input:{memberId:Id;amountMinor:number;channel:'wechat'|'alipay';account:string;idempotencyKey:string;now:string;payout:PayoutGateway}):Promise<WithdrawalView>;
  listWithdrawals(memberId:Id):Promise<readonly WithdrawalView[]>;
  listStorages(memberId:Id):Promise<readonly StorageView[]>;
  findStorage(id:Id):Promise<StorageView|undefined>;
  applyStorage(input:{memberId:Id;storeId:Id;item?:ItemSnapshot;sourceCustomOrderId?:Id;days:number;idempotencyKey:string;now:string}):Promise<StorageView>;
  reviewStorage(input:{id:Id;approved:boolean;note:string;staffId:Id;businessKey:string;now:string}):Promise<StorageView>;
  renewStorage(input:{id:Id;days:number;businessKey:string;now:string}):Promise<StorageView>;
  disposeOverdueStorage(input:{id:Id;staffId:Id;businessKey:string;now:string}):Promise<StorageView>;
  expireStorages(now:string):Promise<number>;
  issueToken(input:{memberId:Id;storeId:Id;targetType:VerificationTargetType;targetId:Id;idempotencyKey:string;now:string}):Promise<VerificationTokenView>;
  previewStoragePickup(input:{token:string;storeId:Id;verifierId:Id;now:string}):Promise<StorageView>;
  storeConfirmStoragePickup(input:{token:string;storeId:Id;verifierId:Id;requestKey:string;now:string}):Promise<StoragePickupConfirmationView>;
  memberConfirmStoragePickup(input:{confirmationId:Id;memberId:Id;requestKey:string;now:string}):Promise<StoragePickupConfirmationView>;
  verify(input:{token:string;expectedType:VerificationTargetType;expectedTargetId?:Id;storeId:Id;verifierId:Id;requestKey:string;now:string}):Promise<{log:VerificationLogView;target:unknown}>;
  logs(input:{requesterId?:Id;storeId?:Id;targetType?:VerificationTargetType;result?:'success'|'failed';from?:string;to?:string}):Promise<readonly VerificationLogView[]>;
}

export class Checkpoint5Error extends Error { constructor(public readonly code:'NOT_FOUND'|'INVALID_STATE'|'FORBIDDEN'|'TOKEN_EXPIRED'|'TOKEN_CONSUMED'|'WRONG_STORE'|'WRONG_TYPE'|'WRONG_TARGET'|'INVALID_AMOUNT',message:string){super(message)} }
const nowIso=()=>new Date().toISOString();
export class Checkpoint5Service {
  constructor(private readonly repository:Checkpoint5Repository,private readonly payout:PayoutGateway,private readonly clock:()=>string=nowIso){}
  consignments(memberId:Id){return this.repository.listConsignments(memberId)}
  listings(storeId:Id){return this.repository.listConsignmentListings(storeId)}
  storages(memberId:Id){return this.repository.listStorages(memberId)}
  withdrawals(memberId:Id){return this.repository.listWithdrawals(memberId)}
  applyConsignment(input:{memberId:Id;storeId:Id;item?:ItemSnapshot;sourceCustomOrderId?:Id;askingPriceMinor:number;idempotencyKey:string}){if(!input.item&&!input.sourceCustomOrderId)throw new Checkpoint5Error('INVALID_STATE','Item details or a completed custom order is required');return this.repository.applyConsignment({...input,now:this.clock()})}
  reviewConsignment(input:{id:Id;approved:boolean;note:string;staffId:Id;businessKey:string}){return this.repository.reviewConsignment({...input,now:this.clock()})}
  sellConsignment(input:{id:Id;saleAmountMinor:number;businessKey:string}){return this.repository.sellConsignment({...input,now:this.clock()})}
  renewConsignment(input:{id:Id;businessKey:string}){return this.repository.renewConsignment({...input,now:this.clock()})}
  requestConsignmentReturn(input:{id:Id;businessKey:string}){return this.repository.requestConsignmentReturn({...input,now:this.clock()})}
  withdraw(input:{memberId:Id;amountMinor:number;channel:'wechat'|'alipay';account:string;idempotencyKey:string}){if(input.amountMinor<1000)throw new Checkpoint5Error('INVALID_AMOUNT','Minimum withdrawal is 1000 minor units');return this.repository.withdraw({...input,now:this.clock(),payout:this.payout})}
  applyStorage(input:{memberId:Id;storeId:Id;item?:ItemSnapshot;sourceCustomOrderId?:Id;days:number;idempotencyKey:string}){if(!input.item&&!input.sourceCustomOrderId)throw new Checkpoint5Error('INVALID_STATE','Item details or a completed custom order is required');return this.repository.applyStorage({...input,now:this.clock()})}
  reviewStorage(input:{id:Id;approved:boolean;note:string;staffId:Id;businessKey:string}){return this.repository.reviewStorage({...input,now:this.clock()})}
  renewStorage(input:{id:Id;days:number;businessKey:string}){return this.repository.renewStorage({...input,now:this.clock()})}
  disposeOverdueStorage(input:{id:Id;staffId:Id;businessKey:string}){return this.repository.disposeOverdueStorage({...input,now:this.clock()})}
  issueToken(input:{memberId:Id;storeId:Id;targetType:VerificationTargetType;targetId:Id;idempotencyKey:string}){return this.repository.issueToken({...input,now:this.clock()})}
  previewStoragePickup(input:{token:string;storeId:Id;verifierId:Id}){return this.repository.previewStoragePickup({...input,now:this.clock()})}
  storeConfirmStoragePickup(input:{token:string;storeId:Id;verifierId:Id;requestKey:string}){return this.repository.storeConfirmStoragePickup({...input,now:this.clock()})}
  memberConfirmStoragePickup(input:{confirmationId:Id;memberId:Id;requestKey:string}){return this.repository.memberConfirmStoragePickup({...input,now:this.clock()})}
  verify(input:{token:string;expectedType:VerificationTargetType;expectedTargetId?:Id;storeId:Id;verifierId:Id;requestKey:string}){return this.repository.verify({...input,now:this.clock()})}
  logs(input:{requesterId?:Id;storeId?:Id;targetType?:VerificationTargetType;result?:'success'|'failed';from?:string;to?:string}){return this.repository.logs(input)}
  async exportCsv(input:{requesterId?:Id;storeId?:Id;targetType?:VerificationTargetType;result?:'success'|'failed';from?:string;to?:string}){const rows=await this.logs(input);const esc=(v:unknown)=>`"${String(v??'').replaceAll('"','""')}"`;return ['id,time,type,target,store,verifier,result,failure,amount_minor,member',...rows.map(r=>[r.id,r.createdAt,r.targetType,r.targetId,r.storeId,r.verifierId,r.result,r.failureReason,r.amountMinor,r.memberId].map(esc).join(','))].join('\r\n')+'\r\n'}
  async expire(){const now=this.clock();return {consignments:await this.repository.expireConsignments(now),storages:await this.repository.expireStorages(now)}}
}
