import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

type Variant = { id: string; name: string; sku: string; priceMinor: number; compareAtMinor: number | null; available: number };
type Product = { id: string; name: string; description: string; variants: Variant[] };
type Cart = { items: Array<{ id: string; variantId: string; productName: string; variantName: string; quantity: number; lineTotalMinor: number; available: number }>; subtotalMinor: number };
type Order = { id: string; orderNumber: string; status: string; totalMinor: number; expiresAt: string | null; shippingAddress: { recipient: string; city: string; line1: string } | null; items: Array<{ id: string; nameSnapshot: string; quantity: number; lineTotalMinor: number }> };
type Page = 'catalog' | 'cart' | 'orders';

const money = (minor: number) => new Intl.NumberFormat('zh-CN',{ style:'currency',currency:'CNY' }).format(minor / 100);
const statusName: Record<string,string> = { pending_payment:'待支付', paid:'已支付', cancelled:'已取消' };

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { ...init, headers: { 'content-type':'application/json', ...init?.headers } });
  const body = await response.json() as T & { message?: string };
  if (!response.ok) throw new Error(body.message ?? '操作失败，请稍后重试');
  return body;
}

function App() {
  const [page,setPage] = useState<Page>('catalog');
  const [products,setProducts] = useState<Product[]>([]);
  const [cart,setCart] = useState<Cart>({ items:[],subtotalMinor:0 });
  const [orders,setOrders] = useState<Order[]>([]);
  const [detail,setDetail] = useState<Product | null>(null);
  const [orderDetail,setOrderDetail] = useState<Order | null>(null);
  const [notice,setNotice] = useState('');
  const [busy,setBusy] = useState(false);

  const load = useCallback(async () => {
    const [nextProducts,nextCart,nextOrders] = await Promise.all([api<Product[]>('/api/products'),api<Cart>('/api/cart'),api<Order[]>('/api/orders')]);
    setProducts(nextProducts); setCart(nextCart); setOrders(nextOrders);
  },[]);
  useEffect(() => { void load().catch((error: Error) => setNotice(error.message)); },[load]);
  const act = async (work: () => Promise<unknown>, message: string) => {
    setBusy(true);
    try { await work(); await load(); setNotice(message); setTimeout(() => setNotice(''),2500); }
    catch (error) { setNotice(error instanceof Error ? error.message : '操作失败'); }
    finally { setBusy(false); }
  };
  const add = (variantId: string) => act(() => api('/api/cart/items',{ method:'POST',body:JSON.stringify({ variantId,quantity:1 }) }),'已加入购物车');
  const checkout = () => act(async () => {
    const order = await api<Order>('/api/checkout',{ method:'POST',body:JSON.stringify({ idempotencyKey:crypto.randomUUID(),address:{ recipient:'演示用户',phone:'13800000000',line1:'演示路 1 号',city:'上海' } }) });
    setOrderDetail(order); setPage('orders');
  },'订单已创建，库存已为你保留 15 分钟');
  const orderAction = (order: Order, action: 'pay'|'cancel') => act(async () => {
    const next = await api<Order>(`/api/orders/${order.id}/${action}`,{ method:'POST',body:JSON.stringify({ idempotencyKey:crypto.randomUUID() }) }); setOrderDetail(next);
  },action === 'pay' ? '模拟支付成功' : '订单已取消，库存已释放');

  return <div className="app">
    <header><div><p className="eyebrow">BEAD & BLOOM</p><h1>豆光商店</h1></div><span className="member">演示会员</span></header>
    {notice && <div className="toast" role="status">{notice}</div>}
    <main>
      {page === 'catalog' && !detail && <>
        <section className="hero"><p>把灵感拼成礼物</p><h2>今天，从一颗颜色开始。</h2><span>本地演示商店 · 实时库存</span></section>
        <div className="section-title"><h2>精选材料</h2><span>{products.length} 件商品</span></div>
        <div className="grid">{products.map((product,index) => <article className="product" key={product.id}>
          <button className={`art art-${index % 3}`} onClick={() => setDetail(product)} aria-label={`查看${product.name}`}><span>✦</span></button>
          <div className="product-copy"><small>入门精选</small><h3>{product.name}</h3><p>{product.description}</p><div><strong>{money(product.variants[0]?.priceMinor ?? 0)} 起</strong><button className="link" onClick={() => setDetail(product)}>查看详情 →</button></div></div>
        </article>)}</div>
      </>}
      {page === 'catalog' && detail && <section className="detail">
        <button className="back" onClick={() => setDetail(null)}>← 返回商品</button><div className="detail-art"><span>✦</span><i>BEAD KIT</i></div>
        <p className="eyebrow">STARTER COLLECTION</p><h2>{detail.name}</h2><p>{detail.description}</p>
        <div className="variants">{detail.variants.map((variant) => <div key={variant.id}><div><b>{variant.name}</b><small>{variant.sku} · {variant.available > 5 ? `库存 ${variant.available}` : variant.available > 0 ? `仅余 ${variant.available}` : '已售罄'}</small></div><strong>{money(variant.priceMinor)}</strong><button disabled={busy || variant.available === 0} onClick={() => void add(variant.id)}>加入购物车</button></div>)}</div>
      </section>}
      {page === 'cart' && <section><div className="section-title"><h2>购物车</h2><span>{cart.items.length} 种商品</span></div>
        {cart.items.length === 0 ? <Empty text="购物车还是空的" action={() => setPage('catalog')}/> : <><div className="list">{cart.items.map((item) => <article className="line" key={item.id}><div className="thumb">✦</div><div><h3>{item.productName}</h3><p>{item.variantName} · 可售 {item.available}</p><strong>{money(item.lineTotalMinor)}</strong></div><div className="quantity"><button disabled={busy || item.quantity === 1} onClick={() => void act(() => api(`/api/cart/items/${item.id}`,{method:'PATCH',body:JSON.stringify({quantity:item.quantity-1})}),'数量已更新')}>−</button><span>{item.quantity}</span><button disabled={busy || item.quantity >= item.available} onClick={() => void act(() => api(`/api/cart/items/${item.id}`,{method:'PATCH',body:JSON.stringify({quantity:item.quantity+1})}),'数量已更新')}>+</button><button className="remove" onClick={() => void act(() => api(`/api/cart/items/${item.id}`,{method:'DELETE'}),'已移除')}>移除</button></div></article>)}</div>
        <aside className="summary"><span>商品合计</span><strong>{money(cart.subtotalMinor)}</strong><p>演示地址：上海市演示路 1 号</p><button disabled={busy} onClick={() => void checkout()}>提交订单</button></aside></>}
      </section>}
      {page === 'orders' && !orderDetail && <section><div className="section-title"><h2>我的订单</h2><span>{orders.length} 笔</span></div>{orders.length === 0 ? <Empty text="还没有订单" action={() => setPage('catalog')}/> : <div className="list">{orders.map((order) => <button className="order-card" key={order.id} onClick={() => setOrderDetail(order)}><span>{statusName[order.status] ?? order.status}</span><b>{order.orderNumber}</b><small>{order.items.map((item) => item.nameSnapshot).join('、')}</small><strong>{money(order.totalMinor)} →</strong></button>)}</div>}</section>}
      {page === 'orders' && orderDetail && <section className="order-detail"><button className="back" onClick={() => setOrderDetail(null)}>← 返回订单</button><p className="eyebrow">ORDER DETAIL</p><h2>{statusName[orderDetail.status] ?? orderDetail.status}</h2><p className="order-no">{orderDetail.orderNumber}</p>{orderDetail.expiresAt && orderDetail.status === 'pending_payment' && <div className="deadline">请在 {new Date(orderDetail.expiresAt).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})} 前完成支付</div>}<div className="list">{orderDetail.items.map((item) => <div className="order-line" key={item.id}><span>{item.nameSnapshot} × {item.quantity}</span><b>{money(item.lineTotalMinor)}</b></div>)}</div><div className="address"><small>配送快照</small><b>{orderDetail.shippingAddress?.recipient}</b><span>{orderDetail.shippingAddress?.city}{orderDetail.shippingAddress?.line1}</span></div><div className="total"><span>实付金额</span><strong>{money(orderDetail.totalMinor)}</strong></div>{orderDetail.status === 'pending_payment' && <div className="actions"><button className="secondary" disabled={busy} onClick={() => void orderAction(orderDetail,'cancel')}>取消订单</button><button disabled={busy} onClick={() => void orderAction(orderDetail,'pay')}>模拟支付</button></div>}</section>}
    </main>
    <nav>{([['catalog','商店'],['cart',`购物车${cart.items.length ? ` ${cart.items.length}`:''}`],['orders','订单']] as const).map(([id,label]) => <button className={page === id ? 'active':''} key={id} onClick={() => {setPage(id);setDetail(null);setOrderDetail(null)}}>{label}</button>)}</nav>
  </div>;
}

function Empty({text,action}:{text:string;action:()=>void}) { return <div className="empty"><span>✦</span><h3>{text}</h3><button onClick={action}>去逛逛</button></div> }
createRoot(document.getElementById('root')!).render(<StrictMode><App/></StrictMode>);
