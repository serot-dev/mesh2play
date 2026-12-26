// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * A player whose upload is full: what it sends is thinned out by itself (the newest of each thing),
 * never late. Browsers queue what does not fit, megabytes of it: every state used to arrive after
 * all the older ones, seconds behind, until the player stopped sending.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PeerLinks, type ClientChannel } from '../src';
import { SendWait } from '../src/transport/send-wait';

/** Links that share one upload of `rate` bytes a second, as a browser's data channels: what does not fit waits. */
function upload(peers: number, rate: number) {
  const lanes: { to: string; queue: { msg: unknown; size: number }[]; waiting: number }[] = [];
  const got: { to: string; msg: unknown; at: number }[] = [];
  const links = new PeerLinks({
    signaler: { send: () => {}, onMessage: () => () => {} }, me: 'me', maxPeers: 64, openTimeoutMs: 0,
    create: (to) => {
      const lane = { to, queue: [] as { msg: unknown; size: number }[], waiting: 0 };
      lanes.push(lane);
      const wait = new SendWait(() => lane.waiting);
      return {
        kind: 'webrtc', status: 'open', get late() { return wait.late; },
        send: (msg: unknown, x?: { reliable?: boolean }) => {
          const size = JSON.stringify(msg).length;
          lane.queue.push({ msg, size });
          if (x?.reliable !== false) return;
          lane.waiting += size;
          wait.sent(size);
        },
        onMessage: () => () => {}, onStatus: () => () => {}, close: () => {},
      } satisfies ClientChannel;
    },
  });
  for (let i = 0; i < peers; i++) links.connect(`p${i}`);
  let left = 0, next = 0;
  const drain = (ms: number) => {
    left += (rate * ms) / 1000;
    for (let idle = 0; idle < lanes.length; next = (next + 1) % lanes.length) {
      const lane = lanes[next]!, m = lane.queue[0];
      if (!m) {
        idle++;
        continue;
      }
      if (m.size > left) return;
      idle = 0;
      left -= m.size;
      lane.queue.shift();
      lane.waiting = Math.max(0, lane.waiting - m.size);
      const all = (m.msg as { t?: string; m?: unknown[] }).t === 'm2p.k' ? (m.msg as { m: unknown[] }).m : [m.msg];
      for (const msg of all) got.push({ to: lane.to, msg, at: Date.now() });
    }
    left = Math.min(left, 1500); // an idle line keeps nothing for later
  };
  /** Runs `ms`, calling `each` 60 times a second. */
  const run = async (ms: number, each: (n: number) => void) => {
    for (let t = 0; t < ms; t += 5) {
      if (Math.floor(t / 16.67) !== Math.floor((t - 5) / 16.67)) each(Math.floor(t / 16.67));
      await vi.advanceTimersByTimeAsync(5);
      drain(5);
    }
  };
  return { links, got, run, lanes };
}

type State = { k: string; at: number; pad: string };
const pad = 'x'.repeat(100);
const ages = (got: { msg: unknown; at: number }[]) => got.filter((g) => (g.msg as State).k).map((g) => g.at - (g.msg as State).at).sort((a, b) => a - b);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('an upload that is full', () => {
  it('the newest of each thing goes, never seconds late; nothing waits for good', async () => {
    // 4 things to 8 players 60 times a second: about 290 KB/s, on a line of 80.
    const u = upload(8, 80_000);
    await u.run(10_000, () => {
      for (const k of ['a', 'b', 'c', 'd']) for (let i = 0; i < 8; i++) u.links.send(`p${i}`, { k, at: Date.now(), pad }, { reliable: false, key: k });
    });
    const age = ages(u.got);
    expect(age[Math.floor(age.length * 0.99)]!).toBeLessThan(250); // it was over 7 s, and growing
    expect(u.links.full).toBe(true);
    // Every player gets every thing, about as often: none is left waiting while others go.
    for (let i = 0; i < 8; i++)
      for (const k of ['a', 'b', 'c', 'd']) {
        const at = u.got.filter((g) => g.to === `p${i}` && (g.msg as State).k === k).map((g) => g.at);
        const gaps = at.slice(1).map((x, j) => x - at[j]!);
        expect(Math.max(...gaps)).toBeLessThan(800);
        // …and in order: a state that waited never comes after a newer one.
        const made = u.got.filter((g) => g.to === `p${i}` && (g.msg as State).k === k).map((g) => (g.msg as State).at);
        expect(made).toEqual([...made].sort((x, y) => x - y));
      }
  });

  it('what must arrive, and what is urgent, goes through it', async () => {
    const u = upload(8, 80_000);
    const pings: number[] = [];
    await u.run(5000, (n) => {
      for (let i = 0; i < 8; i++) for (const k of ['a', 'b', 'c', 'd']) u.links.send(`p${i}`, { k, at: Date.now(), pad }, { reliable: false, key: k });
      if (n % 30 === 0) {
        u.links.send('p3', { ping: n, at: Date.now() }, { reliable: false, urgent: true });
        u.links.send('p3', { must: n });
      }
    });
    await u.run(500, () => {});
    for (const g of u.got) if ('ping' in (g.msg as object)) pings.push(g.at - (g.msg as { at: number }).at);
    expect(pings).toHaveLength(10);
    expect(Math.max(...pings)).toBeLessThan(500);
    expect(u.got.filter((g) => 'must' in (g.msg as object))).toHaveLength(10);
  });

  it('on a line that takes it all, nothing waits and nothing is left out', async () => {
    const u = upload(8, 1_000_000);
    await u.run(3000, () => {
      for (const k of ['a', 'b', 'c', 'd']) for (let i = 0; i < 8; i++) u.links.send(`p${i}`, { k, at: Date.now(), pad }, { reliable: false, key: k });
    });
    expect(u.got).toHaveLength(180 * 32);
    expect(Math.max(...ages(u.got))).toBeLessThanOrEqual(10);
    expect(u.links.full).toBe(false);
  });

  it('one player with a bad line gets less, and the others all of it', async () => {
    const u = upload(8, 1_000_000);
    const slow = u.lanes[0]!, stuck: typeof slow.queue = [];
    let n = 0;
    await u.run(4000, () => {
      for (const k of ['a', 'b']) for (let i = 0; i < 8; i++) u.links.send(`p${i}`, { k, at: Date.now(), pad }, { reliable: false, key: k });
      // Its line takes one message out of ten of what it is given.
      queueMicrotask(() => {
        stuck.push(...slow.queue.splice(0));
        if (++n % 5 === 0 && stuck.length) slow.queue.push(stuck.shift()!);
      });
    });
    for (let i = 1; i < 8; i++) expect(u.got.filter((g) => g.to === `p${i}`)).toHaveLength(480);
    const age = ages(u.got.filter((g) => g.to === 'p0'));
    expect(age.length).toBeGreaterThan(20);
    expect(Math.max(...age)).toBeLessThan(600);
  });

  it('a link that closes leaves nothing behind', async () => {
    const u = upload(1, 1000);
    await u.run(1000, () => u.links.send('p0', { k: 'a', at: Date.now(), pad }, { reliable: false, key: 'a' }));
    expect(u.links.full).toBe(true);
    u.links.drop('p0');
    const at = u.got.length;
    await vi.advanceTimersByTimeAsync(1000);
    expect(u.got).toHaveLength(at);
    expect(u.links.full).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    u.links.close();
  });
});
