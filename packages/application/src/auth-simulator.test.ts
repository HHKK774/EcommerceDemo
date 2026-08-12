import { describe,expect,it } from 'vitest';
import { DemoSmsGateway } from './auth-simulator.js';

describe('DemoSmsGateway',()=>{
  it('simulates idempotent delivery without owning challenge state',async()=>{
    const gateway=new DemoSmsGateway();
    const first=await gateway.sendPhoneCode({phone:'13800000000',code:'123456',deliveryKey:'challenge-1'});
    const replay=await gateway.sendPhoneCode({phone:'13800000000',code:'123456',deliveryKey:'challenge-1'});
    expect(replay).toEqual(first);
    expect(gateway.deliveries).toHaveLength(1);
  });
});
