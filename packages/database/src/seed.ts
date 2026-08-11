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
  });
}
