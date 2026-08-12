import type { Kysely } from 'kysely';
import type { Database } from './schema.js';

const now = '2026-08-09T00:00:00.000Z';

export async function seedDatabase(db: Kysely<Database>): Promise<void> {
  await db.transaction().execute(async (trx) => {
    await trx.insertInto('member_levels').values([
      { id: 'level-normal', code: 'normal', name: '普通', rank: 0, discount_bps: 10000, recharge_threshold_minor: 0, spend_threshold_minor: 0, point_multiplier_bps: 10000, created_at: now, updated_at: now },
      { id: 'level-silver', code: 'silver', name: '白银', rank: 1, discount_bps: 9800, recharge_threshold_minor: 5000, spend_threshold_minor: 0, point_multiplier_bps: 12000, created_at: now, updated_at: now },
      { id: 'level-gold', code: 'gold', name: '黄金', rank: 2, discount_bps: 9500, recharge_threshold_minor: 20000, spend_threshold_minor: 10000, point_multiplier_bps: 15000, created_at: now, updated_at: now },
      { id: 'level-diamond', code: 'diamond', name: '钻石', rank: 3, discount_bps: 9000, recharge_threshold_minor: 50000, spend_threshold_minor: 30000, point_multiplier_bps: 20000, created_at: now, updated_at: now },
    ]).onConflict((oc) => oc.column('id').doUpdateSet((eb) => ({ name: eb.ref('excluded.name'), rank: eb.ref('excluded.rank'), discount_bps: eb.ref('excluded.discount_bps'), recharge_threshold_minor: eb.ref('excluded.recharge_threshold_minor'), spend_threshold_minor: eb.ref('excluded.spend_threshold_minor'), point_multiplier_bps: eb.ref('excluded.point_multiplier_bps'), updated_at: now }))).execute();
    await trx.insertInto('members').values({ id: 'member-demo', member_number: 'M000001', nickname: 'Demo Member', avatar_url: null, level_id: 'level-normal', status: 'active', cumulative_recharge_minor: 0, cumulative_spend_minor: 0, created_at: now, updated_at: now }).onConflict((oc) => oc.column('id').doUpdateSet({ nickname: 'Demo Member', status: 'active', updated_at: now })).execute();
    await trx.insertInto('auth_identities').values({ id: 'identity-demo', member_id: 'member-demo', provider: 'demo', provider_subject: 'demo-member', verified_at: now, created_at: now, updated_at: now }).onConflict((oc) => oc.column('id').doUpdateSet({ member_id: 'member-demo', verified_at: now, updated_at: now })).execute();
    await trx.insertInto('stores').values({ id: 'store-main', code: 'MAIN', name: 'Demo Main Store', status: 'active', created_at: now, updated_at: now }).onConflict((oc) => oc.column('id').doUpdateSet({ name: 'Demo Main Store', status: 'active', updated_at: now })).execute();
    await trx.insertInto('categories').values({ id: 'category-beads', parent_id: null, slug: 'beads', name: '拼豆材料', sort_order: 10, status: 'active', created_at: now, updated_at: now }).onConflict((oc) => oc.column('id').doUpdateSet({ name: '拼豆材料', status: 'active', updated_at: now })).execute();
    await trx.insertInto('products').values({ id: 'product-starter-kit', category_id: 'category-beads', slug: 'starter-kit', name: '拼豆入门套装', description: 'Demo catalog product', status: 'published', published_at: now, created_at: now, updated_at: now }).onConflict((oc) => oc.column('id').doUpdateSet({ name: '拼豆入门套装', status: 'published', published_at: now, updated_at: now })).execute();
    await trx.insertInto('product_variants').values([
      { id: 'variant-starter-small', product_id: 'product-starter-kit', sku: 'KIT-S', name: '小套装', price_minor: 5000, compare_at_minor: null, status: 'active', created_at: now, updated_at: now },
      { id: 'variant-starter-large', product_id: 'product-starter-kit', sku: 'KIT-L', name: '大套装', price_minor: 10000, compare_at_minor: 12000, status: 'active', created_at: now, updated_at: now },
    ]).onConflict((oc) => oc.column('id').doUpdateSet((eb) => ({ name: eb.ref('excluded.name'), price_minor: eb.ref('excluded.price_minor'), compare_at_minor: eb.ref('excluded.compare_at_minor'), status: eb.ref('excluded.status'), updated_at: now }))).execute();
    await trx.insertInto('inventories').values([
      { store_id: 'store-main', variant_id: 'variant-starter-small', on_hand: 25, reserved: 0, version: 0, created_at: now, updated_at: now },
      { store_id: 'store-main', variant_id: 'variant-starter-large', on_hand: 10, reserved: 0, version: 0, created_at: now, updated_at: now },
    ]).onConflict((oc) => oc.columns(['store_id','variant_id']).doNothing()).execute();
    await trx.insertInto('inventory_movements').values([
      { id: 'movement-seed-small', store_id: 'store-main', variant_id: 'variant-starter-small', on_hand_delta: 25, reserved_delta: 0, reason: 'seed-opening-balance', business_key: 'seed:inventory:small', created_at: now },
      { id: 'movement-seed-large', store_id: 'store-main', variant_id: 'variant-starter-large', on_hand_delta: 10, reserved_delta: 0, reason: 'seed-opening-balance', business_key: 'seed:inventory:large', created_at: now },
    ]).onConflict((oc) => oc.column('business_key').doNothing()).execute();
    await trx.insertInto('carts').values({ id: 'cart-demo', member_id: 'member-demo', status: 'active', currency: 'CNY', created_at: now, updated_at: now }).onConflict((oc) => oc.column('id').doNothing()).execute();
    await trx.insertInto('balance_accounts').values({ member_id:'member-demo',balance_minor:0,version:0,created_at:now,updated_at:now }).onConflict((oc)=>oc.column('member_id').doNothing()).execute();
    await trx.insertInto('point_accounts').values({ member_id:'member-demo',balance:0,version:0,created_at:now,updated_at:now }).onConflict((oc)=>oc.column('member_id').doNothing()).execute();
    await trx.insertInto('coupon_definitions').values([
      { id:'coupon-new-member-5',code:'NEW5',name:'新人满 50 减 5',amount_minor:500,minimum_spend_minor:5000,minimum_level_rank:0,validity_days:30,status:'active',created_at:now,updated_at:now },
      { id:'coupon-silver-10',code:'SILVER10',name:'白银满 100 减 10',amount_minor:1000,minimum_spend_minor:10000,minimum_level_rank:1,validity_days:30,status:'active',created_at:now,updated_at:now },
    ]).onConflict((oc)=>oc.column('id').doUpdateSet((eb)=>({name:eb.ref('excluded.name'),amount_minor:eb.ref('excluded.amount_minor'),minimum_spend_minor:eb.ref('excluded.minimum_spend_minor'),minimum_level_rank:eb.ref('excluded.minimum_level_rank'),validity_days:eb.ref('excluded.validity_days'),status:eb.ref('excluded.status'),updated_at:now}))).execute();
    await trx.insertInto('member_coupons').values({id:'member-coupon-welcome',definition_id:'coupon-new-member-5',member_id:'member-demo',status:'available',issued_by:'registration',issue_business_key:'seed:coupon:welcome',valid_from:now,expires_at:'2099-12-31T23:59:59.999Z',reserved_order_id:null,used_order_id:null,used_at:null,created_at:now,updated_at:now}).onConflict((oc)=>oc.column('issue_business_key').doNothing()).execute();
    await trx.insertInto('staff_accounts').values([
      {id:'staff-manager-main',store_id:'store-main',code:'MANAGER-01',display_name:'演示店长',role:'manager',status:'active',created_at:now,updated_at:now},
      {id:'staff-maker-lin',store_id:'store-main',code:'MAKER-01',display_name:'拼豆师小林',role:'maker',status:'active',created_at:now,updated_at:now},
    ]).onConflict((oc)=>oc.column('id').doUpdateSet((eb)=>({display_name:eb.ref('excluded.display_name'),status:eb.ref('excluded.status'),updated_at:now}))).execute();
    await trx.insertInto('consignment_policies').values({store_id:'store-main',commission_bps:1000,duration_days:90,renewal_days:30,renewal_fee_minor:500,overdue_fee_daily_minor:100,updated_at:now}).onConflict((oc)=>oc.column('store_id').doUpdateSet((eb)=>({commission_bps:eb.ref('excluded.commission_bps'),duration_days:eb.ref('excluded.duration_days'),renewal_days:eb.ref('excluded.renewal_days'),renewal_fee_minor:eb.ref('excluded.renewal_fee_minor'),overdue_fee_daily_minor:eb.ref('excluded.overdue_fee_daily_minor'),updated_at:now}))).execute();
    await trx.insertInto('storage_policies').values({store_id:'store-main',daily_fee_minor:50,renewal_fee_minor:200,overdue_daily_fee_minor:100,overdue_grace_days:7,updated_at:now}).onConflict((oc)=>oc.column('store_id').doUpdateSet((eb)=>({daily_fee_minor:eb.ref('excluded.daily_fee_minor'),renewal_fee_minor:eb.ref('excluded.renewal_fee_minor'),overdue_daily_fee_minor:eb.ref('excluded.overdue_daily_fee_minor'),overdue_grace_days:eb.ref('excluded.overdue_grace_days'),updated_at:now}))).execute();
    await trx.insertInto('staff_permissions').values([
      {staff_id:'staff-manager-main',permission:'consignment_review',created_at:now},
      {staff_id:'staff-manager-main',permission:'storage_review',created_at:now},
      {staff_id:'staff-manager-main',permission:'verification_execute',created_at:now},
      {staff_id:'staff-manager-main',permission:'verification_export',created_at:now},
    ]).onConflict((oc)=>oc.columns(['staff_id','permission']).doNothing()).execute();
    await trx.insertInto('custom_service_types').values([
      {id:'custom-basic',code:'basic',name:'基础代拼',description:'按图制作，适合标准尺寸',requires_design_confirmation:0,acceptance_minutes:120,status:'active',sort_order:10,created_at:now,updated_at:now},
      {id:'custom-materials',code:'materials',name:'材料＋代拼',description:'包含材料选配与制作',requires_design_confirmation:0,acceptance_minutes:120,status:'active',sort_order:20,created_at:now,updated_at:now},
      {id:'custom-bespoke',code:'bespoke',name:'定制代拼',description:'设计师确认图纸后制作',requires_design_confirmation:1,acceptance_minutes:120,status:'active',sort_order:30,created_at:now,updated_at:now},
      {id:'custom-rush',code:'rush',name:'加急代拼',description:'配置化交付周期与加急费',requires_design_confirmation:0,acceptance_minutes:120,status:'active',sort_order:40,created_at:now,updated_at:now},
      {id:'custom-gift',code:'gift',name:'送礼代拼',description:'可选礼盒、包装与贺卡',requires_design_confirmation:0,acceptance_minutes:120,status:'active',sort_order:50,created_at:now,updated_at:now},
    ]).onConflict((oc)=>oc.column('id').doUpdateSet((eb)=>({name:eb.ref('excluded.name'),description:eb.ref('excluded.description'),requires_design_confirmation:eb.ref('excluded.requires_design_confirmation'),acceptance_minutes:eb.ref('excluded.acceptance_minutes'),status:eb.ref('excluded.status'),sort_order:eb.ref('excluded.sort_order'),updated_at:now}))).execute();
    await trx.insertInto('custom_pricing_rules').values([
      {id:'price-size-small',service_type_id:null,component:'base_size',option_code:'small',label:'小尺寸基础费',amount_minor:6000,status:'active',effective_from:now,effective_to:null,created_at:now,updated_at:now},
      {id:'price-size-medium',service_type_id:null,component:'base_size',option_code:'medium',label:'中尺寸基础费',amount_minor:10000,status:'active',effective_from:now,effective_to:null,created_at:now,updated_at:now},
      {id:'price-difficulty-standard',service_type_id:null,component:'difficulty',option_code:'standard',label:'标准难度',amount_minor:0,status:'active',effective_from:now,effective_to:null,created_at:now,updated_at:now},
      {id:'price-difficulty-complex',service_type_id:null,component:'difficulty',option_code:'complex',label:'复杂图案费',amount_minor:3000,status:'active',effective_from:now,effective_to:null,created_at:now,updated_at:now},
      {id:'price-rush-normal',service_type_id:null,component:'rush',option_code:'normal',label:'标准周期',amount_minor:0,status:'active',effective_from:now,effective_to:null,created_at:now,updated_at:now},
      {id:'price-rush-48h',service_type_id:null,component:'rush',option_code:'48h',label:'48 小时加急',amount_minor:2500,status:'active',effective_from:now,effective_to:null,created_at:now,updated_at:now},
      {id:'price-packaging-basic',service_type_id:null,component:'packaging',option_code:'basic',label:'基础包装',amount_minor:0,status:'active',effective_from:now,effective_to:null,created_at:now,updated_at:now},
      {id:'price-packaging-gift',service_type_id:null,component:'packaging',option_code:'gift',label:'礼盒包装',amount_minor:1800,status:'active',effective_from:now,effective_to:null,created_at:now,updated_at:now},
      {id:'price-design-none',service_type_id:null,component:'design',option_code:'none',label:'按图制作',amount_minor:0,status:'active',effective_from:now,effective_to:null,created_at:now,updated_at:now},
      {id:'price-design-custom',service_type_id:null,component:'design',option_code:'custom',label:'定制设计费',amount_minor:2200,status:'active',effective_from:now,effective_to:null,created_at:now,updated_at:now},
      {id:'price-shipping-pickup',service_type_id:null,component:'shipping',option_code:'pickup',label:'门店自取',amount_minor:0,status:'active',effective_from:now,effective_to:null,created_at:now,updated_at:now},
      {id:'price-shipping-sf',service_type_id:null,component:'shipping',option_code:'sf',label:'顺丰邮寄',amount_minor:1200,status:'active',effective_from:now,effective_to:null,created_at:now,updated_at:now},
    ]).onConflict((oc)=>oc.column('id').doUpdateSet((eb)=>({label:eb.ref('excluded.label'),amount_minor:eb.ref('excluded.amount_minor'),status:eb.ref('excluded.status'),updated_at:now}))).execute();
  });
}
