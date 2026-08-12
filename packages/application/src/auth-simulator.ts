import type { AuthGateway,SmsGateway } from './persistence.js';

export class DemoAuthGateway implements AuthGateway {
  async wechatSubject(input: { code: string }): Promise<string> {
    if (!input.code.startsWith('demo-')) throw new Error('Invalid demo WeChat code');
    return `openid:${input.code.slice(5)}`;
  }
}

export class DemoSmsGateway implements SmsGateway {
  readonly deliveries:{phone:string;code:string;deliveryKey:string;deliveryId:string}[]=[];
  async sendPhoneCode(input:{phone:string;code:string;deliveryKey:string}) {
    const existing=this.deliveries.find((item)=>item.deliveryKey===input.deliveryKey);
    if(existing)return {deliveryId:existing.deliveryId};
    const deliveryId=`demo-sms:${input.deliveryKey}`;
    this.deliveries.push({...input,deliveryId});
    return {deliveryId};
  }
}
