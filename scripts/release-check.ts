import { performance } from 'node:perf_hooks';
import { CommerceService,CustomWorkService,DemoAuthGateway,DemoLogisticsGateway,DemoMessageGateway,DemoObjectStorage,DemoPaymentGateway,DemoSmsGateway,DemoWechatMessageGateway,MembershipService,NotificationService } from '@ecommerce/application';
import { migrateToLatest,openDatabase,seedDatabase,SqliteCustomWorkUnitOfWork,SqliteNotificationStore,SqliteUnitOfWork } from '@ecommerce/database';
import { createApp } from '../apps/api/src/app.js';

const db=openDatabase({filename:':memory:'});await migrateToLatest(db);await seedDatabase(db);
const uow=new SqliteUnitOfWork(db),payment=new DemoPaymentGateway(),storage=new DemoObjectStorage();
const commerce=new CommerceService({unitOfWork:uow,paymentGateway:payment});
const app=createApp(commerce,new MembershipService({unitOfWork:uow,paymentGateway:payment,authGateway:new DemoAuthGateway(),smsGateway:new DemoSmsGateway()}),new CustomWorkService({unitOfWork:new SqliteCustomWorkUnitOfWork(db,storage),paymentGateway:payment,objectStorage:storage,logistics:new DemoLogisticsGateway(),messages:new DemoMessageGateway()}),undefined,new NotificationService(new SqliteNotificationStore(db),new DemoWechatMessageGateway()));

const health=await app.inject({method:'GET',url:'/api/health'});
if(health.statusCode!==200||health.headers['x-content-type-options']!=='nosniff'||health.headers['x-frame-options']!=='DENY')throw new Error('Security header gate failed');
const products=await app.inject({method:'GET',url:'/api/products'});if(products.statusCode!==200)throw new Error('Catalog gate failed');
await app.inject({method:'POST',url:'/api/cart/items',payload:{variantId:'variant-starter-small',quantity:1}});
const checkout=await app.inject({method:'POST',url:'/api/checkout',payload:{idempotencyKey:'release-checkout',address:{recipient:'演示用户',phone:'13800000000',line1:'演示路 1 号',city:'上海'}}});
if(checkout.statusCode!==201)throw new Error(`Checkout gate failed: ${checkout.body}`);
const orderId=checkout.json().id as string;
if((await app.inject({method:'POST',url:`/api/orders/${orderId}/pay`,payload:{idempotencyKey:'release-pay'}})).statusCode!==200)throw new Error('Payment gate failed');
const inbox=await app.inject({method:'GET',url:'/api/notifications'});if(inbox.statusCode!==200||inbox.json().unreadCount<2)throw new Error('Notification persistence gate failed');
const notificationId=inbox.json().items[0].id as string;await app.inject({method:'PATCH',url:`/api/notifications/${notificationId}/read`});
if((await app.inject({method:'GET',url:'/api/notifications'})).json().items.find((item:{id:string})=>item.id===notificationId).readAt===null)throw new Error('Read-state refresh gate failed');

const samples:number[]=[];const total=250,parallel=25;const started=performance.now();
for(let offset=0;offset<total;offset+=parallel){await Promise.all(Array.from({length:parallel},async()=>{const one=performance.now();const response=await app.inject({method:'GET',url:'/api/products'});samples.push(performance.now()-one);if(response.statusCode!==200)throw new Error('Performance probe request failed')}))}
samples.sort((a,b)=>a-b);const duration=performance.now()-started;const p95=samples[Math.floor(samples.length*.95)]??0;
console.log(JSON.stringify({gate:'release-check',requests:total,maxParallel:parallel,durationMs:Number(duration.toFixed(1)),requestsPerSecond:Number((total/(duration/1000)).toFixed(1)),p95Ms:Number(p95.toFixed(1)),scope:'in-process Fastify inject on one local process; not an external concurrency or compliance certification'}));
await app.close();await db.destroy();
