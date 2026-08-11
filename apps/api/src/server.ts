import { DemoAuthGateway, DemoPaymentGateway, CommerceService, MembershipService } from '@ecommerce/application';
import { migrateToLatest, openDatabase, seedDatabase, SqliteUnitOfWork } from '@ecommerce/database';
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
const membership = new MembershipService({ unitOfWork, paymentGateway, authGateway: new DemoAuthGateway() });
const app = createApp(service,membership);
const webDist = resolve(process.cwd(), 'apps/web/dist');
if (existsSync(webDist)) await app.register(fastifyStatic, { root: webDist });

const timer = setInterval(() => { void service.expirePending().catch((error: unknown) => app.log.error(error)); }, 60_000);
timer.unref();
app.addHook('onClose', async () => { clearInterval(timer); await db.destroy(); });
await app.listen({ host: process.env.HOST ?? '127.0.0.1', port: Number(process.env.PORT ?? 3000) });
