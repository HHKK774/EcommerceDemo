import type { CatalogRepository, InventoryRecord, InventoryRepository, MemberRepository, RepositoryContext, UnitOfWork } from '@ecommerce/application';
import type { Kysely, Transaction } from 'kysely';
import type { Database } from './schema.js';

type Executor = Kysely<Database> | Transaction<Database>;

class SqliteMemberRepository implements MemberRepository {
  constructor(private readonly db: Executor) {}
  async findById(id: string) { return this.find('id', id); }
  async findByMemberNumber(memberNumber: string) { return this.find('member_number', memberNumber); }
  private async find(column: 'id' | 'member_number', value: string) {
    const row = await this.db.selectFrom('members').select(['id','member_number','nickname','level_id','status']).where(column, '=', value).executeTakeFirst();
    if (!row) return undefined;
    return { id: row.id, memberNumber: row.member_number, nickname: row.nickname, levelId: row.level_id, status: row.status as 'active' | 'locked' | 'anonymized' };
  }
}

class SqliteCatalogRepository implements CatalogRepository {
  constructor(private readonly db: Executor) {}
  async findProductById(id: string) {
    const row = await this.db.selectFrom('products').select(['id','slug','name','status']).where('id', '=', id).executeTakeFirst();
    return row ? { ...row, status: row.status as 'draft' | 'published' | 'archived' } : undefined;
  }
  async listPublishedProducts() {
    const rows = await this.db.selectFrom('products').select(['id','slug','name','status']).where('status', '=', 'published').orderBy('name').execute();
    return rows.map((row) => ({ ...row, status: row.status as 'published' }));
  }
}

class SqliteInventoryRepository implements InventoryRepository {
  constructor(private readonly db: Executor) {}
  async find(storeId: string, variantId: string): Promise<InventoryRecord | undefined> {
    const row = await this.db.selectFrom('inventories').select(['store_id','variant_id','on_hand','reserved','version']).where('store_id', '=', storeId).where('variant_id', '=', variantId).executeTakeFirst();
    return row && { storeId: row.store_id, variantId: row.variant_id, onHand: row.on_hand, reserved: row.reserved, version: row.version };
  }
  async adjust(input: { storeId: string; variantId: string; onHandDelta: number; reservedDelta: number; reason: string; businessKey: string }): Promise<InventoryRecord> {
    const existing = await this.db.selectFrom('inventory_movements').select('id').where('business_key', '=', input.businessKey).executeTakeFirst();
    if (existing) {
      const current = await this.find(input.storeId, input.variantId);
      if (!current) throw new Error('Inventory movement exists without inventory');
      return current;
    }
    const updated = await this.db.updateTable('inventories').set((eb) => ({
      on_hand: eb('on_hand', '+', input.onHandDelta),
      reserved: eb('reserved', '+', input.reservedDelta),
      version: eb('version', '+', 1),
      updated_at: new Date().toISOString(),
    })).where('store_id', '=', input.storeId).where('variant_id', '=', input.variantId).returning(['store_id','variant_id','on_hand','reserved','version']).executeTakeFirstOrThrow();
    await this.db.insertInto('inventory_movements').values({
      id: crypto.randomUUID(), store_id: input.storeId, variant_id: input.variantId,
      on_hand_delta: input.onHandDelta, reserved_delta: input.reservedDelta,
      reason: input.reason, business_key: input.businessKey,
    }).execute();
    return { storeId: updated.store_id, variantId: updated.variant_id, onHand: updated.on_hand, reserved: updated.reserved, version: updated.version };
  }
}

export function createRepositoryContext(db: Executor): RepositoryContext {
  return { members: new SqliteMemberRepository(db), catalog: new SqliteCatalogRepository(db), inventory: new SqliteInventoryRepository(db) };
}

export class SqliteUnitOfWork implements UnitOfWork {
  constructor(private readonly db: Kysely<Database>) {}
  async withTransaction<T>(work: (repositories: RepositoryContext) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => work(createRepositoryContext(trx)));
  }
}
