// Mesh2Play — developed by Serot.Dev — MIT License
/** Real-money store: checkout, webhooks, and in-app purchases. */
import { sha256 } from '@mesh2play/proof';
import { z } from 'zod';
import { fail, Fail } from '../errors';
import { GooglePlay, type VerifiedPurchase, verifyAppleTransaction, verifyAppleJws } from '../iap';
import { MAX_BODY } from '../node-handler';
import { stripeCheckout, verifyStripeSignature, safeEqual, hmacHex } from '../payments';
import { enc } from '../text';
import type { Hub } from './hub';
import type { Account } from './state';

export function storeRoutes({ o, route, economy, authed, member, body, now, flag }: Hub): void {
  const products = new Map((o.store?.products ?? []).map((p) => [p.id, p]));
  route('GET', '/store', async () => ({ products: [...products.values()], providers: [...(o.store?.stripe ? ['stripe'] : []), ...(o.store?.webhookSecret ? ['custom'] : []), ...(o.store?.iap?.apple ? ['apple'] : []), ...(o.store?.iap?.google ? ['google'] : [])] }));
  route('GET', '/store/orders', async (req) => ({ orders: economy.myOrders((await authed(req)).id) }));
  route('POST', '/store/checkout', async (req) => {
    const a = await member(req);
    const { product: pid, provider } = await body(req, z.object({ product: z.string().max(64), provider: z.enum(['stripe', 'custom']) }));
    const product = products.get(pid) ?? fail(404, 'not_found');
    if ((provider === 'stripe' && !o.store?.stripe) || (provider === 'custom' && !o.store?.webhookSecret)) fail(400, 'provider_unavailable');
    const order = economy.createOrder(a.id, product, provider);
    if (provider === 'custom') return { order, url: null };
    try {
      return { order, url: (await stripeCheckout(o.store!.stripe!, o.store!, order, product)).url };
    } catch {
      economy.refund(order.id); // never leave a payable order without a session
      return fail(400, 'provider_unavailable');
    }
  });
  /** Raw body of a signed webhook, at most 512 KiB (as in the PHP hub). */
  const rawBody = async (req: Request) => {
    const raw = await req.text();
    return enc.encode(raw).length > MAX_BODY ? fail(413, 'too_large') : raw;
  };
  route('POST', '/store/webhook/stripe', async (req) => {
    const raw = await rawBody(req);
    if (!o.store?.stripe || !(await verifyStripeSignature(req.headers.get('stripe-signature'), raw, o.store.stripe.webhookSecret, Math.floor(now() / 1000)))) fail(401, 'unauthorized');
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return fail(400, 'bad_request');
    }
    const ev = (parsed ?? {}) as { type?: string; data?: { object?: { client_reference_id?: string; payment_status?: string; amount_total?: number; currency?: string; metadata?: { order?: string } } } };
    const obj = ev.data?.object ?? {};
    const orderId = obj.client_reference_id ?? obj.metadata?.order;
    if (orderId && (ev.type === 'checkout.session.async_payment_succeeded' || (ev.type === 'checkout.session.completed' && obj.payment_status === 'paid'))) {
      const order = economy.order(orderId);
      // Defence in depth: the paid amount must be the order's amount.
      if (order && obj.amount_total !== undefined && (obj.amount_total !== order.amount || (obj.currency ?? order.currency).toLowerCase() !== order.currency)) {
        flag({ account: order.account, kind: 'order_amount_mismatch', detail: orderId, at: now() });
      } else economy.fulfil(orderId, order && products.get(order.product));
    }
    if (orderId && ev.type === 'charge.refunded') {
      // Stripe sends charge.refunded for partial refunds too: only a full one refunds the order.
      if ((obj as { refunded?: boolean }).refunded ?? true) economy.refund(orderId);
      else {
        const order = economy.order(orderId);
        if (order) flag({ account: order.account, kind: 'order_partial_refund', detail: orderId, at: now() });
      }
    }
    return { received: true };
  });
  const iapOrderId = (provider: string, tx: string) => `iap-${sha256(`${provider}|${tx}`).slice(0, 32)}`;
  let googlePlay: GooglePlay | null = null;
  /** Redeems a purchase verified by its store, exactly once, for the account it was made for. */
  function redeem(a: Account, p: VerifiedPurchase) {
    const product = [...products.values()].find((x) => (p.provider === 'apple' ? x.apple : x.google) === p.storeProductId) ?? fail(404, 'not_found');
    // The purchase must name this account, or one player could redeem another's receipt.
    if ((o.store?.iap?.requireAccountLink ?? true) && p.account !== a.id.toLowerCase()) fail(403, 'forbidden');
    const id = iapOrderId(p.provider, p.transactionId);
    const existing = economy.order(id);
    if (existing && existing.account !== a.id) fail(403, 'forbidden');
    if (p.revoked) {
      if (existing) economy.refund(id);
      return fail(409, 'invalid_purchase');
    }
    const order = existing ?? economy.createOrder(a.id, product!, p.provider, id);
    if (order.status === 'pending') economy.fulfil(id, product);
    return economy.order(id)!;
  }
  route('POST', '/store/iap', async (req) => {
    const a = await member(req);
    const b = await body(req, z.discriminatedUnion('provider', [
      z.object({ provider: z.literal('apple'), transaction: z.string().max(64_000) }),
      z.object({ provider: z.literal('google'), product: z.string().max(150), token: z.string().max(2048) }),
    ]), 80 * 1024);
    const iap = o.store?.iap;
    let p: VerifiedPurchase;
    try {
      if (b.provider === 'apple') {
        if (!iap?.apple) return fail(400, 'provider_unavailable');
        p = await verifyAppleTransaction(b.transaction, iap.apple, now());
      } else {
        if (!iap?.google) return fail(400, 'provider_unavailable');
        const product = [...products.values()].find((x) => x.google === b.product) ?? fail(404, 'not_found');
        googlePlay ??= new GooglePlay(iap.google);
        p = await googlePlay.verify(b.product, b.token, product!.googleType ?? 'product', now());
      }
    } catch (e) {
      if (e instanceof Fail) throw e;
      flag({ account: a.id, kind: 'iap_invalid', detail: String((e as Error).message).slice(0, 200), at: now() });
      return fail(400, 'invalid_purchase');
    }
    return redeem(a, p);
  });
  /** App Store Server Notifications V2: refunds and revocations arrive here (signed by Apple). */
  route('POST', '/store/webhook/apple', async (req) => {
    const iap = o.store?.iap;
    if (!iap?.apple) fail(404, 'not_found');
    const { signedPayload } = await body(req, z.object({ signedPayload: z.string().max(64_000) }), 80 * 1024);
    let type: unknown, tx: VerifiedPurchase;
    try {
      const n = await verifyAppleJws(signedPayload, iap!.apple!, now());
      type = n.notificationType;
      const data = n.data as { bundleId?: string; signedTransactionInfo?: string } | undefined;
      if (data?.bundleId !== iap!.apple!.bundleId || typeof data.signedTransactionInfo !== 'string') return { received: true };
      tx = await verifyAppleTransaction(data.signedTransactionInfo, { ...iap!.apple!, environment: 'any' }, now());
    } catch {
      return fail(401, 'unauthorized');
    }
    if (type === 'REFUND' || type === 'REVOKE') {
      const id = iapOrderId('apple', tx.transactionId);
      if (economy.order(id)) economy.refund(id);
    }
    return { received: true };
  });
  route('POST', '/store/webhook/custom', async (req) => {
    const raw = await rawBody(req);
    const sig = req.headers.get('x-mesh2play-signature') ?? '';
    if (!o.store?.webhookSecret || !safeEqual(sig, await hmacHex(o.store.webhookSecret, raw))) fail(401, 'unauthorized');
    let msg: { order?: unknown; status?: unknown };
    try {
      msg = JSON.parse(raw);
    } catch {
      return fail(400, 'bad_request');
    }
    if (typeof msg.order !== 'string' || (msg.status !== 'paid' && msg.status !== 'refunded')) fail(400, 'bad_request');
    const order = economy.order(msg.order as string) ?? fail(404, 'not_found');
    if (msg.status === 'paid') economy.fulfil(order.id, products.get(order.product));
    else economy.refund(order.id);
    return economy.order(order.id);
  });
}
