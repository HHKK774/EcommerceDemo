import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api } from './api.js';
import './styles.css';

type Variant = { id: string; name: string; sku: string; priceMinor: number; compareAtMinor: number | null; available: number };
type Product = { id: string; name: string; description: string; variants: Variant[] };
type Cart = { items: Array<{ id: string; variantId: string; productName: string; variantName: string; quantity: number; lineTotalMinor: number; available: number }>; subtotalMinor: number };
type Order = { id: string; orderNumber: string; status: string; subtotalMinor: number; discountMinor: number; totalMinor: number; adjustments: Array<{type:string;amountMinor:number;label:string}>; expiresAt: string | null; shippingAddress: { recipient: string; city: string; line1: string } | null; items: Array<{ id: string; nameSnapshot: string; quantity: number; lineTotalMinor: number }> };
type MemberView = { member:{memberNumber:string;nickname:string;level:{name:string;discountBps:number;pointMultiplierBps:number};cumulativeRechargeMinor:number;cumulativeSpendMinor:number};balanceMinor:number;points:number;nextLevel:{name:string;rechargeThresholdMinor:number;spendThresholdMinor:number}|null;coupons:Array<{id:string;name:string;amountMinor:number;minimumSpendMinor:number;status:string;expiresAt:string}>;balanceLedger:Array<{amountMinor:number;type:string;createdAt:string}>;pointLedger:Array<{points:number;type:string;expiresAt:string|null;createdAt:string}> };
type Page = 'catalog' | 'cart' | 'orders' | 'member';

const money = (minor: number) => new Intl.NumberFormat('zh-CN',{ style:'currency',currency:'CNY' }).format(minor / 100);
const statusName: Record<string,string> = { pending_payment:'待支付', paid:'已支付', cancelled:'已取消' };

function App() {
  const [page,setPage] = useState<Page>('catalog');
  const [products,setProducts] = useState<Product[]>([]);
  const [cart,setCart] = useState<Cart>({ items:[],subtotalMinor:0 });
  const [orders,setOrders] = useState<Order[]>([]);
  const [member,setMember] = useState<MemberView | null>(null);
  const [couponId,setCouponId] = useState('');
  const [detail,setDetail] = useState<Product | null>(null);
  const [orderDetail,setOrderDetail] = useState<Order | null>(null);
  const [notice,setNotice] = useState('');
  const [busy,setBusy] = useState(false);

  const load = useCallback(async () => {
    const [nextProducts,nextCart,nextOrders,nextMember] = await Promise.all([api<Product[]>('/api/products'),api<Cart>('/api/cart'),api<Order[]>('/api/orders'),api<MemberView>('/api/member')]);
    setProducts(nextProducts); setCart(nextCart); setOrders(nextOrders); setMember(nextMember);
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
    const order = await api<Order>('/api/checkout',{ method:'POST',body:JSON.stringify({ idempotencyKey:crypto.randomUUID(),...(couponId?{couponId}:{}),address:{ recipient:'演示用户',phone:'13800000000',line1:'演示路 1 号',city:'上海' } }) });
    setOrderDetail(order); setPage('orders');
  },'订单已创建，库存已为你保留 15 分钟');
  const orderAction = (order: Order, action: 'pay'|'cancel', paymentMethod?:'demo'|'balance') => act(async () => {
    const next = await api<Order>(`/api/orders/${order.id}/${action}`,{ method:'POST',body:JSON.stringify({ idempotencyKey:crypto.randomUUID(),...(paymentMethod?{paymentMethod}:{}) }) }); setOrderDetail(next);
  },action === 'pay' ? (paymentMethod==='balance'?'余额支付成功':'模拟支付成功') : '订单已取消，库存已释放');

  return <div className="app">
    <header><div><p className="eyebrow">BEAD & BLOOM</p><h1>豆光商店</h1></div><button className="member" onClick={()=>setPage('member')}>{member?.member.level.name ?? '演示'}会员</button></header>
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
        {cart.items.length === 0 ? <Empty text="购物车还是空的" action={() => setPage('catalog')}/> : <><div className="list">{cart.items.map((item) => <article className="line" key={item.id}><div className="thumb">✦</div><div><h3>{item.productName}</h3><p>{item.variantName} · 可售 {item.available}</p><strong>{money(item.lineTotalMinor)}</strong></div><div className="quantity"><button disabled={busy || item.quantity === 1} onClick={() => void act(() => api(`/api/cart/items/${item.id}`,{method:'PATCH',body:JSON.stringify({quantity:item.quantity-1})}),'数量已更新')}>−</button><span>{item.quantity}</span><button disabled={busy || item.quantity >= item.available} onClick={() => void act(() => api(`/api/cart/items/${item.id}`,{method:'PATCH',body:JSON.stringify({quantity:item.quantity+1})}),'数量已更新')}>+</button><button className="remove" disabled={busy} aria-label={`移除${item.productName} ${item.variantName}`} onClick={() => void act(() => api(`/api/cart/items/${item.id}`,{method:'DELETE'}),'已移除')}>移除</button></div></article>)}</div>
        <aside className="summary"><span>商品合计</span><strong>{money(cart.subtotalMinor)}</strong><label>选择优惠券<select value={couponId} onChange={(event)=>setCouponId(event.target.value)}><option value="">暂不使用</option>{member?.coupons.filter((coupon)=>coupon.status==='available'&&cart.subtotalMinor>=coupon.minimumSpendMinor).map((coupon)=><option value={coupon.id} key={coupon.id}>{coupon.name}</option>)}</select></label><p>演示地址：上海市演示路 1 号</p><button disabled={busy} onClick={() => void checkout()}>提交订单</button></aside></>}
      </section>}
      {page === 'orders' && !orderDetail && <section><div className="section-title"><h2>我的订单</h2><span>{orders.length} 笔</span></div>{orders.length === 0 ? <Empty text="还没有订单" action={() => setPage('catalog')}/> : <div className="list">{orders.map((order) => <button className="order-card" key={order.id} onClick={() => setOrderDetail(order)}><span>{statusName[order.status] ?? order.status}</span><b>{order.orderNumber}</b><small>{order.items.map((item) => item.nameSnapshot).join('、')}</small><strong>{money(order.totalMinor)} →</strong></button>)}</div>}</section>}
      {page === 'orders' && orderDetail && <section className="order-detail"><button className="back" onClick={() => setOrderDetail(null)}>← 返回订单</button><p className="eyebrow">ORDER DETAIL</p><h2>{statusName[orderDetail.status] ?? orderDetail.status}</h2><p className="order-no">{orderDetail.orderNumber}</p>{orderDetail.expiresAt && orderDetail.status === 'pending_payment' && <div className="deadline">请在 {new Date(orderDetail.expiresAt).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})} 前完成支付</div>}<div className="list">{orderDetail.items.map((item) => <div className="order-line" key={item.id}><span>{item.nameSnapshot} × {item.quantity}</span><b>{money(item.lineTotalMinor)}</b></div>)}</div>{orderDetail.adjustments.map((item)=><div className="benefit-line" key={item.type}><span>{item.label}</span><b>−{money(item.amountMinor)}</b></div>)}<div className="address"><small>配送快照</small><b>{orderDetail.shippingAddress?.recipient}</b><span>{orderDetail.shippingAddress?.city}{orderDetail.shippingAddress?.line1}</span></div><div className="total"><span>实付金额</span><strong>{money(orderDetail.totalMinor)}</strong></div>{orderDetail.status === 'pending_payment' && <div className="actions"><button className="secondary" disabled={busy} onClick={() => void orderAction(orderDetail,'cancel')}>取消订单</button><button disabled={busy||!member||member.balanceMinor<orderDetail.totalMinor} onClick={() => void orderAction(orderDetail,'pay','balance')}>余额支付</button><button disabled={busy} onClick={() => void orderAction(orderDetail,'pay','demo')}>模拟支付</button></div>}</section>}
      {page === 'member' && member && <section className="member-page"><p className="eyebrow">MEMBER BENEFITS</p><h2>{member.member.nickname}</h2><p>{member.member.memberNumber} · {member.member.level.name}会员 · 积分倍率 {member.member.level.pointMultiplierBps/10000}×</p><div className="asset-grid"><article><small>余额</small><strong>{money(member.balanceMinor)}</strong><button disabled={busy} onClick={()=>void act(()=>api('/api/recharges',{method:'POST',body:JSON.stringify({amountMinor:5000,idempotencyKey:crypto.randomUUID()})}),'充值 50 元到账')}>模拟充值 50 元</button></article><article><small>积分</small><strong>{member.points}</strong><button disabled={busy||member.points<100} onClick={()=>void act(()=>api('/api/points/redeem',{method:'POST',body:JSON.stringify({points:100,idempotencyKey:crypto.randomUUID()})}),'100 积分已兑换为余额')}>兑换 100 积分</button></article></div><div className="identity-actions"><button disabled={busy} onClick={()=>void act(()=>api('/api/auth/phone',{method:'POST',body:JSON.stringify({phone:'13800000000',code:'123456'})}),'模拟手机号已绑定')}>绑定模拟手机号</button><button disabled={busy} onClick={()=>void act(()=>api('/api/auth/wechat',{method:'POST',body:JSON.stringify({code:'demo-member'})}),'模拟微信身份已绑定')}>绑定模拟微信</button></div><div className="section-title"><h2>我的优惠券</h2><span>{member.coupons.filter((item)=>item.status==='available').length} 张可用</span></div><div className="coupons">{member.coupons.map((coupon)=><article key={coupon.id} className={coupon.status}><b>{money(coupon.amountMinor)}</b><span>{coupon.name}</span><small>满 {money(coupon.minimumSpendMinor)} 可用 · {coupon.status}</small></article>)}</div></section>}
    </main>
    <nav>{([['catalog','商店'],['cart',`购物车${cart.items.length ? ` ${cart.items.length}`:''}`],['orders','订单'],['member','会员']] as const).map(([id,label]) => <button className={page === id ? 'active':''} key={id} onClick={() => {setPage(id);setDetail(null);setOrderDetail(null)}}>{label}</button>)}</nav>
  </div>;
}

function Empty({text,action}:{text:string;action:()=>void}) { return <div className="empty"><span>✦</span><h3>{text}</h3><button onClick={action}>去逛逛</button></div> }
createRoot(document.getElementById('root')!).render(<StrictMode><App/></StrictMode>);
