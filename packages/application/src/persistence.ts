export type Id = string;

export type OrderStatus = 'pending_payment' | 'paid' | 'fulfilling' | 'ready' | 'completed' | 'cancelled' | 'refunded';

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
  description: string;
  status: 'draft' | 'published' | 'archived';
}

export interface ProductVariantRecord {
  id: Id;
  productId: Id;
  sku: string;
  name: string;
  priceMinor: number;
  compareAtMinor: number | null;
  available: number;
}

export interface ProductDetailRecord extends ProductRecord {
  variants: readonly ProductVariantRecord[];
}

export interface CartItemRecord {
  id: Id;
  variantId: Id;
  sku: string;
  productName: string;
  variantName: string;
  unitPriceMinor: number;
  quantity: number;
  lineTotalMinor: number;
  available: number;
}

export interface CartRecord {
  id: Id;
  memberId: Id;
  currency: string;
  items: readonly CartItemRecord[];
  subtotalMinor: number;
}

export interface AddressSnapshot {
  recipient: string;
  phone: string;
  line1: string;
  city: string;
  postalCode?: string;
}

export interface OrderItemRecord {
  id: Id;
  variantId: Id | null;
  skuSnapshot: string;
  nameSnapshot: string;
  unitPriceMinor: number;
  quantity: number;
  lineTotalMinor: number;
  metadata: Readonly<Record<string, unknown>>;
}

export interface OrderRecord {
  id: Id;
  orderNumber: string;
  memberId: Id;
  storeId: Id;
  status: OrderStatus;
  currency: string;
  subtotalMinor: number;
  discountMinor: number;
  totalMinor: number;
  shippingAddress: AddressSnapshot | null;
  expiresAt: string | null;
  createdAt: string;
  items: readonly OrderItemRecord[];
  paymentStatus: 'pending' | 'succeeded' | 'failed' | 'cancelled' | 'refunded' | null;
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
  listProductDetails(storeId: Id): Promise<readonly ProductDetailRecord[]>;
  findProductDetail(id: Id, storeId: Id): Promise<ProductDetailRecord | undefined>;
}

export interface CartRepository {
  getOrCreateActive(memberId: Id): Promise<CartRecord>;
  addItem(memberId: Id, variantId: Id, quantity: number): Promise<CartRecord>;
  updateItem(memberId: Id, itemId: Id, quantity: number): Promise<CartRecord>;
  removeItem(memberId: Id, itemId: Id): Promise<CartRecord>;
  markConverted(cartId: Id): Promise<void>;
}

export interface CreateOrderInput {
  id: Id;
  orderNumber: string;
  memberId: Id;
  storeId: Id;
  cartId: Id;
  currency: string;
  subtotalMinor: number;
  totalMinor: number;
  shippingAddress: AddressSnapshot;
  idempotencyKey: string;
  expiresAt: string;
  items: readonly CartItemRecord[];
  paymentId: Id;
}

export interface OrderRepository {
  findById(id: Id): Promise<OrderRecord | undefined>;
  findByIdempotencyKey(key: string): Promise<OrderRecord | undefined>;
  listByMember(memberId: Id): Promise<readonly OrderRecord[]>;
  listExpiredPending(now: string): Promise<readonly OrderRecord[]>;
  create(input: CreateOrderInput): Promise<OrderRecord>;
  transition(input: { orderId: Id; from: OrderStatus; to: OrderStatus; reason: string; actorType: 'member' | 'system' | 'payment'; idempotencyKey: string }): Promise<OrderRecord>;
  markPaymentSucceeded(input: { orderId: Id; providerPaymentId: string; paidAt: string; idempotencyKey: string }): Promise<void>;
  markPaymentCancelled(orderId: Id): Promise<void>;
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
  carts: CartRepository;
  orders: OrderRepository;
}

export interface UnitOfWork {
  withTransaction<T>(work: (repositories: RepositoryContext) => Promise<T>): Promise<T>;
}

export interface PaymentGateway {
  confirmSuccess(input: { orderId: Id; orderNumber: string; amountMinor: number; currency: string; idempotencyKey: string }): Promise<{ providerPaymentId: string }>;
}
