// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Weave Relays end to end: a hub, a bridge elsewhere in the game, and two players whose direct link
 * can never open. Real WebRTC (node-datachannel) between the players and the bridge.
 */
import { describe, expect, it } from 'vitest';
import { generateKeyPair } from '@mesh2play/trust';
import { HubClient, createHub } from '@mesh2play/hub';
import { HubSignaler, PeerLinks, Weave, WeaveBridge, WeaveNetwork, type WeaveRoute } from '@mesh2play/mesh';

const { RTCPeerConnection } = await import('node-datachannel/polyfill');
const rtc = { RTCPeerConnectionImpl: RTCPeerConnection as unknown as typeof globalThis.RTCPeerConnection };
/** A direct link that never opens: the two players' networks do not let them meet. */
const dead = () => ({ kind: 'memory' as const, status: 'connecting' as const, send() {}, onMessage: () => () => {}, onStatus: () => () => {}, close() {} });

const until = async (ok: () => boolean, ms = 30_000) => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 100));
  }
};

describe('Weave Relays through a bridge elsewhere in the game', () => {
  it('two players who cannot connect play through a bridge the hub introduced, and it heals when the bridge goes', async () => {
    const hub = createHub({ secret: 's'.repeat(40), bcryptCost: 4, ratePerMinute: 100_000 });
    const player = async (name: string) => {
      const c = new HubClient({ url: 'http://hub', fetch: (i, init) => hub.fetch(new Request(i, init)) });
      await c.register(`${name}@x.dev`, 'a-good-password');
      const k = generateKeyPair();
      await c.registerKey(k.secretKey, k.publicKey);
      return { c, me: k.publicKey };
    };
    const [a, b, r1, r2] = [await player('a'), await player('b'), await player('r1'), await player('r2')];
    const bridges = [new WeaveBridge({ hub: r1.c, me: r1.me, rtc }), new WeaveBridge({ hub: r2.c, me: r2.me, rtc })];
    for (const br of bridges) await br.start();

    const join = async (p: { c: HubClient; me: string }) => {
      const signaler = new HubSignaler({ hub: p.c, room: 'race-1', peer: p.me, fastPoll: 100, greeter: true, greeterPoll: 300 });
      const links = new PeerLinks({ signaler, me: p.me, create: dead });
      const weave = new Weave({ links, signaler, me: p.me, networkAfterMs: 500, network: new WeaveNetwork({ hub: p.c, me: p.me, rtc }) });
      const got: unknown[] = [];
      const routes: WeaveRoute[] = [];
      weave.onMessage((_from, m) => got.push(m));
      weave.onRoute((_p, r) => routes.push(r));
      weave.connectAll(await signaler.start());
      return { weave, signaler, got, routes };
    };
    const A = await join(a);
    const B = await join(b);
    A.weave.connectAll(await A.signaler.start()); // a learns that b arrived

    await until(() => A.weave.route(b.me) === 'network' && B.weave.route(a.me) === 'network');
    A.weave.send(b.me, { hello: 'from a' });
    B.weave.send(a.me, { tick: 1 }, { reliable: false });
    await until(() => B.got.length > 0 && A.got.length > 0);
    expect(B.got[0]).toEqual({ hello: 'from a' });
    expect(A.got[0]).toEqual({ tick: 1 });
    expect(bridges.reduce((n, br) => n + br.stats.bytes, 0)).toBeGreaterThan(0);

    // The bridge carrying them goes: the standby takes over, with no new handshake through the hub.
    const carrying = bridges.find((br) => br.pairs > 0)!;
    carrying.stop();
    await until(() => A.weave.route(b.me) === 'network' && bridges.some((br) => br !== carrying && br.pairs > 0), 20_000);
    const before = B.got.length;
    A.weave.send(b.me, { still: 'here' });
    await until(() => B.got.length > before);
    expect(B.got.at(-1)).toEqual({ still: 'here' });

    A.weave.close();
    B.weave.close();
    A.signaler.stop();
    B.signaler.stop();
    for (const br of bridges) br.stop();
  }, 60_000);
});
