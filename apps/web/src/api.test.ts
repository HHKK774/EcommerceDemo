import { describe, expect, it, vi } from 'vitest';
import { api } from './api.js';

describe('browser API client', () => {
  it('does not send a JSON content type when DELETE has no body', async () => {
    const request = vi.fn<typeof fetch>(async (_input, init) => {
      expect(new Headers(init?.headers).has('content-type')).toBe(false);
      return new Response(JSON.stringify({ items:[] }), { status:200,headers:{ 'content-type':'application/json' } });
    });

    await expect(api('/api/cart/items/item-1',{ method:'DELETE' },request)).resolves.toEqual({ items:[] });
    expect(request).toHaveBeenCalledOnce();
  });
});
