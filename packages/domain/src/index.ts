export type CommerceOrderStatus = 'pending_payment' | 'paid' | 'fulfilling' | 'ready' | 'completed' | 'cancelled' | 'refunded';

const transitions: Readonly<Record<CommerceOrderStatus, readonly CommerceOrderStatus[]>> = {
  pending_payment: ['paid', 'cancelled'],
  paid: ['fulfilling', 'cancelled', 'refunded'],
  fulfilling: ['ready', 'cancelled', 'refunded'],
  ready: ['completed', 'refunded'],
  completed: ['refunded'],
  cancelled: [],
  refunded: [],
};

export function assertOrderTransition(from: CommerceOrderStatus, to: CommerceOrderStatus): void {
  if (!transitions[from].includes(to)) throw new Error(`Invalid order transition: ${from} -> ${to}`);
}

export function lineTotal(unitPriceMinor: number, quantity: number): number {
  if (!Number.isSafeInteger(unitPriceMinor) || unitPriceMinor < 0) throw new Error('Invalid unit price');
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 999) throw new Error('Invalid quantity');
  const total = unitPriceMinor * quantity;
  if (!Number.isSafeInteger(total)) throw new Error('Line total overflow');
  return total;
}

export function basisPointDiscount(amountMinor: number, discountBps: number): number {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) throw new Error('Invalid amount');
  if (!Number.isSafeInteger(discountBps) || discountBps < 0 || discountBps > 10000) throw new Error('Invalid discount');
  return Math.floor(amountMinor * (10000 - discountBps) / 10000);
}

export function earnedPoints(amountMinor: number, multiplierBps: number): number {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) throw new Error('Invalid amount');
  if (!Number.isSafeInteger(multiplierBps) || multiplierBps < 10000) throw new Error('Invalid multiplier');
  return Math.floor((amountMinor / 100) * multiplierBps / 10000);
}

export type CustomWorkStatus = 'pending_payment'|'pending_acceptance'|'in_production'|'completed'|'awaiting_delivery'|'delivered'|'cancelled'|'after_sale';
const customTransitions: Readonly<Record<CustomWorkStatus, readonly CustomWorkStatus[]>> = {
  pending_payment:['pending_acceptance','cancelled'], pending_acceptance:['in_production','cancelled'],
  in_production:['completed','cancelled'], completed:['awaiting_delivery','after_sale'],
  awaiting_delivery:['delivered','after_sale'], delivered:['after_sale'], cancelled:[], after_sale:['in_production'],
};
export function assertCustomWorkTransition(from:CustomWorkStatus,to:CustomWorkStatus):void { if(!customTransitions[from].includes(to)) throw new Error(`Invalid custom work transition: ${from} -> ${to}`); }
export function productionCancellation(totalMinor:number):{retainedFeeMinor:number;refundMinor:number}{
  if(!Number.isSafeInteger(totalMinor)||totalMinor<0) throw new Error('Invalid custom work total');
  const retainedFeeMinor=Math.floor(totalMinor*3000/10000); return {retainedFeeMinor,refundMinor:totalMinor-retainedFeeMinor};
}
