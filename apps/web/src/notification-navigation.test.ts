import { describe,expect,it } from 'vitest';
import { notificationNavigation } from './notification-navigation.js';

describe('notification navigation',()=>{
  it.each([
    ['/orders/order-1',{page:'orders',detailId:'order-1'}],
    ['/custom-orders/custom-1',{page:'custom',detailId:'custom-1'}],
    ['/custody',{page:'custody',detailId:null}],
    ['/member',{page:'member',detailId:null}],
  ] as const)('routes %s to its precise detail and preserves the message return path',(link,target)=>{
    expect(notificationNavigation({link,readAt:null})).toEqual({...target,markRead:true,returnTo:'messages'});
  });

  it('does not re-mark an already read message',()=>{
    expect(notificationNavigation({link:'/orders/order-1',readAt:'2026-08-12T00:00:00.000Z'}).markRead).toBe(false);
  });
});
