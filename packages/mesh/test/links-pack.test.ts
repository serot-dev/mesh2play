// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import type { ClientStatus, SendOptions } from '@mesh2play/net';
import { PeerLinks } from '@mesh2play/mesh';

/** Two players whose links open at once; each channel records what it was handed, and passes it on. */
function pair(o: { pack?: boolean } = {}) {
  const sent: { from: string; msg: unknown; reliable: boolean }[] = [];
  const chans = new Map<string, { msg: Set<(m: unknown) => void> }>();
  const make = (me: string) => (remote: string) => {
    const msg = new Set<(m: unknown) => void>();
    chans.set(`${me}>${remote}`, { msg });
    let status: ClientStatus = 'connecting';
    const st = new Set<(s: ClientStatus) => void>();
    queueMicrotask(() => {
      status = 'open';
      st.forEach((fn) => fn('open'));
    });
    return {
      kind: 'memory' as const,
      get status() {
        return status;
      },
      send(m: unknown, opts?: SendOptions) {
        sent.push({ from: me, msg: structuredClone(m), reliable: opts?.reliable !== false });
        const copy = structuredClone(m);
        setTimeout(() => chans.get(`${remote}>${me}`)?.msg.forEach((fn) => fn(copy)));
      },
      onMessage: (fn: (m: unknown) => void) => (msg.add(fn), () => msg.delete(fn)),
      onStatus: (fn: (s: ClientStatus) => void) => (st.add(fn), () => st.delete(fn)),
      close: () => void (status = 'closed'),
    };
  };
  const signaler = { send() {}, onMessage: () => () => {} };
  const a = new PeerLinks({ me: 'a', signaler, create: make('a'), ...o });
  const b = new PeerLinks({ me: 'b', signaler, create: make('b'), ...o });
  a.connect('b');
  b.connect('a');
  const got: unknown[] = [];
  b.onMessage((_f, m) => got.push(m));
  return { a, b, sent, got };
}
const settle = () => new Promise((r) => setTimeout(r, 10));

describe('PeerLinks: messages sent together', () => {
  it('messages to one player in one turn go as one, in order, each way on its own channel', async () => {
    const { a, sent, got } = pair();
    await settle();
    for (let i = 0; i < 5; i++) a.send('b', { i }, { reliable: false });
    a.send('b', { chat: 'hi' });
    a.send('b', { chat: 'there' });
    await settle();
    expect(sent.filter((s) => s.from === 'a')).toHaveLength(2); // one reliable, one fast
    expect(got).toEqual([{ chat: 'hi' }, { chat: 'there' }, { i: 0 }, { i: 1 }, { i: 2 }, { i: 3 }, { i: 4 }]);
  });

  it('a fast pack stays within one packet; a goodbye before closing still goes', async () => {
    const { a, sent, got } = pair();
    await settle();
    const big = 'x'.repeat(400);
    for (let i = 0; i < 6; i++) a.send('b', { i, big }, { reliable: false });
    await settle();
    const fast = sent.filter((s) => s.from === 'a' && !s.reliable);
    expect(fast.length).toBe(3); // two of 400 bytes in each
    expect(fast.every((s) => JSON.stringify(s.msg).length <= 1200)).toBe(true);
    expect(got).toHaveLength(6);
    a.send('b', { bye: 1 });
    a.drop('b');
    await settle();
    expect(got.at(-1)).toEqual({ bye: 1 });
  });

  it('a pack inside a pack is not opened; `pack: false` sends each at once', async () => {
    const { a, got, sent } = pair();
    await settle();
    a.send('b', { t: 'm2p.k', m: [{ t: 'm2p.k', m: [{ evil: 1 }] }, { ok: 1 }] });
    await settle();
    expect(got).toEqual([{ ok: 1 }]);
    const p = pair({ pack: false });
    await settle();
    p.a.send('b', { n: 1 });
    p.a.send('b', { n: 2 });
    expect(p.sent.filter((s) => s.from === 'a')).toHaveLength(2);
    expect(sent.length).toBeGreaterThan(0);
  });
});
