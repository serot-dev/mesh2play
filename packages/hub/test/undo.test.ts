// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Undoing receipts under random play (the Node hub's economy, on its own): whatever was traded,
 * sold, crafted, spent or put in a house since, undoing never makes money or items from nothing,
 * leaves no item twice nor a lock on something closed, and a preview changes nothing and says
 * exactly what then happens.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '@mesh2play/core';
import type { Receipt } from '@mesh2play/trust';
import { Economy, type Applied } from '../src/economy';
import type { UndoReport } from '../src/types';

const DAY = 86_400_000;
const PLAYERS = ['ana', 'ben', 'cris', 'dan'];

function world(seed: number) {
  const rng = new Rng(seed);
  let t = 1_000_000, ids = 0;
  const e = new Economy({
    catalog: [{ sku: 'chair', kind: 'chair', price: { currency: 'gold', amount: 30 } }], exchange: [{ from: 'gold', to: 'gems', give: 10, get: 1 }], marketFeeBp: 500, undoMs: 30 * DAY,
    now: () => t, uuid: () => `id-${++ids}`, flag: () => {}, accountExists: (a) => PLAYERS.includes(a),
    fail: (_s, code) => {
      throw new Error(code);
    },
  });
  const receipts: { id: string; account: string }[] = [];
  const dump = () => e.dump() as unknown as {
    balances: Map<string, Map<string, number>>; owed: Map<string, Map<string, number>>; holds: Map<string, Map<string, [number, number][]>>; applied: Map<string, Applied>;
    items: Map<string, { uid: string; owner: string; locked: string | null; until?: number; src?: string }>; byOwner: Map<string, Set<string>>;
    trades: Map<string, { id: string; status: string; give: { items?: string[]; currency?: Record<string, number> } }>; openTrades: Set<string>;
    listings: Map<string, { id: string; uid: string; status: string; price: { currency: string }; bid: number; bidder: string | null }>; openListings: Set<string>; contentsOf: Map<string, { entries: { uid: string }[] }>;
  };
  /** All the money there is, less what is owed: only grants, shops, fees, exchanges and undoing change it. */
  const net = (c: string) => {
    const d = dump();
    const sum = (m: Map<string, Map<string, number>>) => [...m.values()].reduce((n, x) => n + (x.get(c) ?? 0), 0);
    let n = sum(d.balances) - sum(d.owed);
    for (const id of d.openTrades) n += d.trades.get(id)!.give.currency?.[c] ?? 0;
    for (const id of d.openListings) if (d.listings.get(id)!.bidder && d.listings.get(id)!.price.currency === c) n += d.listings.get(id)!.bid;
    return n;
  };
  const check = (what: string) => {
    const d = dump();
    for (const [a, m] of d.balances) for (const [c, n] of m) {
      expect(n, `${what}: ${a} ${c}`).toBeGreaterThanOrEqual(0);
      const held = (d.holds.get(a)?.get(c) ?? []).reduce((x, [u, k]) => (u > t ? x + k : x), 0);
      expect(held, `${what}: ${a} has ${n} ${c}`).toBeLessThanOrEqual(n);
      if (d.owed.get(a)?.get(c)) expect(d.owed.get(a)!.get(c), `${what}: owes`).toBeGreaterThan(0);
    }
    let owned = 0;
    for (const [a, s] of d.byOwner) for (const u of s) {
      owned++;
      expect(d.items.get(u)?.owner, `${what}: ${u}`).toBe(a);
    }
    expect(owned, what).toBe(d.items.size);
    for (const it of d.items.values()) {
      const [where, ref] = [it.locked?.split(':')[0], it.locked?.slice(it.locked.indexOf(':') + 1)];
      if (where === 'trade') expect(d.openTrades.has(ref!) && d.trades.get(ref!)!.give.items!.includes(it.uid), `${what}: ${it.uid} ${it.locked}`).toBe(true);
      if (where === 'market') expect(d.openListings.has(ref!) && d.listings.get(ref!)!.uid === it.uid, `${what}: ${it.uid} ${it.locked}`).toBe(true);
      if (where === 'in') expect(d.contentsOf.get(ref!)?.entries.some((x) => x.uid === it.uid), `${what}: ${it.uid} ${it.locked}`).toBe(true);
    }
    for (const id of d.openListings) expect(d.items.get(d.listings.get(id)!.uid)?.locked, `${what}: listing`).toBe(`market:${id}`);
    for (const [c, v] of d.contentsOf) for (const x of v.entries) expect(d.items.get(x.uid)?.locked, `${what}: in ${c}`).toBe(`in:${c}`);
  };
  const own = (a: string, free = true) => [...(dump().byOwner.get(a) ?? [])].filter((u) => !free || !dump().items.get(u)!.locked);
  const pick = <T>(l: readonly T[]) => l[rng.int(0, l.length - 1)]!;
  const attempt = (fn: () => unknown) => {
    try {
      fn();
    } catch (x) {
      if (!/^[a-z_]+$/.test((x as Error).message)) throw x;
    }
  };
  let n = 0;
  const receipt = (account: string, kind: string, data: Record<string, unknown>, until = 0) => {
    const id = `r${++n}`;
    e.applyReceipt(id, { kind, player: account, data, sector: 0, tick: 0, checkpoint: '', value: 0 } as Receipt, until);
    receipts.push({ id, account });
  };
  const step = () => {
    t += rng.int(0, DAY / 12);
    e.sweep();
    const a = pick(PLAYERS), b = pick(PLAYERS.filter((x) => x !== a)), mine = own(a), what = rng.int(0, 13);
    if (what <= 2) receipt(a, 'grant', { add: { gold: rng.int(0, 60) }, items: Array.from({ length: rng.int(0, 3) }, () => ({ kind: pick(['sword', 'ore', 'house']), attrs: { lvl: 1 } })), ...(rng.chance(3000) ? { entitle: { vip: pick([0, 3, 30]) } } : {}) }, rng.chance(4000) ? t + DAY : 0);
    else if (what === 3 && mine.length) receipt(a, 'transact', { remove: { gold: rng.int(0, 20) }, destroy: mine.slice(0, rng.int(0, 2)), items: [{ kind: 'ingot' }], add: { iron: 2 } });
    else if (what === 4 && mine.length) receipt(a, 'modify', { items: [{ uid: pick(mine), attrs: { lvl: rng.int(1, 5), gem: rng.chance(5000) ? 'ruby' : null } }] });
    else if (what === 5) receipt(a, 'consume', { remove: { gold: rng.int(0, 40) }, items: mine.slice(0, rng.int(0, 1)) });
    else if (what === 6) attempt(() => e.offer(a, b, { items: mine.slice(0, rng.int(0, 2)), ...(rng.chance(4000) ? { currency: { gold: rng.int(1, 30) } } : {}) }, { items: own(b).slice(0, rng.int(0, 1)), ...(rng.chance(5000) ? { currency: { gold: rng.int(1, 30) } } : {}) }, DAY));
    else if (what === 7) for (const tr of e.myTrades(a)) attempt(() => (rng.chance(7000) ? e.accept(tr.to, tr.id) : e.cancelTrade(a, tr.id)));
    else if (what === 8 && mine.length) attempt(() => e.list(a, pick(mine), { currency: 'gold', amount: rng.int(1, 40) }, rng.chance(4000) ? { auction: { ms: DAY / 4 } } : {}));
    else if (what === 9) for (const l of e.market({ viewer: a }).listings) attempt(() => (l.auction ? e.bid(a, l.id, l.auction.minBid + rng.int(0, 5)) : e.buyListing(a, l.id)));
    else if (what === 10) attempt(() => e.buy(a, 'chair'));
    else if (what === 11) attempt(() => e.exchange(a, 'gold', 'gems', 10));
    else if (what === 12 && mine.length > 1) attempt(() => e.setContents(a, mine[0]!, e.contents(mine[0]!).version, mine.slice(1, 3).map((uid) => ({ uid }))));
  };
  const undo = (wanted: { id: string; account: string }[], take: boolean, preview: boolean): UndoReport => {
    const out: UndoReport = { undone: [], items: [], kept: [], money: [], boards: [], lost: [], skipped: [], more: false };
    e.journaled(preview, () => {
      for (const x of wanted) if (!out.undone.some((y) => y.id === x.id)) e.undoReceipt(x.id, x.account, take, out);
    });
    return out;
  };
  return { e, rng, receipts, dump, net, check, step, undo, own, now: () => t };
}

describe('undoing receipts', () => {
  it('60 random histories: nothing made from nothing, nothing twice, no lock on something closed; a preview changes nothing and says what happens', () => {
    let kept = 0, chained = 0, owed = 0, taken = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const w = world(seed);
      for (let k = 0; k < 6; k++) {
        for (let i = 0; i < 40; i++) w.step();
        w.check(`seed ${seed}.${k}`);
        // Everything one player got since a while ago, or a few receipts of anybody's; the newest first.
        const all = [...w.receipts].reverse().filter((r) => w.dump().applied.has(r.id) && !w.dump().applied.get(r.id)!.done);
        const who = PLAYERS[w.rng.int(0, 3)]!;
        const wanted = (w.rng.chance(5000) ? all.filter((r) => r.account === who) : all.filter(() => w.rng.chance(1500))).slice(0, 30);
        const take = w.rng.chance(3000), before = structuredClone(w.dump());
        const net = Object.fromEntries(['gold', 'iron', 'gems'].map((c) => [c, w.net(c)]));
        const seen = w.undo(wanted, take, true);
        expect(w.dump(), `seed ${seed}.${k}: a preview changes nothing`).toEqual(before);
        expect([...w.dump().applied.keys()], 'nor their order').toEqual([...before.applied.keys()]);
        const done = w.undo(wanted, take, false);
        expect(done, `seed ${seed}.${k}`).toEqual(seen);
        w.check(`seed ${seed}.${k} undone`);
        // The money there is (less what is owed) changes by what those receipts gave and took, and by what sellers were paid for what stays.
        for (const c of ['gold', 'iron', 'gems']) {
          let want = net[c]!;
          for (const { id } of done.undone) {
            const u = w.dump().applied.get(id);
            for (const [x, n] of u?.paid ?? []) if (x === c) want += n;
            for (const [x, n] of u?.add ?? []) if (x === c) want -= n;
          }
          for (const x of done.kept) want -= x.paid.currency[c] ?? 0;
          expect(w.net(c), `seed ${seed}.${k}: ${c}`).toBe(want);
        }
        // Nothing they made is left, but what somebody paid for.
        const gone = new Set(done.undone.map((x) => x.id));
        for (const it of w.dump().items.values()) expect(it.src !== undefined && gone.has(it.src), `seed ${seed}.${k}: ${it.uid}`).toBe(false);
        if (take) expect(done.kept).toEqual([]);
        expect(w.undo(wanted, take, false).undone, 'once').toEqual([]);
        kept += done.kept.length;
        chained += done.undone.length - wanted.length;
        owed += done.money.filter((m) => m.owed > 0).length;
        taken += done.items.length;
      }
    }
    // (All of it happened, many times.)
    for (const n of [kept, chained, owed, taken]) expect(n).toBeGreaterThan(20);
  }, 60_000);

  it('what is on hold never gets to another player, whatever its owner does with it', () => {
    for (let seed = 101; seed <= 130; seed++) {
      const w = world(seed), first = new Map<string, string>();
      for (let i = 0; i < 300; i++) {
        w.step();
        for (const it of w.dump().items.values()) {
          if (!it.until || it.until <= w.now()) continue;
          if (!first.has(it.uid)) first.set(it.uid, it.owner);
          expect(it.owner, `seed ${seed}: ${it.uid}`).toBe(first.get(it.uid));
        }
      }
      w.check(`seed ${seed}`);
      expect(first.size).toBeGreaterThan(5);
    }
  }, 60_000);

  it('undone with nobody else in it, everything is as if it had never been', () => {
    const w = world(1), e = w.e;
    const r = (id: string, kind: string, data: Record<string, unknown>) => e.applyReceipt(id, { kind, player: 'ana', data, sector: 0, tick: 0, checkpoint: '', value: 0 } as Receipt);
    r('a', 'grant', { add: { gold: 100, iron: 5 }, items: [{ uid: 'ore', kind: 'ore' }, { uid: 'bow', kind: 'bow', attrs: { lvl: 1, old: 'x' } }], entitle: { vip: 10 } });
    const was = e.assets('ana');
    r('b', 'transact', { remove: { gold: 40, iron: 5 }, destroy: ['ore'], modify: [{ uid: 'bow', attrs: { lvl: 2, old: null, gem: 'ruby' } }], add: { gems: 1 }, items: [{ uid: 'ring', kind: 'ring' }], entitle: { vip: 0, pass: 3 } });
    r('c', 'consume', { items: ['ring'], remove: { gold: 60 } });
    r('d', 'grant', { entitle: { vip: 30 } });
    const out = w.undo([{ id: 'd', account: 'ana' }, { id: 'b', account: 'ana' }], false, false);
    // (The ring was used up by `c`: undone too.)
    expect(out.undone.map((x) => x.id)).toEqual(['d', 'c', 'b']);
    expect(e.assets('ana')).toEqual(was);
    expect(out.lost).toEqual([]);
  });
});
