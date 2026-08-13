export type NotificationNavigation={page:'orders'|'custom'|'custody'|'member'|'messages';detailId:string|null;markRead:boolean;returnTo:'messages'};

export function notificationNavigation(input:{link:string|null;readAt:string|null}):NotificationNavigation{
  const order=input.link?.match(/^\/orders\/([^/?#]+)$/);
  if(order?.[1])return {page:'orders',detailId:decodeURIComponent(order[1]),markRead:input.readAt===null,returnTo:'messages'};
  const custom=input.link?.match(/^\/custom-orders\/([^/?#]+)$/);
  if(custom?.[1])return {page:'custom',detailId:decodeURIComponent(custom[1]),markRead:input.readAt===null,returnTo:'messages'};
  if(input.link==='/custody')return {page:'custody',detailId:null,markRead:input.readAt===null,returnTo:'messages'};
  if(input.link==='/member')return {page:'member',detailId:null,markRead:input.readAt===null,returnTo:'messages'};
  return {page:'messages',detailId:null,markRead:input.readAt===null,returnTo:'messages'};
}
