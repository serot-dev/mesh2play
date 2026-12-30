// Mesh2Play — developed by Serot.Dev — MIT License
import { needsUpdate } from '../src';
import { describe, expect, it, vi } from 'vitest';
import { HubClient } from '@mesh2play/hub';
import { createHub } from '@mesh2play/hub/server';
import { AssetLoader, MemoryStore, Mesh2Play, buildManifest } from 'mesh2play';
import { verifyAsset } from '../src/session/assets';

const hubFetch = () => {
  const hub = createHub({ secret: 's'.repeat(40), bcryptCost: 4, ratePerMinute: 100_000 });
  return ((i: RequestInfo | URL, init?: RequestInit) => hub.fetch(new Request(i, init))) as typeof fetch;
};

describe('Mesh2Play SDK', () => {
  it('registers, keeps the session and device key, and seals loot', async () => {
    const f = hubFetch(), store = new MemoryStore();
    const g = await Mesh2Play.create({ hubUrl: 'http://hub', fetch: f, store });
    const acc = await g.register('sdk@test.dev', 'a-good-password');
    expect(acc.keys).toHaveLength(1);
    const first = (await g.loot('chest-1')).int(1, 1e9);
    // A "new tab": same store, session restored, same loot.
    const g2 = await Mesh2Play.create({ hubUrl: 'http://hub', fetch: f, store });
    expect(g2.account?.id).toBe(acc.id);
    expect((await g2.loot('chest-1')).int(1, 1e9)).toBe(first);
    await g2.claimLoot('chest-1');
    expect((await g2.loot('chest-1')).int(1, 1e9)).not.toBe(first); // claimed: the next opening rolls again
  });

  it('a roll taken on another device of the same account is not offered again on this one', async () => {
    const f = hubFetch();
    const phone = await Mesh2Play.create({ hubUrl: 'http://hub', fetch: f, store: new MemoryStore() });
    await phone.register('two-devices@test.dev', 'a-good-password');
    const computer = await Mesh2Play.create({ hubUrl: 'http://hub', fetch: f, store: new MemoryStore() });
    await computer.login('two-devices@test.dev', 'a-good-password');
    const roll = (r: { int: (a: number, b: number) => number }) => r.int(1, 1e9);
    const first = roll(await phone.loot('boss:1'));
    expect(roll(await computer.loot('boss:1'))).toBe(first); // same account, same box: same roll
    await phone.claimLoot('boss:1'); // taken on the phone
    await expect(computer.claimLoot('boss:1')).rejects.toMatchObject({ code: 'conflict' }); // not twice
    // The computer asks the hub again instead of showing the taken roll forever.
    const next = roll(await computer.loot('boss:1'));
    expect(next).not.toBe(first);
    expect(roll(await phone.loot('boss:1'))).toBe(next);
    await computer.claimLoot('boss:1');
  });

  it('the game opened again right after it was closed can play offline at once', async () => {
    const store = new MemoryStore();
    const first = await Mesh2Play.create({ store });
    await first.record(1, { fight: 'slime' }); // takes the offline log for 15 s
    const second = await Mesh2Play.create({ store });
    await expect(second.record(2, { fight: 'slime' })).rejects.toThrow(/another tab/); // still open: two tabs
    await first.close(); // closed (the page's pagehide does this)
    const third = await Mesh2Play.create({ store });
    await third.record(2, { fight: 'slime' });
    expect(third.attempts().length).toBe(2); // the same log, carried on
  });

  it('stores a long offline log in pieces: each record rewrites one piece, and the log survives reloads, logins and syncs', async () => {
    const f = hubFetch();
    const writes: string[] = [];
    const mem = new MemoryStore();
    const store = { get: (k: string) => mem.get(k), set: (k: string, v: string) => { writes.push(k); mem.set(k, v); }, remove: (k: string) => mem.remove(k) };
    const g = await Mesh2Play.create({ hubUrl: 'http://hub', fetch: f, store });
    for (let t = 0; t < 600; t++) await g.record(t, { step: t }); // before logging in
    writes.length = 0;
    await g.record(600, { step: 600 });
    expect(writes.filter((k) => k.startsWith('m2p.attempts') && !k.includes('.lock.'))).toEqual(['m2p.attempts.9', 'm2p.attempts']); // one piece and the index, not the whole log
    const acc = await g.register('pieces@test.dev', 'a-good-password'); // the log becomes this account's
    expect(mem.get('m2p.attempts')).toBeNull();
    expect(mem.get('m2p.attempts.0')).toBeNull();
    const again = await Mesh2Play.create({ hubUrl: 'http://hub', fetch: f, store });
    expect(again.attempts().length).toBe(601);
    expect(again.attempts().head).toBe(g.attempts().head);
    expect((await again.sync('cp-next'))?.accepted).toBe(true);
    expect(mem.get(`m2p.attempts.${acc.id}.1`)).toBeNull(); // the synced log's other pieces are gone
    const fresh = await Mesh2Play.create({ hubUrl: 'http://hub', fetch: f, store });
    expect(fresh.attempts().length).toBe(0);
    expect(fresh.attempts().checkpoint).toBe('cp-next');
  });

  it('reads an offline log stored whole by an older version, and says when the store is full', async () => {
    const { AttemptChain } = await import('@mesh2play/proof');
    const old = new AttemptChain('start:old');
    old.append(1, { a: 1 });
    old.append(2, { a: 2 });
    const values = new Map<string, string>([['m2p.attempts', JSON.stringify(old.toJSON())]]);
    let full = false;
    const storage = {
      getItem: (k: string) => values.get(k) ?? null,
      setItem: (k: string, v: string) => { if (full) throw new Error('QuotaExceededError'); values.set(k, v); },
      removeItem: (k: string) => { values.delete(k); },
    };
    const warn = console.warn;
    console.warn = () => {};
    try {
      const g = await Mesh2Play.create({ store: storage });
      expect(g.attempts().head).toBe(old.head);
      await g.record(3, { a: 3 });
      expect(g.storageFailed).toBe(false);
      full = true;
      await g.record(4, { a: 4 });
      expect(g.storageFailed).toBe(true);
      full = false;
      await g.record(5, { a: 5 }); // the refused piece is written again
      const back = await Mesh2Play.create({ store: storage });
      expect(back.attempts().length).toBe(5);
      expect(back.attempts().head).toBe(g.attempts().head);
    } finally {
      console.warn = warn;
    }
  });

  it('two games with different hubs on one origin keep their own session (itch.io serves every game from one origin)', async () => {
    const fa = hubFetch(), fb = hubFetch(), store = new MemoryStore();
    const a = await Mesh2Play.create({ hubUrl: 'https://hub-a.example', fetch: fa, store });
    const accA = await a.register('a@test.dev', 'a-good-password');
    const warn = console.warn;
    const warned: string[] = [];
    console.warn = (m: string) => warned.push(m);
    try {
      const b = await Mesh2Play.create({ hubUrl: 'https://hub-b.example', fetch: fb, store });
      expect(b.account).toBeNull(); // game A's token was never sent to hub B
      await b.register('b@test.dev', 'a-good-password');
      expect(warned.join()).toMatch(/m2p@hub-b\.example/);
    } finally {
      console.warn = warn;
    }
    const again = await Mesh2Play.create({ hubUrl: 'https://hub-a.example', fetch: fa, store });
    expect(again.account?.id).toBe(accA.id); // game A is still logged in, under the usual keys
    expect(await store.get('m2p.hub')).toBe('https://hub-a.example');
    const offline = await Mesh2Play.create({ store });
    expect(offline.account).toBeNull();
  });

  it('detects a replayed offline session', async () => {
    const f = hubFetch(), store = new MemoryStore();
    const g = await Mesh2Play.create({ hubUrl: 'http://hub', fetch: f, store });
    await g.register('off@test.dev', 'a-good-password');
    await g.record(1, { walk: 'to the boss' });
    const log = `m2p.attempts.${g.account!.id}`; // each account keeps its own offline log
    const backup = [log, `${log}.0`].map((k) => [k, store.get(k)!] as const); // the cheater's backup (the log and its piece), taken before the fight
    await g.record(2, { fight: 'boss' });
    expect((await g.sync('cp-2'))?.accepted).toBe(true);
    // Restore the backup and play the fight again, differently.
    for (const [k, v] of backup) store.set(k, v);
    await store.remove(`m2p.attempts.lock.${g.account!.id}`); // a restored backup brings no tab lock: the hub still catches it
    const cheat = await Mesh2Play.create({ hubUrl: 'http://hub', fetch: f, store });
    await cheat.record(2, { fight: 'boss', retry: true });
    const r = await cheat.sync();
    expect(r?.flagged).toBe(true);
  });
});

describe('worlds and ledger', () => {
  it('lists worlds with online counts and rebuilds state from the ledger', async () => {
    const { generateKeyPair, signBatch } = await import('@mesh2play/proof');
    const hub = createHub({ secret: 'w'.repeat(40), adminToken: 'adm-token', bcryptCost: 4, ratePerMinute: 100_000, worlds: [{ id: 'eu1', name: 'Europe 1', region: 'eu' }] });
    const f = ((i: RequestInfo | URL, init?: RequestInit) => hub.fetch(new Request(i, init))) as typeof fetch;
    const game = await Mesh2Play.create({ hubUrl: 'http://hub', fetch: f });
    const me = await game.register('w@test.dev', 'a-good-password');
    await game.hub!.announce('eu1:town', me.keys[0]!);
    expect((await game.worlds()).map((w) => [w.id, w.online])).toEqual([['eu1', 1]]);

    const judges = await Promise.all([0, 1, 2].map(async (i) => {
      const c = new HubClient({ url: 'http://hub', fetch: f });
      await c.register(`j${i}@test.dev`, 'a-good-password');
      const k = generateKeyPair();
      await c.registerKey(k.secretKey, k.publicKey);
      await c.call('POST', '/admin/trust', { key: k.publicKey, trusted: true }, { 'x-admin-token': 'adm-token' }); // operator-run judges
      return { c, k };
    }));
    const receipts = [10, 25].map((gold, i) => ({ kind: 'gold', player: me.id, data: { gold }, sector: 1, tick: i, checkpoint: 'cp', value: gold }));
    await judges[0]!.c.submitBatch({
      receipts, members: judges.map((j) => j.k.publicKey),
      signatures: judges.slice(0, 2).map((j) => signBatch(j.k.secretKey, j.k.publicKey, receipts)),
    });
    const wallet = await game.rebuild({ gold: 0 }, (s, r) => (r.kind === 'gold' ? { gold: s.gold + (r.data.gold as number) } : s));
    expect(wallet.state.gold).toBe(35);
    expect((await game.rebuild(wallet.state, (s) => s, wallet.cursor)).state.gold).toBe(35);
  });
});

describe('assets', () => {
  const files = { 'sprites/hero.webp': new Uint8Array([1, 2, 3]), 'audio/hit.ogg': new Uint8Array([9, 9]) };
  const manifest = buildManifest('1.0.0', files);

  it('content-addresses and verifies files', () => {
    expect(manifest.files['sprites/hero.webp']!.url).toMatch(/^sprites\/hero\.[0-9a-f]{8}\.webp$/);
    expect(verifyAsset(manifest.files['sprites/hero.webp']!, files['sprites/hero.webp'])).toBe(true);
    expect(verifyAsset(manifest.files['sprites/hero.webp']!, new Uint8Array([1, 2, 4]))).toBe(false);
  });

  it('falls back to the next mirror when a file is tampered', async () => {
    const calls: string[] = [];
    const f = (async (url: string) => {
      calls.push(url);
      const name = Object.keys(manifest.files).find((n) => url.endsWith(manifest.files[n]!.url))!;
      const body = url.startsWith('https://evil-cdn') ? new Uint8Array([6, 6, 6]) : files[name as keyof typeof files];
      return new Response(body);
    }) as unknown as typeof fetch;
    const loader = new AssetLoader({ manifest, bases: ['https://evil-cdn', 'https://game.example'], fetch: f });
    const [a, b] = await Promise.all([loader.load('audio/hit.ogg'), loader.load('audio/hit.ogg')]);
    expect([...a]).toEqual([9, 9]);
    expect(a).toBe(b);
    expect(calls).toHaveLength(2);
  });

  it('a mirror that never answers is left for the next one', async () => {
    vi.useFakeTimers();
    try {
      const f = ((url: string, o: RequestInit) => url.startsWith('https://dead') ? new Promise((_, no) => o.signal!.addEventListener('abort', () => no(new Error('late')))) : Promise.resolve(new Response(files['audio/hit.ogg']))) as unknown as typeof fetch;
      const got = new AssetLoader({ manifest, bases: ['https://dead.example', 'https://b.example'], fetch: f }).load('audio/hit.ogg');
      await vi.advanceTimersByTimeAsync(15_000);
      expect([...(await got)]).toEqual([9, 9]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a cache that throws (full, private window) is skipped: one download, no other mirror tried', async () => {
    const calls: string[] = [];
    const f = (async (url: string) => {
      calls.push(url);
      const name = Object.keys(manifest.files).find((n) => url.endsWith(manifest.files[n]!.url))!;
      return new Response(files[name as keyof typeof files]);
    }) as unknown as typeof fetch;
    const cache = { get: async () => { throw new Error('blocked'); }, set: async () => { throw new Error('QuotaExceededError'); } };
    const loader = new AssetLoader({ manifest, bases: ['https://a.example', 'https://b.example'], fetch: f, cache });
    expect([...(await loader.load('audio/hit.ogg'))]).toEqual([9, 9]);
    expect(calls).toHaveLength(1);
  });
});

describe('stores', () => {
  it('accepts a Web Storage (localStorage) as the store', async () => {
    const m = new Map<string, string>();
    const webStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
    const g = await Mesh2Play.create({ store: webStorage });
    const key = await g.deviceKey();
    expect(JSON.parse(m.get('m2p.device')!).publicKey).toBe(key.publicKey);
    const again = await Mesh2Play.create({ store: webStorage });
    expect((await again.deviceKey()).publicKey).toBe(key.publicKey);
  });
});

describe('several accounts on one device', () => {
  it('never mixes offline logs or loot seeds between accounts', async () => {
    const f = hubFetch();
    const store = new MemoryStore();
    const g = await Mesh2Play.create({ hubUrl: 'http://hub', fetch: f, store });
    await g.record(1, { move: 'n' }); // before logging in
    await g.register('ana@x.dev', 'a-good-password');
    expect(g.attempts().length).toBe(1); // adopted by the first account
    const anaHead = g.attempts().head;
    const anaRoll = (await g.loot('boss:1')).int(1, 1_000_000);
    await g.logout();
    await g.register('ben@x.dev', 'a-good-password');
    expect(g.attempts().length).toBe(0); // Ben does not inherit Ana's offline session
    const benRoll = (await g.loot('boss:1')).int(1, 1_000_000);
    expect(benRoll).not.toBe(anaRoll); // nor her sealed loot
    await g.record(1, { move: 's' });
    await g.logout();
    await g.login('ana@x.dev', 'a-good-password');
    expect(g.attempts().head).toBe(anaHead); // Ana's log is back
    const again = await Mesh2Play.create({ hubUrl: 'http://hub', fetch: f, store }); // app restart
    expect(again.account?.email).toBe('ana@x.dev');
    expect(again.attempts().head).toBe(anaHead);
  });
});

describe('Mesh2Play SDK sessions', () => {
  it('a player who plays every few days is never logged out; a session unused for a week expires', async () => {
    let t = Date.UTC(2026, 0, 1);
    const hub = createHub({ secret: 's'.repeat(40), bcryptCost: 4, ratePerMinute: 100_000, now: () => t });
    const f = ((i: RequestInfo | URL, init?: RequestInit) => hub.fetch(new Request(i, init))) as typeof fetch;
    const store = new MemoryStore();
    const id = (await (await Mesh2Play.create({ hubUrl: 'http://hub', fetch: f, store })).register('roll@test.dev', 'a-good-password')).id;
    const day = 86_400_000;
    for (let i = 0; i < 6; i++) {
      t += 5 * day; // plays every 5 days, for a month: always the same session
      expect((await Mesh2Play.create({ hubUrl: 'http://hub', fetch: f, store })).account?.id).toBe(id);
    }
    t += 8 * day; // away for more than a week
    expect((await Mesh2Play.create({ hubUrl: 'http://hub', fetch: f, store })).account).toBeNull();
  });

  it('started offline, it goes back online when the network returns', async () => {
    const real = hubFetch();
    let down = false;
    const f = (async (i: RequestInfo | URL, init?: RequestInit) => {
      if (down) throw new TypeError('fetch failed');
      return real(i, init);
    }) as typeof fetch;
    const store = new MemoryStore();
    const id = (await (await Mesh2Play.create({ hubUrl: 'http://hub', fetch: f, store })).register('net@test.dev', 'a-good-password')).id;
    down = true;
    const g = await Mesh2Play.create({ hubUrl: 'http://hub', fetch: f, store });
    expect(g.account).toBeNull(); // no network: plays offline, session kept
    await g.loot('chest-off'); // recorded in the offline log
    expect(await g.reconnect()).toBe(false);
    down = false;
    expect(await g.reconnect()).toBe(true);
    expect(g.account?.id).toBe(id);
    expect((await g.sync())?.accepted).toBe(true); // the offline session goes up
  });
});

describe('two tabs of the same game', () => {
  it('an honest player with two tabs is never flagged as replaying', async () => {
    const hub = createHub({ secret: 's'.repeat(40), bcryptCost: 4, ratePerMinute: 100_000, adminToken: 'admin-token-123' });
    const f = ((i: RequestInfo | URL, init?: RequestInit) => hub.fetch(new Request(i, init))) as typeof fetch;
    const store = new MemoryStore();
    const a = await Mesh2Play.create({ hubUrl: 'http://hub', fetch: f, store });
    await a.register('tabs@test.dev', 'a-good-password');
    const b = await Mesh2Play.create({ hubUrl: 'http://hub', fetch: f, store }); // second tab, same storage
    await a.record(1, { move: 1 });
    await expect(b.record(1, { move: 2 })).rejects.toThrow(/another tab/); // one tab plays offline at a time
    await a.record(2, { move: 3 });
    expect((await a.sync())?.accepted).toBe(true);
    expect(await b.sync()).toBeNull(); // b reads the log again: already synced, nothing stale is sent
    const flags = (await (await f('http://hub/v1/admin/flags', { headers: { 'x-admin-token': 'admin-token-123' } })).json()) as { flags: unknown[] };
    expect(flags.flags).toEqual([]);
  });

  it('what is recorded while a sync is on its way, or without waiting for the one before, is not lost', async () => {
    const hub = createHub({ secret: 's'.repeat(40), bcryptCost: 4, ratePerMinute: 100_000 });
    const f = ((i: RequestInfo | URL, init?: RequestInit) => hub.fetch(new Request(i, init))) as typeof fetch;
    const g = await Mesh2Play.create({ hubUrl: 'http://hub', fetch: f, store: new MemoryStore() });
    await g.register('busy@test.dev', 'a-good-password');
    await Promise.all([1, 2, 3, 4, 5].map((t) => g.record(t, { t })));
    expect(g.attempts().length).toBe(5);
    const [r] = await Promise.all([g.sync(), g.record(6, { t: 6 })]);
    expect(r?.accepted).toBe(true);
    expect(g.attempts().toJSON().entries.map((e) => e.tick)).toEqual([6]);
    expect((await g.sync())?.accepted).toBe(true);
  });

  it('a closed tab frees the offline log after 15 s', async () => {
    const store = new MemoryStore();
    const a = await Mesh2Play.create({ store }), b = await Mesh2Play.create({ store });
    await a.record(1, { x: 1 });
    await expect(b.record(2, { x: 2 })).rejects.toThrow();
    const now = Date.now();
    const spy = (globalThis.Date as unknown as { now: () => number });
    const real = spy.now;
    spy.now = () => now + 16_000; // tab a was closed
    try {
      await b.record(2, { x: 2 });
      expect(b.attempts().length).toBe(2); // continues a's log, does not fork it
    } finally {
      spy.now = real;
    }
  });
});

describe('a clock set back', () => {
  it('does not keep the offline log locked for as long as the clock moved', async () => {
    const store = new MemoryStore();
    const a = await Mesh2Play.create({ store });
    await a.record(1, { x: 1 }); // lock written until now + 15 s
    const spy = globalThis.Date as unknown as { now: () => number };
    const real = spy.now, now = real();
    spy.now = () => now - 3_600_000; // the player set the clock back an hour, and reloaded
    try {
      const b = await Mesh2Play.create({ store });
      await b.record(2, { x: 2 });
      expect(b.attempts().length).toBe(2);
    } finally {
      spy.now = real;
    }
  });
});

describe('honest players are never taken for cheaters', () => {
  const setup = () => {
    const hub = createHub({ secret: 's'.repeat(40), bcryptCost: 4, ratePerMinute: 100_000, adminToken: 'admin-token-123' });
    const f = ((i: RequestInfo | URL, init?: RequestInit) => hub.fetch(new Request(i, init))) as typeof fetch;
    const flags = async () => ((await (await f('http://hub/v1/admin/flags', { headers: { 'x-admin-token': 'admin-token-123' } })).json()) as { flags: unknown[] }).flags;
    return { f, flags };
  };

  it('clearing browser data, a second device, and a lost sync answer flag nobody', async () => {
    const { f, flags } = setup();
    const g = await Mesh2Play.create({ hubUrl: 'http://hub', fetch: f, store: new MemoryStore() });
    await g.register('honest@test.dev', 'a-good-password');
    await g.record(1, { a: 1 });
    expect((await g.sync())?.accepted).toBe(true);
    // Cleared data: a fresh store logs in and plays offline again.
    const cleared = await Mesh2Play.create({ hubUrl: 'http://hub', fetch: f, store: new MemoryStore() });
    await cleared.login('honest@test.dev', 'a-good-password');
    await cleared.record(1, { a: 2 });
    expect((await cleared.sync())?.accepted).toBe(true);
    // The answer to a sync is lost; the player plays on and syncs again.
    let lose = true;
    const flaky = (async (i: RequestInfo | URL, init?: RequestInit) => {
      const r = await f(i, init);
      if (lose && String(i).includes('/offline/sync')) { lose = false; throw new TypeError('fetch failed'); }
      return r;
    }) as typeof fetch;
    const phone = await Mesh2Play.create({ hubUrl: 'http://hub', fetch: flaky, store: new MemoryStore() });
    await phone.login('honest@test.dev', 'a-good-password');
    await phone.record(1, { b: 1 });
    await expect(phone.sync()).rejects.toThrow();
    await phone.record(2, { b: 2 });
    expect((await phone.sync())?.accepted).toBe(true);
    expect(await flags()).toEqual([]);
  });

  it('clearing browser data again and again never locks the player out', async () => {
    const { f } = setup();
    const first = await Mesh2Play.create({ hubUrl: 'http://hub', fetch: f, store: new MemoryStore() });
    await first.register('clears@test.dev', 'a-good-password');
    for (let i = 0; i < 8; i++) {
      const g = await Mesh2Play.create({ hubUrl: 'http://hub', fetch: f, store: new MemoryStore() });
      const acc = await g.login('clears@test.dev', 'a-good-password'); // used to fail with too_many_keys on the 6th
      expect(acc.keys).toContain((await g.deviceKey()).publicKey);
      expect(acc.keys.length).toBeLessThanOrEqual(5);
    }
  });
});

describe('a banned account', () => {
  it('is remembered on the device: it reads why and appeals, signed out, until it is let in again; another device cannot', async () => {
    const hub = createHub({ secret: 's'.repeat(40), adminToken: 'admin-token-123', bcryptCost: 4 });
    const fetch = ((i: RequestInfo | URL, init?: RequestInit) => hub.fetch(new Request(i, init))) as typeof globalThis.fetch;
    const admin = new HubClient({ url: 'http://hub', fetch }), store = new MemoryStore();
    const g = await Mesh2Play.create({ hubUrl: 'http://hub', fetch, store }), acc = await g.register('ban@test.dev', 'a-good-password');
    expect([g.banned, await g.verdicts()]).toEqual([null, []]);
    const { verdict } = await admin.adminVerdict('admin-token-123', { account: acc.id, kind: 'cheating', reason: 'Speed', until: 0 });
    await g.logout();
    // Signing in says which account it is; so does a session kept.
    await expect(g.login('ban@test.dev', 'a-good-password')).rejects.toMatchObject({ code: 'banned' });
    expect([g.account, g.banned]).toEqual([null, acc.id]);
    expect((await g.verdicts()).map((v) => v.reason)).toEqual(['Speed']);
    expect((await g.verdicts({ verdict: verdict!.id, text: 'Lag' }))[0]!.appeal?.text).toBe('Lag');
    const other = await Mesh2Play.create({ hubUrl: 'http://hub', fetch });
    await other.login('ban@test.dev', 'a-good-password').catch(() => {});
    expect([other.banned, await other.verdicts()]).toEqual([acc.id, []]);
    await admin.adminAppeal('admin-token-123', verdict!.id, false);
    await g.login('ban@test.dev', 'a-good-password');
    expect([g.banned, (await g.verdicts())[0]!.status]).toEqual([null, 'overturned']);
  });
});

describe('needsUpdate', () => {
  it('compares versions as a player expects', () => {
    expect(needsUpdate('1.4.0', '1.10.0')).toBe(true);
    expect(needsUpdate('1.10.0', '1.4.0')).toBe(false);
    expect(needsUpdate('1.4', '1.4.0')).toBe(false);
    expect(needsUpdate('1.4.0-beta.2', '1.4.0')).toBe(true);
    expect(needsUpdate('1.4.0', '1.4.0-beta.2')).toBe(false);
    expect(needsUpdate('2026.11.27', '2026.12.1')).toBe(true);
    expect(needsUpdate('9.9.9', '')).toBe(false);
  });
});

describe('review: offline loot after recorded actions', () => {
  it('opening a chest offline after a fight at tick 500 works', async () => {
    const { Mesh2Play } = await import('../src');
    const mem = new Map<string, string>();
    const store = { get: (k: string) => mem.get(k) ?? null, set: (k: string, v: string) => void mem.set(k, v), remove: (k: string) => void mem.delete(k) };
    const g = await Mesh2Play.create({ store });
    await g.record(500, { attack: 'wolf' });
    const rng = await g.loot('chest:1');
    expect(rng.int(1, 6)).toBeGreaterThanOrEqual(1);
    await g.record(501, { attack: 'wolf' });
  });
});

describe('Mesh2Play with a Web Storage that throws', () => {
  it('a full or disabled localStorage does not fail the login (the game just forgets on reload)', async () => {
    const broken = { getItem: () => { throw new Error('SecurityError'); }, setItem: () => { throw new Error('QuotaExceededError'); }, removeItem: () => { throw new Error('nope'); } };
    const g = await Mesh2Play.create({ hubUrl: 'http://hub', fetch: hubFetch(), store: broken });
    const acc = await g.register('quota@test.dev', 'a-good-password');
    expect(acc.keys).toHaveLength(1);
    expect(g.account?.id).toBe(acc.id);
  });
});
