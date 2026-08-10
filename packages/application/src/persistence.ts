export type Id = string;

export interface MemberRecord {
  id: Id;
  memberNumber: string;
  nickname: string;
  levelId: Id;
  status: 'active' | 'locked' | 'anonymized';
}

export interface ProductRecord {
  id: Id;
  slug: string;
  name: string;
  status: 'draft' | 'published' | 'archived';
}

export interface InventoryRecord {
  storeId: Id;
  variantId: Id;
  onHand: number;
  reserved: number;
  version: number;
}

export interface MemberRepository {
  findById(id: Id): Promise<MemberRecord | undefined>;
  findByMemberNumber(memberNumber: string): Promise<MemberRecord | undefined>;
}

export interface CatalogRepository {
  findProductById(id: Id): Promise<ProductRecord | undefined>;
  listPublishedProducts(): Promise<readonly ProductRecord[]>;
}

export interface InventoryRepository {
  find(storeId: Id, variantId: Id): Promise<InventoryRecord | undefined>;
  adjust(input: {
    storeId: Id;
    variantId: Id;
    onHandDelta: number;
    reservedDelta: number;
    reason: string;
    businessKey: string;
  }): Promise<InventoryRecord>;
}

export interface RepositoryContext {
  members: MemberRepository;
  catalog: CatalogRepository;
  inventory: InventoryRepository;
}

export interface UnitOfWork {
  withTransaction<T>(work: (repositories: RepositoryContext) => Promise<T>): Promise<T>;
}
