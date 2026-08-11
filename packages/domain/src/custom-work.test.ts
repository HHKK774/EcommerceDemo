import { describe,expect,it } from 'vitest';
import { assertCustomWorkTransition,productionCancellation } from './index.js';
describe('custom work rules',()=>{
  it('allows the delivery path and rejects skipped production',()=>{expect(()=>assertCustomWorkTransition('pending_acceptance','in_production')).not.toThrow();expect(()=>assertCustomWorkTransition('pending_acceptance','delivered')).toThrow();});
  it('retains thirty percent during production cancellation',()=>expect(productionCancellation(12345)).toEqual({retainedFeeMinor:3703,refundMinor:8642}));
});
