// Mesh2Play — developed by Serot.Dev — MIT License
/** The real-money store and in-app purchases. */
import { hmacHex } from '../payments';
import { assert, expectError, type Kit } from './kit';

export async function storeChecks({ o, check, uniq, user, codeOf }: Kit): Promise<void> {
  if (o.iap?.apple) await check('in-app purchases: App Store, once, only for its buyer', async () => {
    const a = await user(), b = await user();
    const gems = async (u: typeof a) => (await u.c.assets()).balances.gems ?? 0;
    const tx = `t${uniq()}`;
    const jws = o.iap!.apple!(a.id, tx);
    const first = await a.c.redeemPurchase({ provider: 'apple', transaction: jws });
    assert(first.status === 'fulfilled' && (await gems(a)) === 100, 'redeemed');
    const again = await a.c.redeemPurchase({ provider: 'apple', transaction: jws });
    assert(again.id === first.id && (await gems(a)) === 100, 'replay credits nothing');
    await expectError(b.c.redeemPurchase({ provider: 'apple', transaction: jws }), 'forbidden'); // someone else's purchase
    await expectError(b.c.redeemPurchase({ provider: 'apple', transaction: o.iap!.apple!(b.id, `t${uniq()}`, { bundleId: 'com.other.app' }) }), 'invalid_purchase');
    const forged = jws.split('.');
    const body = JSON.parse(atob(forged[1]!.replace(/-/g, '+').replace(/_/g, '/')));
    forged[1] = btoa(JSON.stringify({ ...body, transactionId: `t${uniq()}` })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    await expectError(a.c.redeemPurchase({ provider: 'apple', transaction: forged.join('.') }), 'invalid_purchase');
    await expectError(a.c.redeemPurchase({ provider: 'apple', transaction: o.iap!.apple!(a.id, `t${uniq()}`, { revocationDate: Date.now() }) }), 'invalid_purchase');
    assert((await gems(a)) === 100 && (await gems(b)) === 0, 'balances');
  });

  if (o.iap?.google) await check('in-app purchases: Google Play, once, only for its buyer', async () => {
    const a = await user(), b = await user();
    const n = crypto.getRandomValues(new Uint32Array(1))[0]!;
    const token = o.iap!.google!(a.id, n);
    const first = await a.c.redeemPurchase({ provider: 'google', product: 'gems_test', token });
    assert(first.status === 'fulfilled' && (await a.c.assets()).balances.gems === 100, 'redeemed');
    assert((await a.c.redeemPurchase({ provider: 'google', product: 'gems_test', token })).id === first.id && (await a.c.assets()).balances.gems === 100, 'replay credits nothing');
    await expectError(b.c.redeemPurchase({ provider: 'google', product: 'gems_test', token }), 'forbidden');
    await expectError(a.c.redeemPurchase({ provider: 'google', product: 'gems_test', token: o.iap!.google!(a.id, n + 1, true) }), 'invalid_purchase');
  });

  if (o.store) {
    const st = o.store;
    await check('store: real-money checkout and signed fulfilment', async () => {
      const { products, providers } = await o.client().store();
      const p = products.find((x) => x.id === st.product);
      assert(p && providers.includes('custom'), `store lists ${st.product} and the custom provider`);
      const a = await user();
      const { order, url } = await a.c.checkout(st.product, 'custom');
      assert(order.status === 'pending' && url === null && order.amount === p!.price.amount, 'pending order');
      const raw = (b: unknown) => JSON.stringify(b);
      const send = async (body: string, sig: string) => {
        const c = o.client();
        return c.call<{ status: string }>('POST', '/store/webhook/custom', JSON.parse(body), { 'x-mesh2play-signature': sig });
      };
      const body = raw({ order: order.id, status: 'paid' });
      assert((await codeOf(send(body, '00'.repeat(32)))) === 'unauthorized', 'forged confirmation rejected');
      const sig = await hmacHex(st.webhookSecret, body);
      assert((await send(body, sig)).status === 'fulfilled', 'fulfilled');
      await send(body, sig); // replayed webhook: no double grant
      const v = await a.c.assets();
      for (const [c, n] of Object.entries(p!.grants.add ?? {})) assert(v.balances[c] === n, `granted ${c} once`);
      for (const ent of Object.keys(p!.grants.entitle ?? {})) assert(ent in v.entitlements, `entitlement ${ent}`);
      assert((await a.c.orders()).orders.some((x) => x.id === order.id && x.status === 'fulfilled'), 'order history');
      if (p!.limit === 1) assert((await codeOf(a.c.checkout(st.product, 'custom'))) === 'limit_reached', 'purchase limit');
      if (st.stripeWebhookSecret) {
        const b = await user();
        const co = await b.c.checkout(st.product, 'stripe');
        assert(typeof co.url === 'string' && co.url.startsWith('http'), 'stripe payment page');
        const ev = raw({ type: 'checkout.session.completed', data: { object: { client_reference_id: co.order.id, payment_status: 'paid' } } });
        const t = Math.floor(Date.now() / 1000);
        const header = `t=${t},v1=${await hmacHex(st.stripeWebhookSecret, `${t}.${ev}`)}`;
        const c = o.client();
        assert((await codeOf(c.call('POST', '/store/webhook/stripe', JSON.parse(ev), { 'stripe-signature': `t=${t},v1=bad` }))) === 'unauthorized', 'bad stripe signature');
        await c.call('POST', '/store/webhook/stripe', JSON.parse(ev), { 'stripe-signature': header });
        assert((await b.c.orders()).orders[0]!.status === 'fulfilled', 'stripe order fulfilled');
        const stripe = async (e: unknown) => {
          const body = raw(e), ts = Math.floor(Date.now() / 1000);
          await c.call('POST', '/store/webhook/stripe', JSON.parse(body), { 'stripe-signature': `t=${ts},v1=${await hmacHex(st.stripeWebhookSecret!, `${ts}.${body}`)}` });
        };
        await stripe({ type: 'charge.refunded', data: { object: { metadata: { order: co.order.id }, refunded: false, amount_refunded: 50 } } });
        assert((await b.c.orders()).orders[0]!.status === 'fulfilled', 'a partial refund does not refund the order');
        await stripe({ type: 'charge.refunded', data: { object: { metadata: { order: co.order.id }, refunded: true } } });
        assert((await b.c.orders()).orders[0]!.status === 'refunded', 'a full refund does');
      }
    });
  }

  if (o.store) {
    await check('store: a purchase limit holds across parallel checkouts', async () => {
      const a = await user();
      const [o1, o2] = [(await a.c.checkout(o.store!.product, 'custom')).order, (await a.c.checkout(o.store!.product, 'custom')).order];
      for (const ord of [o1, o2]) {
        const body = JSON.stringify({ order: ord.id, status: 'paid' });
        await o.client().call('POST', '/store/webhook/custom', JSON.parse(body), { 'x-mesh2play-signature': await hmacHex(o.store!.webhookSecret, body) });
      }
      const statuses = (await a.c.orders()).orders.map((x) => x.status).sort();
      assert(statuses.join() === 'fulfilled,over_limit', `limit enforced at fulfilment: ${statuses}`);
    });
  }
}
