import { CustomWorkService,DemoLogisticsGateway,DemoMessageGateway,DemoObjectStorage,DemoPaymentGateway } from '@ecommerce/application';
import { afterEach,beforeEach,describe,expect,it } from 'vitest';
import type { Kysely } from 'kysely';
import { openDatabase } from './connection.js';
import { migrateToLatest } from './migrate.js';
import { seedDatabase } from './seed.js';
import type { Database } from './schema.js';
import { SqliteCustomWorkUnitOfWork } from './custom-work-repository.js';

const selections={base_size:'medium',difficulty:'complex',rush:'48h',packaging:'gift',design:'custom',shipping:'sf'} as const;
describe('custom work vertical slice',()=>{
  let db:Kysely<Database>;let service:CustomWorkService;let logistics:DemoLogisticsGateway;
  beforeEach(async()=>{db=openDatabase({filename:':memory:'});await migrateToLatest(db);await seedDatabase(db);const storage=new DemoObjectStorage();logistics=new DemoLogisticsGateway();service=new CustomWorkService({unitOfWork:new SqliteCustomWorkUnitOfWork(db,storage),paymentGateway:new DemoPaymentGateway(),objectStorage:storage,logistics,messages:new DemoMessageGateway(),now:()=>new Date('2026-08-11T10:00:00.000Z')});});
  afterEach(async()=>db.destroy());
  it('completes quote, payment, acceptance, collaboration, shipping and quality after-sale with audit history',async()=>{
    expect(await service.services()).toHaveLength(5);
    const quote=await service.create({memberId:'member-demo',storeId:'store-main',serviceTypeId:'custom-bespoke',requirement:{subject:'柴犬',colors:['橙','白'],card:'生日快乐'},selections,deliveryMethod:'shipping',address:{recipient:'演示用户',phone:'13800000000',line1:'演示路 1 号',city:'上海'},attachmentKeys:['requirements/dog.jpg'],idempotencyKey:'custom-create-1'});
    expect(quote).toMatchObject({status:'pending_payment',subtotalMinor:20700,discountMinor:0,totalMinor:20700,paymentStatus:'pending'});
    expect((await service.create({memberId:'member-demo',storeId:'store-main',serviceTypeId:'custom-bespoke',requirement:{ignored:true},selections,deliveryMethod:'shipping',idempotencyKey:'custom-create-1'})).id).toBe(quote.id);
    const paid=await service.pay('member-demo',quote.id,'custom-pay-1');expect(paid).toMatchObject({status:'pending_acceptance',paymentStatus:'succeeded'});
    expect((await service.pay('member-demo',quote.id,'custom-pay-1')).progress.filter((item)=>item.toStatus==='pending_acceptance')).toHaveLength(1);
    const accepted=await service.accept(quote.id,'store-main','staff-maker-lin','accept-1');expect(accepted).toMatchObject({status:'in_production',maker:{name:'拼豆师小林'}});
    await service.message(quote.id,'member','耳朵颜色再浅一点',[],'message-1');
    const proposed=await service.proposeChange(quote.id,{subject:'柴犬',earColor:'浅橙'},500,'change-1');const changeId=proposed.changes[0]!.id;
    await service.confirmChange(quote.id,changeId,'member','confirm-member-1');const changed=await service.confirmChange(quote.id,changeId,'store','confirm-store-1');expect(changed.changes[0]).toMatchObject({status:'applied',priceDeltaMinor:500});
    const completed=await service.addProgress(quote.id,'completed','成品制作完成',['progress/final.jpg'],'progress-complete-1');expect(completed.status).toBe('completed');
    await service.addProgress(quote.id,'awaiting_delivery','已包装，等待快递揽收',[],'progress-delivery-1');
    await service.prepareDelivery(quote.id,'sf','SF-DEMO-001','delivery-1');const delivered=await service.deliver(quote.id,'logistics-callback-1');expect(delivered).toMatchObject({status:'delivered',delivery:{status:'delivered',trackingNumber:'SF-DEMO-001'}});expect(delivered.progress.map((item)=>item.toStatus)).toEqual(['pending_payment','pending_acceptance','in_production','in_production','completed','awaiting_delivery','delivered']);
    expect((await service.deliver(quote.id,'logistics-callback-1')).progress.filter((item)=>item.toStatus==='delivered')).toHaveLength(1);expect(logistics.calls).toEqual(['logistics-callback-1']);
    const afterSale=await service.afterSale(quote.id,'quality_rework','边角松动',['quality/evidence.jpg'],'after-sale-1');expect(afterSale).toMatchObject({status:'after_sale',afterSales:[{type:'quality_rework',status:'reworking',refundMinor:0}]});
    expect(await db.selectFrom('outbox_events').selectAll().where('aggregate_id','=',quote.id).execute()).not.toHaveLength(0);
  });
  it('applies full pre-acceptance refund and 30 percent production retention idempotently',async()=>{
    const create=async(key:string)=>service.create({memberId:'member-demo',storeId:'store-main',serviceTypeId:'custom-basic',requirement:{subject:key},selections:{...selections,shipping:'pickup'},deliveryMethod:'pickup',idempotencyKey:key});
    const waiting=await create('cancel-waiting');await service.pay('member-demo',waiting.id,'pay-waiting');const full=await service.afterSale(waiting.id,'cancel','改变计划',[],'cancel-full');expect(full.afterSales[0]).toMatchObject({retainedFeeMinor:0,refundMinor:19500});
    const making=await create('cancel-making');await service.pay('member-demo',making.id,'pay-making');await service.accept(making.id,'store-main','staff-maker-lin','accept-making');const partial=await service.afterSale(making.id,'cancel','改变计划',[],'cancel-partial');expect(partial.afterSales[0]).toMatchObject({retainedFeeMinor:5850,refundMinor:13650});expect((await service.afterSale(making.id,'cancel','ignored',[],'cancel-partial')).afterSales).toHaveLength(1);
  });
});
