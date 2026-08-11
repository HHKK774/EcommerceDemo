import { describe, expect, it } from 'vitest';
import { assertOrderTransition, lineTotal } from './index.js';

describe('commerce order rules', () => {
  it('accepts payment/cancellation from pending and rejects terminal transitions', () => {
    expect(() => assertOrderTransition('pending_payment','paid')).not.toThrow();
    expect(() => assertOrderTransition('pending_payment','cancelled')).not.toThrow();
    expect(() => assertOrderTransition('cancelled','paid')).toThrow('Invalid order transition');
  });

  it('calculates integer minor-unit line totals and rejects invalid input', () => {
    expect(lineTotal(5000, 3)).toBe(15000);
    expect(() => lineTotal(0.1, 2)).toThrow('Invalid unit price');
    expect(() => lineTotal(100, 0)).toThrow('Invalid quantity');
  });
});
