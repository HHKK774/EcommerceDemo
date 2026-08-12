import { Checkpoint5Service, DemoPayoutGateway, DemoAuthGateway,DemoSmsGateway,DemoLogisticsGateway,DemoMessageGateway,DemoObjectStorage, DemoPaymentGateway, CommerceService,CustomWorkService, MembershipService } from '@ecommerce/application';
import { migrateToLatest, openDatabase, seedDatabase,SqliteCheckpoint5Repository,SqliteCustomWorkUnitOfWork, SqliteUnitOfWork } from '@ecommerce/database';
import fastifyStatic from '@fastify/static';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createApp } from './app.js';

const dataDir = resolve(process.cwd(), 'data');
mkdirSync(dataDir, { recursive: true });
const db = openDatabase({ filename: process.env.DATABASE_PATH ?? resolve(dataDir, 'ecommerce.sqlite') });
await migrateToLatest(db);
await seedDatabase(db);
const unitOfWork = new SqliteUnitOfWork(db);
const paymentGateway = new DemoPaymentGateway();
const service = new CommerceService({ unitOfWork, paymentGateway });
const membership = new MembershipService({ unitOfWork, paymentGateway, authGateway: new DemoAuthGateway(), smsGateway:new DemoSmsGateway() });
const objectStorage=new DemoObjectStorage();
const custom=new CustomWorkService({unitOfWork:new SqliteCustomWorkUnitOfWork(db,objectStorage),paymentGateway,objectStorage,logistics:new DemoLogisticsGateway(),messages:new DemoMessageGateway()});
const checkpoint5=new Checkpoint5Service(new SqliteCheckpoint5Repository(db),new DemoPayoutGateway());
const app = createApp(service,membership,custom,checkpoint5);
const webDist = resolve(process.cwd(), 'apps/web/dist');
if (existsSync(webDist)) await app.register(fastifyStatic, { root: webDist });

const timer = setInterval(() => { void service.expirePending().catch((error: unknown) => app.log.error(error)); }, 60_000);
timer.unref();
const checkpoint5Timer=setInterval(()=>{void checkpoint5.expire().catch((error:unknown)=>app.log.error(error))},60_000);checkpoint5Timer.unref();
app.addHook('onClose', async () => { clearInterval(timer);clearInterval(checkpoint5Timer); await db.destroy(); });
await app.listen({ host: process.env.HOST ?? '127.0.0.1', port: Number(process.env.PORT ?? 3000) });
