// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Differential test: the same random operations go to the Node hub and to
 * the PHP hub (M2P_PHP_HUB), and every answer must match once ids and
 * timestamps are normalised. Any difference is a coherence bug.
 *
 *   M2P_PHP_HUB=http://127.0.0.1:8789 npx vitest run packages/hub/test/differential.test.ts
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '@mesh2play/core';
import { HubClient, HubError } from '@mesh2play/hub';
import { createHub } from '@mesh2play/hub/server';
import { generateKeyPair, receiptId, signBatch, signReceipt, type Receipt } from '@mesh2play/proof';

const PHP = process.env.M2P_PHP_HUB;
const ADMIN = process.env.M2P_PHP_ADMIN ?? 'admin-token-123';
const SEEDS = Number(process.env.M2P_DIFF_SEEDS ?? 12);
const OPS = Number(process.env.M2P_DIFF_OPS ?? 40);

type Res = { s: number; b?: unknown; e?: string };
type U = { c: HubClient; id: string; k: { secretKey: string; publicKey: string } };
interface Side {
  name: string;
  client: () => HubClient;
  users: U[];
  judges: U[];
  /** The ids of the receipts sent, in order: each hub's own (its accounts are others). */
  receipts: string[];
}

const nodeHub = () => {
  const hub = createHub({
    secret: 'd'.repeat(40), adminToken: ADMIN, bcryptCost: 4, ratePerMinute: 1e9, marketFeeBp: 0, committeeValuePerHour: 1000,
    catalog: [{ sku: 'chair', kind: 'furniture.chair', price: { currency: 'gold', amount: 50 } }, ...Array.from({ length: 50 }, (_, i) => ({ sku: `plot-${i + 1}`, kind: 'house.plot', price: { currency: 'gold', amount: 500 }, unique: true }))],
  });
  return () => new HubClient({ url: 'http://node', fetch: (i, init) => hub.fetch(new Request(i, init)) });
};

async function call(c: HubClient, method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<Res> {
  try {
    return { s: 200, b: await c.call(method, path, body, headers) };
  } catch (e) {
    if (e instanceof HubError) return { s: e.status, e: e.code };
    throw e;
  }
}

/** Replaces hub-specific values (ids, hashes, times, seeds) by stable placeholders. */
function normaliser() {
  const ids = new Map<string, string>();
  const walk = (v: unknown, key = '', parent = ''): unknown => {
    if (Array.isArray(v)) {
      const out = v.map((x) => walk(x));
      // Friends are ordered by account id, and ids differ between hubs: compare as sets.
      if (key === 'friends') out.sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
      // (So are those with the same score on a leaderboard.)
      const score = (x: unknown) => (x as { score?: number } | null)?.score;
      if (key === 'entries' && typeof score(out[0]) === 'number') out.sort((a, b) => score(b)! - score(a)! || (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
      return out;
    }
    // (And the place of whoever asks among those: any of the tie's.)
    const l = v as { entries?: { score: number }[]; mine?: { score: number; place: number } } | null;
    if (l && typeof l === 'object' && l.mine && Array.isArray(l.entries)) {
      const first = 1 + l.entries.filter((e) => e.score > l.mine!.score).length, tied = l.entries.filter((e) => e.score === l.mine!.score).length;
      if (l.mine.place > first && l.mine.place < first + tied) v = { ...l, mine: { ...l.mine, place: first } };
    }
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, walk(x, k, key)]));
    if (['created', 'expires', 'at', 'time', 'now', 'since', 'until'].includes(key) && typeof v === 'number') return 'T';
    if (['id', 'cursor', 'seq'].includes(key) && typeof v === 'number') return 'N'; // message ids, ledger lines: each hub counts its own
    if (['seed', 'token', 'url', 'root'].includes(key)) return key.toUpperCase();
    if (parent === 'entitlements' && typeof v === 'number') return 'T'; // expiry times
    if (typeof v === 'string' && (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v) || /^([0-9a-f]{32}){1,2}$/.test(v) || /^(iap|order|shop)[-:]/.test(v) || /^((match|party):)?[0-9a-f]{16}$/.test(v))) {
      if (!ids.has(v)) ids.set(v, `#${ids.size}`);
      return ids.get(v);
    }
    if (typeof v === 'string') return v.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (m) => {
      if (!ids.has(m)) ids.set(m, `#${ids.size}`);
      return ids.get(m)!;
    });
    return v;
  };
  return walk;
}

describe.skipIf(!PHP)('Node and PHP hubs answer identically', () => {
  it(`${SEEDS} random scenarios × ${OPS} operations`, async () => {
    const diffs: string[] = [];
    const run = Date.now().toString(36);
    for (let seed = 1; seed <= SEEDS; seed++) {
      const sides: Side[] = [
        { name: 'node', client: nodeHub(), users: [], judges: [], receipts: [] },
        { name: 'php', client: () => new HubClient({ url: PHP! }), users: [], judges: [], receipts: [] },
      ];
      for (const s of sides) {
        const mk = async (n: string): Promise<U> => {
          const c = s.client();
          const r = await c.register(`diff-${run}-${seed}-${n}@test.dev`, 'a-good-password-123');
          const k = generateKeyPair();
          await c.registerKey(k.secretKey, k.publicKey);
          return { c, id: r.account.id, k };
        };
        s.users = [await mk('a'), await mk('b'), await mk('c')];
        s.judges = [await mk('j1'), await mk('j2'), await mk('j3')];
        for (const j of s.judges) await call(j.c, 'POST', '/admin/trust', { key: j.k.publicKey, trusted: true }, { 'x-admin-token': ADMIN });
      }
      // The PHP database outlives a seed (and a run), the Node hub does not: a unique plot bought
      // earlier is sold there and not here. Start both from the same shop.
      const phpShop = (await call(sides[1]!.users[0]!.c, 'GET', '/shop')).b as { entries: { sku: string; available: boolean }[] };
      for (const sku of ['plot-2', 'plot-3']) {
        if (phpShop.entries.find((e) => e.sku === sku)?.available !== false) continue;
        const c = sides[0]!.client();
        const r = await c.register(`diff-${run}-${seed}-${sku}@test.dev`, 'a-good-password-123');
        await call(c, 'POST', '/admin/grant', { accountId: r.account.id, grant: { add: { gold: 500 } } }, { 'x-admin-token': ADMIN });
        await call(c, 'POST', '/shop/buy', { sku });
      }
      const norm = sides.map(() => normaliser());
      const rng = new Rng(seed);
      const pick = <T>(xs: readonly T[]) => xs[rng.int(0, xs.length - 1)]!;
      const uid = (n: number) => `it.${run}.${seed}.${n}`;
      let uidN = 0, tick = 0;
      const amount = () => pick([0, 1, 7, 50, 500, -5, 1.5, 1e12, 1e12 + 1, 2 ** 53, 'x']);
      const currency = () => pick(['gold', 'gems', 'Gold', 'g'.repeat(40), 'shop']);
      const known: string[] = [];
      const grantData = () => {
        const d: Record<string, unknown> = {};
        if (rng.chance(7000)) d.add = { [currency()]: amount() };
        if (rng.chance(5000)) {
          const n = rng.int(1, 3);
          d.items = Array.from({ length: n }, () => {
            const u = rng.chance(1500) ? pick(['shop:chair', 'order:x', 'admin:y', 'bad uid!']) : known.length && rng.chance(2500) ? pick(known) /* dropped, and picked up */ : uid(uidN++);
            known.push(u);
            return { uid: u, kind: pick(['weapon.sword', 'house.base', 'furniture.chair', 'Bad Kind']), attrs: pick([{}, { dmg: 7 }, { lvl: 2.5 }, { tiny: 1e-7, big: 1e20 }, { name: 'é😀\u2028' }]) };
          });
        }
        if (rng.chance(2500)) d.entitle = { [pick(['vip', 'founder'])]: pick([0, 1, 30, 36500, 36501, -1]) };
        return d;
      };
      // Every operation is described by a function of the side, so both hubs get exactly the same thing.
      const ops: { name: string; run: (s: Side) => Promise<Res> }[] = [];
      for (let i = 0; i < OPS; i++) {
        const who = rng.int(0, 2), other = (who + rng.int(1, 2)) % 3;
        const kind = rng.int(0, 28);
        if (kind <= 2) {
          const k = pick(['grant', 'grant', 'consume', 'modify', 'transact']);
          const data = k === 'grant' ? grantData()
            : k === 'consume' ? { remove: { [currency()]: amount() }, items: known.length ? [pick(known)] : [] }
            : k === 'modify' ? { items: [{ uid: known.length ? pick(known) : 'none', attrs: pick([{ lvl: 3 }, { dmg: null }, { x: 'y' }]) }] }
            : { remove: { gold: pick([1, 10, 100]) }, destroy: known.length && rng.chance(5000) ? [pick(known)] : [], ...grantData() };
          const t = ++tick;
          ops.push({ name: `receipt ${k} for ${who} ${JSON.stringify(data)}`, run: async (s) => {
            const r: Receipt[] = [{ kind: k, player: s.users[who]!.id, data, sector: seed, tick: t, checkpoint: `c${t}`, value: 1 }];
            const j = s.judges;
            const res = await call(j[0]!.c, 'POST', '/receipts/batch', { receipts: r, members: j.map((x) => x.k.publicKey), signatures: j.map((x) => signBatch(x.k.secretKey, x.k.publicKey, r)) });
            s.receipts.push(receiptId(r[0]!));
            return res;
          } });
        } else if (kind === 3) {
          const g = grantData();
          ops.push({ name: `adminGrant ${who} ${JSON.stringify(g)}`, run: (s) => call(s.users[0]!.c, 'POST', '/admin/grant', { accountId: s.users[who]!.id, grant: g }, { 'x-admin-token': ADMIN }) });
        } else if (kind === 4) {
          const sku = pick(['chair', 'plot-2', 'plot-3', 'nope']); // plot-1 belongs to the concurrency storms
          ops.push({ name: `buy ${sku} by ${who}`, run: (s) => call(s.users[who]!.c, 'POST', '/shop/buy', { sku }) });
        } else if (kind === 5) {
          const give = { items: known.length && rng.chance(6000) ? [pick(known)] : [], currency: rng.chance(5000) ? { [currency()]: amount() } : {} };
          const get = { currency: rng.chance(5000) ? { gold: pick([1, 5, 1000]) } : {} };
          ops.push({ name: `offerTrade ${who}→${other} ${JSON.stringify({ give, get })}`, run: (s) => call(s.users[who]!.c, 'POST', '/trades', { to: s.users[other]!.id, give, get }) });
        } else if (kind === 6) {
          const act = pick(['accept', 'cancel']);
          ops.push({ name: `${act} latest trade by ${who}`, run: async (s) => {
            const list = (await call(s.users[who]!.c, 'GET', '/trades')).b as { trades: { id: string; status: string }[] } | undefined;
            const t = list?.trades.filter((x) => x.status === 'open').at(-1);
            return t ? call(s.users[who]!.c, 'POST', `/trades/${t.id}/${act}`, {}) : { s: 0 };
          } });
        } else if (kind === 7) {
          const u = known.length ? pick(known) : 'none';
          const price = { currency: currency(), amount: amount() };
          ops.push({ name: `sell ${u} by ${who} ${JSON.stringify(price)}`, run: (s) => call(s.users[who]!.c, 'POST', '/market', { uid: u, price }) });
        } else if (kind === 8) {
          const act = pick(['buy', 'cancel']);
          ops.push({ name: `${act} first listing by ${who}`, run: async (s) => {
            const mine = new Set(s.users.map((u) => u.id)); // the PHP database also holds listings from earlier runs
            // Every page: listings left open by earlier runs fill the first ones on a long-lived database.
            let l: { id: string; seller: string } | undefined, after = '';
            for (let page = 0; page < 100 && !l; page++) {
              const r = (await call(s.users[who]!.c, 'GET', `/market?limit=200${after ? `&after=${after}` : ''}`)).b as { listings: { id: string; seller: string }[]; next: string | null } | undefined;
              l = r?.listings.find((x) => mine.has(x.seller));
              if (!r?.next) break;
              after = r.next;
            }
            return l ? call(s.users[who]!.c, 'POST', `/market/${l.id}/${act}`, {}) : { s: 0 };
          } });
        } else if (kind === 9 && known.length) {
          const container = pick(known);
          const entries = Array.from({ length: rng.int(0, 2) }, () => ({ uid: pick(known), slot: pick([undefined, 'a', 'Bad Slot']), x: pick([0, 1.5, -3, 1e9]), rot: pick([undefined, 90, 400]) }));
          ops.push({ name: `setContents ${container} by ${who} ${JSON.stringify(entries)}`, run: async (s) => {
            const cur = (await call(s.users[who]!.c, 'GET', `/assets/${encodeURIComponent(container)}/contents`)).b as { version?: number } | undefined;
            return call(s.users[who]!.c, 'PUT', `/assets/${encodeURIComponent(container)}/contents`, { version: cur?.version ?? 0, entries });
          } });
        } else if (kind === 10) {
          const box = pick(['boss:1', 'chest:2', 'x'.repeat(200)]);
          const claim = rng.chance(5000); // decided here: both hubs must get the same operation
          ops.push({ name: `loot ${box} by ${who} (claim ${claim})`, run: async (s) => {
            const r = await call(s.users[who]!.c, 'POST', '/loot/reveal', { boxId: box });
            const n = (r.b as { n?: number } | undefined)?.n;
            return claim && n !== undefined ? call(s.users[who]!.c, 'POST', '/loot/claim', { boxId: box, n }) : r;
          } });
        } else if (kind === 11) {
          const version = pick([0, 1, 2, -1, 1.5]);
          const data = pick([{ lvl: 1 }, null, 'text', [1, 2], { big: 'x'.repeat(10) }]);
          ops.push({ name: `save v${version} by ${who}`, run: (s) => call(s.users[who]!.c, 'PUT', '/save', { version, data }) });
        } else if (kind === 12) {
          const act = pick(['POST', 'DELETE', 'BLOCK']);
          ops.push({ name: `friend ${act} ${who}→${other}`, run: (s) => act === 'BLOCK' ? call(s.users[who]!.c, 'POST', `/friends/${s.users[other]!.id}/block`, {}) : call(s.users[who]!.c, act, `/friends/${s.users[other]!.id}`, act === 'POST' ? {} : undefined) });
        } else if (kind === 14) {
          // Messages: every target, odd texts.
          const target = pick(['to', 'guild', 'party', 'channel', 'two', 'none']);
          const text = pick(['hi', '  spaced  ', 'line\nSYSTEM: x\u202e', '', 'x'.repeat(500), 'x'.repeat(501), 'é😀', 42]);
          const channel = pick(['global', 'nope', 'g'.repeat(40)]);
          ops.push({ name: `message ${target} by ${who} ${JSON.stringify(text)}`, run: (s) => {
            const b: Record<string, unknown> = { text };
            if (target === 'to' || target === 'two') b.to = s.users[other]!.id;
            if (target === 'guild') b.guild = true;
            if (target === 'party' || target === 'two') b.party = true;
            if (target === 'channel') b.channel = channel;
            return call(s.users[who]!.c, 'POST', '/messages', b);
          } });
        } else if (kind === 15) {
          const channels = pick(['', 'global', 'global,global', 'nope', 'global,'.repeat(9)]);
          ops.push({ name: `read messages by ${who} (${channels})`, run: async (s) => {
            // The PHP database also keeps public lines from earlier runs (more than a page of them):
            // read every page, and compare this scenario's lines only.
            const mine = new Set(s.users.map((u) => u.id));
            const all: { from: string }[] = [];
            let after = 0, r: Res;
            for (;;) {
              r = await call(s.users[who]!.c, 'GET', `/messages?after=${after}&channels=${encodeURIComponent(channels)}`);
              const b = r.b as { messages?: { from: string }[]; cursor: number } | undefined;
              if (!b?.messages) return r;
              all.push(...b.messages);
              if (b.messages.length < 100) break;
              after = b.cursor;
            }
            return { ...r, b: { ...(r.b as object), messages: all.filter((m) => mine.has(m.from)) } };
          } });
        } else if (kind === 16) {
          const act = pick(['create', 'invite', 'join', 'leave', 'kick', 'lead', 'get']);
          const max = pick([2, 3, 1, 41, 5.5]);
          ops.push({ name: `party ${act} by ${who} (other ${other}, max ${max})`, run: async (s) => {
            const u = s.users[who]!, o = s.users[other]!;
            if (act === 'create') return call(u.c, 'POST', '/party', { max });
            if (act === 'invite') return call(u.c, 'POST', '/party/invite', { to: o.id });
            if (act === 'join') {
              const inv = ((await call(u.c, 'GET', '/party')).b as { invites: { party: string }[] }).invites;
              return inv.length ? call(u.c, 'POST', '/party/join', { id: inv.at(-1)!.party }) : call(u.c, 'POST', '/party/join', { id: 'none' });
            }
            if (act === 'leave') return call(u.c, 'POST', '/party/leave', {});
            if (act === 'kick') return call(u.c, 'POST', '/party/kick', { member: o.id });
            if (act === 'lead') return call(u.c, 'POST', '/party/lead', { member: o.id });
            return call(u.c, 'GET', '/party');
          } });
        } else if (kind === 17) {
          const q = `diff-${run}-${seed}`;
          const act = pick(['queue', 'queue', 'party', 'status', 'cancel']);
          const size = pick([2, 3, 1, 101]), skill = pick([0, 50, 1000, -1, 2.5]);
          const least = pick([{}, {}, { min: 1, waitSeconds: 0 }, { min: 2, waitSeconds: 0 }, { min: 2 }, { min: 4, waitSeconds: 601 }]);
          ops.push({ name: `match ${act} by ${who} (size ${size}, skill ${skill}, ${JSON.stringify(least)})`, run: (s) => {
            const c = s.users[who]!.c;
            if (act === 'status') return call(c, 'GET', '/match');
            if (act === 'cancel') return call(c, 'DELETE', '/match');
            return call(c, 'POST', '/match', { queue: q, size, skill, ...least, ...(act === 'party' ? { party: true } : {}) });
          } });
        } else if (kind === 18) {
          const own = rng.chance(6000);
          const key = pick(['a', 'A', 'chunk:0:0', 'bad key!']);
          const version = pick([0, 1, 2, -1]);
          const data = pick([{ walls: 4 }, null, [1, 2], 'x'.repeat(70_000)]);
          const byJudge = rng.chance(5000); // decided here: both hubs must get the same operation
          ops.push({ name: `shared put ${own ? 'own' : 'town'} ${key} v${version} by ${byJudge ? 'a judge' : who}`, run: (s) => {
            const space = own ? `player:${s.users[who]!.id}` : `town-${run}-${seed}`;
            // Town writes from a judge (standing) succeed; from a player they are refused.
            const writer = !own && byJudge ? s.judges[0]! : s.users[who]!;
            return call(writer.c, 'PUT', `/shared/${space}/${encodeURIComponent(key).replace(/%3A/g, ':')}`, { version, data });
          } });
        } else if (kind === 19) {
          const limit = pick([1, 3, 100, 0]); // (drawn once: the same for both)
          ops.push({ name: `shared list town by ${who}`, run: (s) => call(s.users[who]!.c, 'GET', `/shared/town-${run}-${seed}?after=&limit=${limit}`) });
        } else if (kind === 20) {
          // Names are unique on the whole hub (and the PHP database outlives a run): a per-run suffix.
          const name = `${pick(['Ana', 'ANA', 'José', 'Jose', 'Zoë', 'Σσ', 'bad!', '  x'])}${run.slice(-5)}${seed}`;
          ops.push({ name: `character create ${name} by ${who}`, run: (s) => call(s.users[who]!.c, 'POST', '/characters', { name }) });
        } else if (kind === 21) {
          const nth = rng.int(0, 2);
          const act = pick(['rename', 'delete', 'save', 'load']);
          const name = `${pick(['Ana', 'ana', 'Bo', 'Bob'])}${run.slice(-5)}${seed}`;
          const version = pick([0, 1, 2]);
          ops.push({ name: `character ${act} #${nth} of ${who}`, run: async (s) => {
            const u = s.users[who]!;
            const list = (await u.c.characters()).characters;
            const id = list[nth]?.id ?? 'none';
            return act === 'rename' ? call(u.c, 'POST', `/characters/${id}/rename`, { name })
              : act === 'delete' ? call(u.c, 'DELETE', `/characters/${id}`)
              : act === 'save' ? call(u.c, 'PUT', `/characters/${id}/save`, { version, data: { lvl: version } })
              : call(u.c, 'GET', `/characters/${id}/save`);
          } });
        } else if (kind === 22) {
          // A score, on a board where the best counts.
          const score = pick([0, 5, 40, 900, 1.5]), t = ++tick;
          ops.push({ name: `score ${score} for ${who}`, run: async (s) => {
            const r: Receipt[] = [{ kind: 'score', player: s.users[who]!.id, data: { board: `diff-${run}-${seed}`, score }, sector: seed, tick: t, checkpoint: `c${t}`, value: 1 }];
            s.receipts.push(receiptId(r[0]!));
            await call(s.judges[0]!.c, 'POST', '/receipts/batch', { receipts: r, members: s.judges.map((x) => x.k.publicKey), signatures: s.judges.map((x) => signBatch(x.k.secretKey, x.k.publicKey, r)) });
            return call(s.users[who]!.c, 'GET', `/leaderboards/diff-${run}-${seed}`);
          } });
        } else if (kind === 23) {
          // Loot given by the other two (a committee): on hold for a minute.
          const data = pick([{ add: { gold: 60 } }, { add: { gold: 7 }, items: [{ uid: uid(uidN), kind: 'weapon.bow' }] }]), t = ++tick;
          if ('items' in data) known.push(uid(uidN++));
          ops.push({ name: `loot for ${who} ${JSON.stringify(data)}`, run: async (s) => {
            const r: Receipt = { kind: 'grant', player: s.users[who]!.id, data, sector: -1, tick: t, checkpoint: `loot-${run}-${seed}-${t}`, value: 0 };
            const by = s.users.filter((_, x) => x !== who);
            s.receipts.push(receiptId(r));
            return call(s.users[who]!.c, 'POST', '/receipts', { receipts: [{ receipt: r, members: by.map((x) => x.k.publicKey), signatures: by.map((x) => signReceipt(x.k.secretKey, x.k.publicKey, r)) }] });
          } });
        } else if (kind === 24 || kind === 25) {
          // Some receipts undone, or all of one player's; often only to see what it would do.
          const at = Array.from({ length: rng.int(1, 4) }, () => rng.int(0, 200)), preview = rng.chance(4000), take = pick([undefined, true, false]), all = rng.chance(2000);
          ops.push({ name: `undo ${all ? `all of ${who}` : at.join()}${preview ? ' (preview)' : ''}${take ? ' (sold too)' : ''}`, run: async (s) => {
            const ids = [...new Set(at.filter(() => s.receipts.length > 0).map((x) => s.receipts[x % s.receipts.length]!))];
            const what = all ? { account: s.users[who]!.id, since: 0 } : { receipts: ids };
            return call(s.users[who]!.c, 'POST', '/admin/undo', { ...what, preview, ...(take === undefined ? {} : { take }) }, { 'x-admin-token': ADMIN });
          } });
        } else if (kind === 26) {
          // Given back, whether undone or not.
          const at = Array.from({ length: rng.int(1, 6) }, () => rng.int(0, 200));
          ops.push({ name: `restore ${at.join()}`, run: async (s) => {
            const ids = [...new Set(at.filter(() => s.receipts.length > 0).map((x) => s.receipts[x % s.receipts.length]!))];
            return call(s.users[who]!.c, 'POST', '/admin/restore', { receipts: ids }, { 'x-admin-token': ADMIN });
          } });
        } else if (kind === 27) {
          // Said of another, by a player or by an account with standing; and now and then judged.
          const by = rng.chance(5000), what = pick(['agree', 'fault', 'cheating', 'cheating', 'abuse', 'dissent']), detail = pick([undefined, '', ' \u200b ', 'too  fast\n', 'ñ'.repeat(501)]), key = what === 'agree' || rng.chance(5000), judged = rng.chance(5000);
          const undo = pick([undefined, { since: 0 }, 'some']), verdict = pick(['cheating', 'cheating', 'abuse', 'clean']);
          ops.push({ name: `report ${what} of ${other} by ${by ? 'a judge' : who}${judged ? `, judged: ${verdict} ${JSON.stringify(undo)}` : ''}`, run: async (s) => {
            const u = s.users[other]!, admin = { 'x-admin-token': ADMIN };
            const said = await call((by ? s.judges[0]! : s.users[who]!).c, 'POST', '/reports', { player: key ? u.k.publicKey : u.id, kind: what, ...(detail === undefined ? {} : { detail }) });
            const open = ((await call(u.c, 'GET', '/admin/reports', undefined, admin)).b as { accounts: { account: string }[] }).accounts.filter((x) => x.account === u.id);
            const v = judged ? await call(u.c, 'POST', '/admin/verdict', { account: u.id, kind: verdict, reason: ' seen ', ...(undo && verdict !== 'clean' ? { undo: undo === 'some' ? { receipts: s.receipts.slice(-3) } : undo } : {}) }, admin) : null;
            return { s: 200, b: { said, open, v } };
          } });
        } else if (kind === 28) {
          // The last verdict about a player, appealed or not, answered.
          const appeal = rng.chance(6000), upheld = rng.chance(3000);
          ops.push({ name: `verdict on ${who} ${appeal ? 'appealed, ' : ''}${upheld ? 'upheld' : 'overturned'}`, run: async (s) => {
            const u = s.users[who]!, admin = { 'x-admin-token': ADMIN }, last = ((await call(u.c, 'GET', `/admin/verdicts?account=${u.id}`, undefined, admin)).b as { verdicts: { id: string }[] }).verdicts[0];
            if (!last) return { s: 0 };
            const asked = appeal ? await u.c.verdicts(u.k, { verdict: last.id, text: ' I did not ' }).catch((e: HubError) => e.code) : null;
            return { s: 200, b: { asked, answer: await call(u.c, 'POST', '/admin/appeal', { verdict: last.id, upheld }, admin) } };
          } });
        } else {
          ops.push({ name: `transact via receipt by ${who}`, run: async (s) => call(s.users[who]!.c, 'GET', '/assets') });
        }
      }
      // Snapshot calls for comparing whole state.
      const state = async (s: Side) => Promise.all(s.users.map(async (u) => [await call(u.c, 'GET', '/assets'), await call(u.c, 'GET', '/trades'), await call(u.c, 'GET', '/friends'), await call(u.c, 'GET', '/save'), await call(u.c, 'GET', '/party'), await call(u.c, 'GET', '/match'), await call(u.c, 'GET', '/messages'), await call(u.c, 'GET', '/characters'), await call(u.c, 'GET', '/ledger?limit=500'), await call(u.c, 'GET', `/leaderboards/diff-${run}-${seed}`), await call(u.c, 'GET', `/nodes/${u.k.publicKey}`), await u.c.verdicts(u.k)]));
      for (const op of ops) {
        const out = [] as unknown[];
        for (const [i, s] of sides.entries()) out.push(norm[i]!(await op.run(s)));
        if (JSON.stringify(out[0]) !== JSON.stringify(out[1])) diffs.push(`seed ${seed} · ${op.name}\n  node ${JSON.stringify(out[0])}\n  php  ${JSON.stringify(out[1])}`);
      }
      const st = [] as unknown[];
      for (const [i, s] of sides.entries()) st.push(norm[i]!(await state(s)));
      if (JSON.stringify(st[0]) !== JSON.stringify(st[1])) diffs.push(`seed ${seed} · final state\n  node ${JSON.stringify(st[0])}\n  php  ${JSON.stringify(st[1])}`);
    }
    if (diffs.length) console.log(`${diffs.length} differences\n\n${diffs.slice(0, 15).join('\n\n')}`);
    expect(diffs).toEqual([]);
  }, 600_000);

  // (A setting withdrawn goes on for a minute: run again sooner on the same PHP hub, those of the run before still fill its limit.)
  it('publications: the same are taken, refused and shown', async () => {
    const run = Date.now().toString(36), T = { 'x-admin-token': ADMIN };
    const sides = [nodeHub()(), new HubClient({ url: PHP! })];
    for (const [i, c] of sides.entries()) await c.register(`pub-${run}-${i}@test.dev`, 'a-good-password-123');
    const start = Date.now(), diffs: string[] = [];
    // Each hub takes them at its own moment: what is not a time given (minutes away) is "now".
    const norm = (v: unknown): unknown =>
      Array.isArray(v) ? v.map(norm) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, (k === 'from' || k === 'until') && typeof x === 'number' && (x - start) % 600_000 ? 'now' : norm(x)])) : v;
    for (let seed = 1; seed <= SEEDS; seed++) {
      const rng = new Rng(1000 + seed), pick = <T>(xs: readonly T[]) => xs[rng.int(0, xs.length - 1)]!;
      const at = () => start + 600_000 * rng.int(-2, 12);
      const text = () => pick<unknown>(['Hello', ' two  spaces ', 'a\r\nb\rc\n', '\u202eabc\u0000', '\n \n', '', 'é😀'.repeat(70), 'x'.repeat(201), 'x'.repeat(4001), { en: 'Hi', es: 'Hola ' }, { en: '' }, {}, { 'es-MX': 'x', b4d: 'y' }, ['x'], 5, null]);
      const maybe = (o: Record<string, unknown>, k: string, per: number, v: () => unknown) => void (rng.chance(per) && (o[k] = v()));
      for (let n = 0; n < OPS; n++) {
        const id = `d-${run}-${seed}-${pick(['a', 'b', 'c'])}`, k = rng.int(0, 9), type = pick(['news', 'event', 'config', 'notice']);
        const p: Record<string, unknown> = { id: rng.chance(300) ? pick(['', 'a b', 'x'.repeat(65), 7]) : id, type: rng.chance(200) ? 'other' : type };
        maybe(p, 'from', 4000, () => (rng.chance(500) ? pick([-1, 1.5, '5', null]) : at()));
        maybe(p, 'until', type === 'event' ? 9500 : 3000, at);
        maybe(p, 'title', 5000, text);
        maybe(p, 'body', 5000, text);
        maybe(p, 'content', type === 'config' ? 9500 : 3000, () => pick<unknown>([{ a: 1 }, { a: 0.1, b: [1e21, -0, 1e-7, []], 'c.d': {} }, {}, [], 'x', null, { big: 'y'.repeat(16_000) }]));
        maybe(p, 'audience', 3000, () => pick<unknown>([{}, { percent: 50 }, { percent: 33.3, languages: ['es', 'pt-BR'] }, { percent: -1 }, { roles: ['vip'] }, { tags: [] }, { tags: ['😀'.repeat(33)] }, { tags: ['😀'.repeat(32)] }, { devices: ['phone', 'phone'] }, { devices: ['tv'] }, { where: ['es'] }, []]));
        maybe(p, 'gift', 1500, () => pick<unknown>([{ add: { gold: 5 } }, { add: { gold: 0 } }, {}, { items: [{ kind: 'hat' }] }, { items: [{ kind: 'hat', uid: 'x' }] }, { entitle: { vip: 30 } }, [], { add: { Gold: 1 } }]));
        maybe(p, 'more', 200, () => 1);
        const op = k < 7 ? (c: HubClient) => call(c, 'POST', '/admin/publications', p, T) : k < 8 ? (c: HubClient) => call(c, 'DELETE', `/admin/publications/${id}`, undefined, T) : (c: HubClient) => call(c, 'POST', '/publications/claim', { id });
        const [a, b] = [await op(sides[0]!), await op(sides[1]!)].map((r) => JSON.stringify(norm(r)));
        if (a !== b) diffs.push(`seed ${seed} op ${n} ${k} ${JSON.stringify(p).slice(0, 300)}\n  node ${a!.slice(0, 300)}\n  php  ${b!.slice(0, 300)}`);
      }
      const seen = await Promise.all(sides.map(async (c) => {
        const mine = <X extends { id: string }>(l: X[]) => l.filter((x) => x.id.startsWith(`d-${run}-${seed}-`));
        return JSON.stringify(norm([mine((await c.publications()).list), mine((await c.adminPublications(ADMIN)).publications), (await c.claimedGifts()).ids.filter((x) => x.includes(`-${seed}-`)), (await c.assets()).balances]));
      }));
      if (seen[0] !== seen[1]) diffs.push(`seed ${seed} in the end\n  node ${seen[0]}\n  php  ${seen[1]}`);
      for (const x of ['a', 'b', 'c']) for (const c of sides) await call(c, 'DELETE', `/admin/publications/d-${run}-${seed}-${x}`, undefined, T);
    }
    expect(diffs.slice(0, 5).join('\n')).toBe('');
  }, 300_000);
});
