import type { AuthGateway } from './persistence.js';

export class DemoAuthGateway implements AuthGateway {
  async phoneSubject(input: { phone: string; code: string }): Promise<string> {
    if (input.code !== '123456') throw new Error('Invalid demo verification code');
    return input.phone;
  }
  async wechatSubject(input: { code: string }): Promise<string> {
    if (!input.code.startsWith('demo-')) throw new Error('Invalid demo WeChat code');
    return `openid:${input.code.slice(5)}`;
  }
}
