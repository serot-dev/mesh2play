// Mesh2Play — developed by Serot.Dev — MIT License
import { canonicalJson } from '@mesh2play/core';
import { AttemptChain, BeaconVerifier, MerkleTree, generateKeyPair, publicKeyOf, receiptId, signBatch, signReceipt, signValue, type KeyPair, type Receipt } from '@mesh2play/proof';
import { HubError, verifyBans, verifyPublications, verifyRevocation, verifySeat, type HubClient } from './client';
import { bannedBy } from './justice';
import { edgeHello } from './edges';
import { verifyDraw } from './witness';
import { hmacHex } from './payments';
import type { Publications, RoomEntry, RoomJoin, ShopEntry, WitnessDraw } from './types';

/** Result of one conformance check. */
export interface ConformanceResult {
  name: string;
  ok: boolean;
  error?: string;
}

/** Options for `runConformance`. */
export interface ConformanceOptions {
  /** Creates a fresh client pointing at the hub under test. */
  client: () => HubClient;
  /** Admin token configured on the hub (admin checks are skipped without it). */
  adminToken?: string;
  /** `auditAboveValue` configured on the hub (default 1000). */
  auditAboveValue?: number;
  /**
   * Optional edge hub sharing the secret: creates a client for it with the
   * given token. Enables the cross-hub edge-ticket check.
   */
  edgeClient?: (token: string) => HubClient;
  /**
   * The edge pulls revocations from the anchor hub with no delay (test setting:
   * `revocationPollMs: 0` / `revocation_poll_seconds => 0`). Enables the
   * "banned tickets stop working on edges at once" check.
   */
  edgeRevokes?: boolean;
  /** World ids configured on the hub (enables the worlds check). */
  worlds?: string[];
  /** Market fee configured on the hub, in basis points (default 0). */
  marketFeeBp?: number;
  /** Real-money store under test: a product id and the custom webhook secret (+ Stripe webhook secret if Stripe is configured). */
  store?: { product: string; webhookSecret: string; stripeWebhookSecret?: string };
  /**
   * The hub is configured with the test economy: `currencies: { crystals: { earnable: false, tradeable: false } }`,
   * `exchange: [{ from: 'silver', to: 'gold', give: 100, get: 1 }, { from: 'gold', to: 'silver', give: 1, get: 100 }]`,
   * `markets: { global: {}, desert: { currencies: ['sand'], feeBp: 1000, auctions: false }, fast: { bidStepBp: 1000, auctionMaxMs: 60000, noteMax: 0 } }`,
   * and an economy policy that refuses any action on an item whose kind starts with `cursed` (`cursed_item`).
   */
  money?: boolean;
  /** The hub has `lowerIsBetter: ['laps.*']`. */
  lowerBoards?: boolean;
  /** The hub has `sumBoards: ['kills.*']`. */
  sumBoards?: boolean;
  /** The hub's `guildMaxMembers` when it is small enough to fill in a test (e.g. 3). */
  guildCap?: number;
  /** The hub's `committeeValuePerHour` (`committee_value_per_hour`) when it is set: 1000 in the tests. */
  committeeCap?: number;
  /** The hub's `witnessedValuePerHour` (10 times `committeeCap`, say): checks what a witness it drew allows. */
  witnessedCap?: number;
  /** An edge hub the hub lists (`edges`), and its secret key: checks how it comes in, and what it watches. */
  edge?: { url: string; region?: string; secret: string };
  /** The hub's `committeeKeepDays`, in ms (short, 15 s or so: a check waits for a value to lapse). */
  committeeKeepMs?: number;
  /** The hub has `committeeBoards: ['race.*']`: checks what a committee may put on a leaderboard. */
  committeeBoards?: boolean;
  /** Google sign-in under test: the hub's client id, and a credential for it signed by a key that the hub trusts. */
  google?: { clientId: string; credential(claims: { sub: string; email?: string; email_verified?: boolean; aud?: string; exp?: number }): string };
  /** The hub has `committeeSpaces: ['sleep']` (and `guestAccounts` on, for the guest that may not sign). */
  committeeSpaces?: boolean;
  /**
   * The hub has guests on with this `perIpPerHour` (small, e.g. 4: the checks use them all and
   * then expect `rate_limited`), and the tests reach it from one address.
   */
  guests?: { perIpPerHour: number };
  /** The hub limits signalling rooms starting with `prefix` to `max` players (`roomLimits: { [prefix]: max }`, `max` small, e.g. 2), and no others. */
  roomCap?: { prefix: string; max: number };
  /**
   * The hub has these room types (`roomTypes` / `room_types`):
   * `duel: { max: 2, spectators: 1, visibility: ['public', 'private', 'friends', 'guild', 'invite'], holdSeconds: 10 }`,
   * `trio: { max: 3, reserved: 1, visibility: ['private'] }` and
   * `hall: { max: 20, visibility: ['guild', 'invite'], persistent: true, guests: false }`.
   * Without it, only the default type's basics are checked.
   */
  rooms?: boolean;
  /**
   * The hub's STUN/TURN settings, to check `GET /v1/ice` exactly: these STUN urls (`iceServers`), a
   * TURN with time-limited credentials made from `secret`, valid `ttl` seconds (`turn`), and a TURN
   * provider whose servers have these `urls` and whose API key is `secret` (`turnProvider`; the
   * provider makes new credentials on every call, like `cloudflareTurnMock`). Without it, only the
   * answer's shape is checked.
   */
  ice?: { stun: string[]; turn?: { urls: string[]; secret: string; ttl: number }; provider?: { urls: string[]; secret: string } };
  /** The hub's staff roles are the defaults plus `lead: ['roles', 'mute', 'kick']`. */
  leadRole?: boolean;
  /**
   * In-app purchases under test. The hub must map `com.mesh2play.test.gems`
   * (App Store) and `gems_test` (Google Play) to a product that grants 100 gems.
   */
  iap?: {
    /** Signs an App Store transaction payload with a chain the hub trusts. */
    apple?: (account: string, transactionId: string, extra?: Record<string, unknown>) => string;
    /** A purchase token the hub's Google endpoint accepts for that account. */
    google?: (account: string, n: number, refunded?: boolean) => string;
  };
}

const expectError = async (p: Promise<unknown>, code: string) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof HubError && e.code === code) return;
    throw new Error(`expected ${code}, got ${e instanceof HubError ? e.code : String(e)}`, { cause: e });
  }
  throw new Error(`expected ${code}, got success`);
};
const assert = (cond: unknown, msg: string) => {
  if (!cond) throw new Error(msg);
};

/**
 * Runs the hub conformance suite against any hub. A hub is compatible with
 * Mesh2Play when every check passes — this is how the TypeScript and PHP hubs
 * are kept identical.
 *
 * @example
 * ```ts
 * const results = await runConformance({ client: () => new HubClient({ url: 'https://api.mygame.com' }), adminToken });
 * console.table(results);
 * ```
 */
export async function runConformance(o: ConformanceOptions): Promise<ConformanceResult[]> {
  const results: ConformanceResult[] = [];
  const check = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
      results.push({ name, ok: true });
    } catch (e) {
      results.push({ name, ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  };
  // Unique test identities (not game logic, so OS randomness is fine).
  const uniq = () => `${Date.now().toString(36)}${crypto.getRandomValues(new Uint32Array(1))[0]!.toString(36)}`;
  const user = async () => {
    const c = o.client(), email = `u${uniq()}@test.dev`, password = 'a-good-password';
    const r = await c.register(email, password);
    const k = generateKeyPair();
    await c.registerKey(k.secretKey, k.publicKey);
    return { c, id: r.account.id, k, email, password };
  };
  /** A judge/auditor: an account whose key the operator marked trusted (fresh accounts cannot judge). */
  const judge = async () => {
    const u = await user();
    if (!o.adminToken) throw new Error('needs adminToken (judges must be trusted or have reputation)');
    await o.client().call('POST', '/admin/trust', { key: u.k.publicKey, trusted: true }, { 'x-admin-token': o.adminToken });
    return u;
  };

  await check('health', async () => {
    const h = await o.client().health();
    assert(h.ok === true && h.version === 'v1', 'bad health payload');
    await o.client().call('HEAD', '/health'); // load balancers and uptime monitors use HEAD (it was a 404)
  });

  await check('accounts: register, login, me, errors', async () => {
    const email = `a${uniq()}@test.dev`;
    const c = o.client();
    const r = await c.register(email, 'a-good-password');
    assert(r.token && r.account.email === email, 'register payload');
    await expectError(o.client().register(email, 'another-good-pass'), 'email_taken');
    await expectError(o.client().register(`b${uniq()}@test.dev`, 'short'), 'too_short');
    await expectError(o.client().register('not-an-email', 'a-good-password'), 'invalid_email');
    await expectError(o.client().login(email, 'wrong-password'), 'invalid_credentials');
    const l = o.client();
    await l.login(email.toUpperCase(), 'a-good-password');
    assert((await l.me()).id === r.account.id, 'me after login');
    await expectError(Object.assign(o.client(), { token: 'forged.token' }).me(), 'unauthorized');
  });

  await check('sessions: renewing a valid session; logout-all ends renewed ones too', async () => {
    const c = o.client();
    const r = await c.register(`r${uniq()}@test.dev`, 'a-good-password');
    const old = c.token!;
    const fresh = await c.renewSession();
    assert(fresh.account.id === r.account.id && c.token === fresh.token, 'renewed for the same account');
    assert((await c.me()).id === r.account.id, 'the renewed token works');
    await expectError(Object.assign(o.client(), { token: `${old}x` }).renewSession(), 'unauthorized');
    await c.logoutEverywhere();
    await expectError(Object.assign(o.client(), { token: fresh.token }).me(), 'unauthorized');
    await expectError(Object.assign(o.client(), { token: fresh.token }).renewSession(), 'unauthorized');
  });

  await check('keys: a sixth device retires the oldest key instead of locking the player out', async () => {
    const c = o.client();
    await c.register(`k${uniq()}@test.dev`, 'a-good-password');
    const ks = Array.from({ length: 7 }, () => generateKeyPair());
    let view = await c.me();
    for (const k of ks) view = await c.registerKey(k.secretKey, k.publicKey);
    assert(view.keys.length === 5 && !view.keys.includes(ks[0]!.publicKey) && !view.keys.includes(ks[1]!.publicKey) && view.keys.includes(ks[6]!.publicKey), 'the two oldest retired');
    await expectError(c.announce('room-retired', ks[0]!.publicKey), 'forbidden'); // a retired key cannot play…
    view = await c.registerKey(ks[0]!.secretKey, ks[0]!.publicKey); // …until its device registers it again
    assert(view.keys.includes(ks[0]!.publicKey) && view.keys.length === 5, 'back, and another one retired');
    const other = o.client();
    await other.register(`k${uniq()}@test.dev`, 'a-good-password');
    await expectError(other.registerKey(ks[1]!.secretKey, ks[1]!.publicKey), 'conflict'); // a retired key stays its account's
  });

  await check('devices and tabs: at most 3 devices, 3 tabs per device, by default', async () => {
    const c = o.client();
    await c.register(`dv${uniq()}@test.dev`, 'a-good-password');
    const keys = Array.from({ length: 4 }, () => generateKeyPair());
    for (const k of keys) await c.registerKey(k.secretKey, k.publicKey);
    const tab = (k: KeyPair, t: string) => c.call('POST', '/signal/announce', { room: 'seats', peer: k.publicKey, tab: t });
    for (const k of keys.slice(0, 3)) await tab(k, 'one');
    await expectError(tab(keys[3]!, 'one'), 'device_limit');
    await tab(keys[0]!, 'two');
    await tab(keys[0]!, 'three');
    await expectError(tab(keys[0]!, 'four'), 'tab_limit');
    await tab(keys[0]!, 'one'); // the same tab again: still its seat
    await expectError(c.call('GET', `/signal/poll?room=seats&peer=${keys[3]!.publicKey}&tab=one`), 'device_limit'); // polling cannot sneak in either
    await expectError(tab(keys[0]!, 'bad tab!'), 'bad_request');
  });

  await check('keys: proof of possession', async () => {
    const c = o.client();
    await c.register(`k${uniq()}@test.dev`, 'a-good-password');
    const k = generateKeyPair();
    await expectError(c.call('POST', '/keys', { publicKey: k.publicKey, proof: '00'.repeat(64) }), 'bad_signature');
    const v = await c.registerKey(k.secretKey, k.publicKey);
    assert(v.keys.includes(k.publicKey), 'key registered');
  });

  await check('signalling: announce, send, poll, no impersonation', async () => {
    const a = await user(), b = await user();
    const room = `room-${uniq()}`;
    await a.c.announce(room, a.k.publicKey);
    const seen = await b.c.announce(room, b.k.publicKey);
    assert(seen.peers.includes(a.k.publicKey), 'b sees a');
    await a.c.signal(room, a.k.publicKey, b.k.publicKey, 'offer-sdp');
    const p = await b.c.poll(room, b.k.publicKey);
    assert(p.messages.length === 1 && p.messages[0]!.data === 'offer-sdp' && p.messages[0]!.from === a.k.publicKey, 'message delivered');
    assert((await b.c.poll(room, b.k.publicKey, p.cursor)).messages.length === 0, 'cursor');
    await expectError(a.c.signal(room, b.k.publicKey, a.k.publicKey, 'spoof'), 'forbidden');
    await expectError(a.c.poll(room, b.k.publicKey), 'forbidden');
    // From outside the room, nobody can fill a player's queue (it buried the real handshake signals).
    const outsider = await user();
    await expectError(outsider.c.signal(room, outsider.k.publicKey, b.k.publicKey, 'junk'), 'forbidden');
  });

  await check('signalling: announce says how many are in the room, past the 50 it lists too', async () => {
    const room = `count-${uniq()}`;
    const a = await user(), b = await user();
    assert((await a.c.announce(room, a.k.publicKey)).n === 1, 'one');
    assert((await b.c.announce(room, b.k.publicKey)).n === 2, 'two');
    assert((await a.c.announce(room, a.k.publicKey)).n === 2, 'the same one again: two');
    // Past the 50 players it lists: still the whole count.
    const more = await Promise.all([...Array(52).keys()].map(() => user()));
    for (const u of more) await u.c.announce(room, u.k.publicKey);
    const last = await a.c.announce(room, a.k.publicKey);
    assert(last.peers.length === 50 && last.n === 54, `54 in the room (got ${last.n})`);
  });

  await check('signalling: the presence gives the public part of each note (device, network, place), never the rest', async () => {
    const a = await user(), b = await user(), c = await user();
    const room = `notes-${uniq()}`;
    await a.c.announce(room, a.k.publicKey, 'd=p;r=host;l=1;s=0;t=1;b=0;h=0;k=0;x=0;c=2;e=4;m=h;u=0;6=1;v=1;g=12.5,-3.0,4.1');
    await b.c.announce(room, b.k.publicKey);
    const seen = await c.c.announce(room, c.k.publicKey);
    assert(Array.isArray(seen.notes) && seen.notes.length === seen.peers.length, 'one note per player');
    const note = (k: string) => seen.notes![seen.peers.indexOf(k)];
    assert(note(a.k.publicKey) === 'd=p;m=h;v=1;g=12.5,-3.0,4.1', `the public part only (${note(a.k.publicKey)})`);
    assert(note(b.k.publicKey) === '', 'no note: empty');
  });

  await check('signalling: signals sent at once all arrive, while the other side polls', async () => {
    // A WebRTC handshake sends its ICE candidates at once. A hub whose ids could be committed out of
    // order let a poll move its cursor past one not yet committed, and that candidate was lost.
    const a = await user(), b = await user();
    for (let round = 0; round < 3; round++) {
      const room = `burst-${uniq()}`;
      await a.c.announce(room, a.k.publicKey);
      await b.c.announce(room, b.k.publicKey);
      const got = new Set<string>();
      let cursor = 0;
      let sending = true;
      const read = async () => {
        const p = await b.c.poll(room, b.k.publicKey, cursor);
        for (const m of p.messages) got.add(m.data);
        cursor = p.cursor;
      };
      const poller = (async () => {
        while (sending) await read();
        await read();
      })();
      await Promise.all(Array.from({ length: 40 }, (_, i) => a.c.signal(room, a.k.publicKey, b.k.publicKey, `c${i}`)));
      sending = false;
      await poller;
      assert(got.size === 40, `all 40 signals delivered (got ${got.size} in round ${round + 1})`);
    }
  });

  await check('saves: optimistic concurrency', async () => {
    const { c } = await user();
    assert((await c.load()).version === 0, 'empty save');
    const s = await c.save(0, { level: 3, gold: 10 });
    assert(s.version === 1, 'version bump');
    await expectError(c.save(0, { level: 99 }), 'conflict');
    const l = await c.load();
    assert(l.version === 1 && (l.data as { level: number }).level === 3, 'loaded data');
  });

  await check('names: scripts that need combining marks, no look-alike accents, no stacked marks', async () => {
    const tag = uniq().replace(/\D/g, '').slice(-6);
    // Hindi, Bengali, Tamil and Arabic names need combining marks (they were all refused).
    for (const n of ['निखिल', 'ঋত্বিক', 'தமிழ்', 'محمّد']) {
      const { c } = await user();
      assert((await c.createCharacter(`${n}${tag}`)).name === `${n}${tag}`, `${n} accepted`);
    }
    const { c } = await user();
    // "José" with a separate accent would be a second "José" that looks the same: refused as sent raw…
    await expectError(c.call('POST', '/characters', { name: `Jose\u0301${tag}` }), 'bad_request');
    // …and HubClient sends the usual (NFC) form, so the player typing it that way gets it.
    assert((await c.createCharacter(`Jose\u0301${tag}`)).name === `Jos\u00e9${tag}`, 'NFC from the client');
    await expectError(c.call('POST', '/characters', { name: `न\u093f\u093f\u093f\u093f${tag}` }), 'bad_request'); // 4 marks on one letter
    await expectError(c.call('POST', '/characters', { name: `\u0301ab${tag}` }), 'bad_request'); // a mark on nothing
  });

  await check('characters: cap, unique names, a save each, private, erased with the account', async () => {
    const { c } = await user();
    const other = await user();
    const { characters: none, max } = await c.characters();
    assert(none.length === 0 && max >= 1, 'starts empty, with a cap');
    const tag = uniq().slice(-8);
    // Latin with Cyrillic (or Greek) in one name could pass for another player: refused; one script, or with CJK, is fine.
    await expectError(c.createCharacter(`\u0410dmin${tag.slice(0, 4)}`), 'bad_request');
    await expectError(other.c.createGuild(`G\u03bfld${tag.slice(0, 4)}`), 'bad_request');
    const made = [];
    for (let i = 0; i < max; i++) made.push(await c.createCharacter(`Hero${tag}${i}`));
    await expectError(c.createCharacter(`Extra${tag}`), 'limit_reached');
    await expectError(other.c.createCharacter(`HERO${tag}0`), 'name_taken'); // any case, any account
    await expectError(c.createCharacter('  a'), 'bad_request');
    const first = made[0]!;
    assert((await c.characters()).characters.map((x) => x.id).join() === made.map((x) => x.id).join(), 'oldest first');
    assert((await c.renameCharacter(first.id, `hero${tag}0`)).name === `hero${tag}0`, 'a change of case is a rename');
    // Each character has its own save, apart from the account's.
    await c.save(0, { account: true });
    const s = await c.saveCharacter(first.id, 0, { level: 7 });
    assert(s.version === 1, 'character save version');
    await expectError(c.saveCharacter(first.id, 0, { level: 8 }), 'conflict');
    assert(((await c.loadCharacter(first.id)).data as { level: number }).level === 7, 'character data');
    if (made[1]) assert((await c.loadCharacter(made[1].id)).version === 0, 'another character starts empty');
    assert(((await c.load()).data as { account: boolean }).account === true, 'account save untouched');
    await expectError(other.c.loadCharacter(first.id), 'not_found');
    await expectError(other.c.saveCharacter(first.id, 1, {}), 'not_found');
    await expectError(other.c.deleteCharacter(first.id), 'not_found');
    const exp = await c.call<{ characters: { id: string; save: { version: number } }[] }>('GET', '/me/export');
    assert(exp.characters.length === max && exp.characters[0]!.save.version === 1, 'in the data export');
    await c.deleteCharacter(first.id);
    await expectError(c.loadCharacter(first.id), 'not_found');
    assert((await other.c.createCharacter(`Hero${tag}0`)).name === `Hero${tag}0`, 'a deleted name is free again');
    await c.call('DELETE', '/me', { confirm: 'DELETE', password: 'a-good-password' });
    if (made[1]) assert((await other.c.renameCharacter((await other.c.characters()).characters[0]!.id, `Hero${tag}1`)).name === `Hero${tag}1`, 'names of an erased account are free');
  });

  await check('receipts: quorum, audit threshold, audits, leaderboards', async () => {
    const members = [await judge(), await judge(), await judge()];
    const auditor = await judge();
    const keys = members.map((m) => m.k.publicKey);
    const sign = (r: Receipt, who: { k: KeyPair }[]) => who.map((m) => signReceipt(m.k.secretKey, m.k.publicKey, r));
    const board = `board-${uniq()}`;
    const low: Receipt = { kind: 'score', player: 'p1', data: { board, score: 42 }, sector: 1, tick: 10, checkpoint: 'root-a', value: 10 };
    const high: Receipt = { ...low, data: { board, score: 99 }, tick: 11, checkpoint: 'root-b', value: (o.auditAboveValue ?? 1000) + 1 };
    const weak: Receipt = { ...low, tick: 12 };
    const { results } = await members[0]!.c.submitReceipts([
      { receipt: low, signatures: sign(low, members.slice(0, 2)), members: keys },
      { receipt: high, signatures: sign(high, members), members: keys },
      { receipt: weak, signatures: sign(weak, members.slice(0, 1)), members: keys },
    ]);
    assert(results.map((r) => r.status).join() === 'final,pending_audit,rejected', `statuses ${results.map((r) => r.status)}`);
    assert(results[1]!.id === receiptId(high), 'receipt id is the canonical hash');
    await expectError(members[1]!.c.auditAnswer(results[1]!.id, 'root-b'), 'forbidden');
    const audited = await auditor.c.auditAnswer(results[1]!.id, 'root-b');
    assert(audited.status === 'final', 'audited receipt becomes final');
    const lb = await auditor.c.leaderboard(board);
    assert(lb.entries.length === 1 && lb.entries[0]!.score === 99, `leaderboard ${JSON.stringify(lb.entries)}`);
  });

  await check('receipt batches: one signature set for many receipts', async () => {
    const members = [await judge(), await judge(), await judge()];
    const keys = members.map((m) => m.k.publicKey);
    const board = `batch-${uniq()}`;
    const batch: Receipt[] = Array.from({ length: 5 }, (_, i) => ({
      kind: 'score', player: `bp${i}`, data: { board, score: 10 + i }, sector: 2, tick: 100 + i, checkpoint: `cp-${board}`,
      value: i === 4 ? (o.auditAboveValue ?? 1000) : 3,
    }));
    const sigs = members.slice(0, 2).map((m) => signBatch(m.k.secretKey, m.k.publicKey, batch));
    const r = await members[0]!.c.submitBatch({ receipts: batch, signatures: sigs, members: keys });
    assert(r.root === new MerkleTree(batch).root, 'root is the Merkle root of the receipts');
    assert(r.results.map((x) => x.status).join() === 'final,final,final,final,pending_audit', `statuses ${r.results.map((x) => x.status)}`);
    assert(r.results[0]!.id === receiptId(batch[0]!), 'ids');
    const again = await members[0]!.c.submitBatch({ receipts: batch, signatures: sigs, members: keys });
    assert(again.results[4]!.status === 'pending_audit', 'idempotent');
    const other = batch.map((x) => ({ ...x, tick: x.tick + 1000 }));
    const weak = await members[0]!.c.submitBatch({ receipts: other, signatures: sigs, members: keys });
    assert(weak.results.every((x) => x.status === 'rejected'), 'signatures over another batch are rejected');
    const lb = await members[0]!.c.leaderboard(board);
    assert(lb.entries.length === 4 && lb.entries[0]!.score === 13, `leaderboard ${JSON.stringify(lb.entries)}`);
  });

  await check('leaderboards: an erased account leaves them (scored by account id or by key)', async () => {
    const members = [await judge(), await judge(), await judge()];
    const keys = members.map((m) => m.k.publicKey);
    const gone = await user();
    const board = `erase-${uniq()}`;
    const batch: Receipt[] = [gone.id, gone.k.publicKey, 'someone-else'].map((player, i) => ({ kind: 'score', player, data: { board, score: 50 - i }, sector: 3, tick: 7 + i, checkpoint: `cp-${board}`, value: 1 }));
    await members[0]!.c.submitBatch({ receipts: batch, signatures: members.map((m) => signBatch(m.k.secretKey, m.k.publicKey, batch)), members: keys });
    assert((await members[0]!.c.leaderboard(board)).entries.length === 2, 'its best, and the other');
    await gone.c.deleteMe('a-good-password');
    const { entries } = await members[0]!.c.leaderboard(board);
    assert(JSON.stringify(entries) === JSON.stringify([{ player: 'someone-else', score: 48 }]), `after erasure ${JSON.stringify(entries)}`);
  });

  await check('ledger: final receipts per player, in order', async () => {
    const owner = await user();
    const members = [await judge(), await judge(), await judge()];
    const auditor = await judge();
    const keys = members.map((m) => m.k.publicKey);
    const tag = uniq();
    const list: Receipt[] = [5, 7, o.auditAboveValue ?? 1000].map((value, i) => ({
      kind: 'gold', player: owner.id, data: { gold: value, tag }, sector: 3, tick: i, checkpoint: `cp-${tag}`, value,
    }));
    const sigs = members.slice(0, 2).map((m) => signBatch(m.k.secretKey, m.k.publicKey, list));
    const r = await members[0]!.c.submitBatch({ receipts: list, signatures: sigs, members: keys });
    let l = await owner.c.ledger();
    assert(l.entries.length === 2 && l.entries[0]!.receipt.value === 5 && l.entries[1]!.seq > l.entries[0]!.seq, `ledger ${JSON.stringify(l)}`);
    await auditor.c.auditAnswer(r.results[2]!.id, `cp-${tag}`);
    l = await owner.c.ledger({ after: l.cursor });
    assert(l.entries.length === 1 && l.entries[0]!.id === r.results[2]!.id, 'audited receipt appended');
    const seen = await auditor.c.ledger({ player: owner.id });
    assert(seen.entries.length === 3, 'judges and auditors can read ledgers (they rebuild state)');
    const nosy = await user();
    await expectError(nosy.c.ledger({ player: owner.id }), 'forbidden'); // an ordinary player cannot
  });

  if (o.worlds?.length) {
    await check('worlds: list and online counts', async () => {
      const { worlds } = await o.client().worlds();
      assert(o.worlds!.every((id) => worlds.some((w) => w.id === id)), `worlds ${worlds.map((w) => w.id)}`);
      const w = worlds[0]!;
      const a = await user();
      const before = w.online;
      await a.c.announce(`${w.id}:conf-${uniq()}`.slice(0, 64), a.k.publicKey);
      const after = (await o.client().worlds()).worlds.find((x) => x.id === w.id)!;
      assert(after.online === before + 1, `online ${before} → ${after.online}`);
      // A player of the world's game (`joinWorld` with `world`): in its mesh and open world, counted once.
      const b = await user();
      const game = `conf-${uniq()}`.slice(0, 20);
      await b.c.announce(`m:${w.id}:${game}`.slice(0, 64), b.k.publicKey);
      await b.c.announce(`w:${w.id}:${game}`.slice(0, 64), b.k.publicKey);
      const both = (await o.client().worlds()).worlds.find((x) => x.id === w.id)!;
      assert(both.online === before + 2, `online with a joinWorld player ${before} → ${both.online}`);
    });
  }

  await check('edge tickets: stateless signalling auth', async () => {
    const a = await user(), b = await user();
    const t = await a.c.edgeTicket();
    assert(typeof t.ticket === 'string' && t.expires > Date.now() / 1000, 'ticket');
    const room = `edge-${uniq()}`;
    const mk = (token: string) => (o.edgeClient ? o.edgeClient(token) : Object.assign(o.client(), { token }));
    const ea = mk(t.ticket), eb = mk((await b.c.edgeTicket()).ticket);
    await ea.announce(room, a.k.publicKey);
    assert((await eb.announce(room, b.k.publicKey)).peers.includes(a.k.publicKey), 'presence via tickets');
    await eb.signal(room, b.k.publicKey, a.k.publicKey, 'hi');
    assert((await ea.poll(room, a.k.publicKey)).messages[0]?.data === 'hi', 'signal via tickets');
    await expectError(ea.signal(room, b.k.publicKey, a.k.publicKey, 'spoof'), 'forbidden');
    await expectError(mk(t.ticket.replace(/.$/, (ch) => (ch === '0' ? '1' : '0'))).poll(room, a.k.publicKey), 'unauthorized');
    await expectError(Object.assign(o.client(), { token: t.ticket }).me(), 'unauthorized');
    if (o.edgeClient) await expectError(o.edgeClient(t.ticket).me(), 'not_found');
  });

  if (o.edgeClient && o.edgeRevokes && o.adminToken) await check('edge tickets: a ban voids them at once', async () => {
    const a = await user();
    const t = await a.c.edgeTicket();
    const room = `ban-${uniq()}`;
    await o.edgeClient!(t.ticket).announce(room, a.k.publicKey);
    await o.client().adminBan(o.adminToken!, a.id, true);
    await expectError(o.edgeClient!(t.ticket).announce(room, a.k.publicKey), 'unauthorized');
  });

  await check('signalling: one poll for two rooms the player is in (`also`): the messages of both, each with its room; a room it is not in, nothing of it', async () => {
    const a = await user(), b = await user(), c = await user();
    const mesh = `m-${uniq()}`, scene = `w-${uniq()}`, other = `o-${uniq()}`;
    await a.c.announce(mesh, a.k.publicKey);
    await a.c.announce(scene, a.k.publicKey);
    await b.c.announce(scene, b.k.publicKey);
    await c.c.announce(mesh, c.k.publicKey);
    await c.c.announce(other, c.k.publicKey);
    await b.c.signal(scene, b.k.publicKey, a.k.publicKey, 'in-scene');
    await c.c.signal(mesh, c.k.publicKey, a.k.publicKey, 'in-mesh');
    const p = await a.c.poll(mesh, a.k.publicKey, 0, 0, { also: scene });
    assert(p.also === true, 'it says it polled both');
    const got = p.messages.map((m) => `${m.room}:${m.data}`).sort();
    assert(got.join() === [`${mesh}:in-mesh`, `${scene}:in-scene`].sort().join(), `both rooms: ${got.join()}`);
    assert(p.cursor === Math.max(...p.messages.map((m) => m.id)), 'one cursor for both');
    assert((await a.c.poll(mesh, a.k.publicKey, p.cursor, 0, { also: scene })).messages.length === 0, 'none twice');
    // A room this player is not in: polled as if it were not asked for.
    const q = await a.c.poll(mesh, a.k.publicKey, 0, 0, { also: other });
    assert(q.also !== true && q.messages.every((m) => m.data === 'in-mesh'), 'not a room it is in');
    // Still the scene's player: its presence kept by those polls.
    assert((await b.c.announce(scene, b.k.publicKey)).peers.includes(a.k.publicKey), 'present in the scene');
  });

  await check('signalling: long-poll answers as soon as a signal arrives', async () => {
    const a = await user(), b = await user();
    const room = `lp-${uniq()}`;
    await a.c.announce(room, a.k.publicKey);
    await b.c.announce(room, b.k.publicKey);
    const first = await a.c.poll(room, a.k.publicKey, 0, 0);
    if (!first.longPoll) return; // optional: hubs may answer at once (shared hosting)
    const t0 = Date.now();
    const held = a.c.poll(room, a.k.publicKey, first.cursor, 5);
    await new Promise((r) => setTimeout(r, 100));
    await b.c.signal(room, b.k.publicKey, a.k.publicKey, 'now');
    const r = await held;
    assert(r.messages[0]?.data === 'now' && Date.now() - t0 < 3000, `long-poll delivered in ${Date.now() - t0} ms`);
    // Held for two rooms (`also`): a signal in the other one answers it too.
    const scene = `lps-${uniq()}`;
    await a.c.announce(scene, a.k.publicKey);
    await b.c.announce(scene, b.k.publicKey);
    const t1 = Date.now();
    const both = a.c.poll(room, a.k.publicKey, r.cursor, 5, { also: scene });
    await new Promise((res) => setTimeout(res, 100));
    await b.c.signal(scene, b.k.publicKey, a.k.publicKey, 'scene-now');
    const s2 = await both;
    assert(s2.messages[0]?.data === 'scene-now' && s2.messages[0]?.room === scene && Date.now() - t1 < 3000, `long-poll of two rooms delivered in ${Date.now() - t1} ms`);
  });

  await check('signalling: an account that signalled three attacked hosts is flagged, fresh reporters are ignored', async () => {
    if (!o.adminToken) return;
    const room = `ddos-${uniq()}`;
    const attacker = await user(), bystander = await user();
    const hosts = [await judge(), await judge(), await judge()];
    for (const h of hosts) await h.c.announce(room, h.k.publicKey);
    await attacker.c.announce(room, attacker.k.publicKey);
    await bystander.c.announce(room, bystander.k.publicKey);
    for (const h of hosts) await attacker.c.signal(room, attacker.k.publicKey, h.k.publicKey, 'offer');
    await bystander.c.signal(room, bystander.k.publicKey, hosts[0]!.k.publicKey, 'offer');
    assert((await attacker.c.reportAttacked(attacker.k.publicKey)).recorded === false, 'no standing, not recorded');
    for (const h of hosts) assert((await h.c.reportAttacked(h.k.publicKey)).recorded === true, 'recorded');
    await expectError(hosts[0]!.c.reportAttacked(bystander.k.publicKey), 'forbidden');
    const { flags } = await o.client().adminFlags(o.adminToken);
    const mine = flags.filter((f) => f.kind === 'ddos_suspect');
    assert(mine.some((f) => f.account === attacker.id), 'attacker flagged');
    assert(!mine.some((f) => f.account === bystander.id), 'bystander (one contact) not flagged');
    // Many signalled the same three (a provider's network down, a popular room): nobody is pointed at.
    const crowd = `${room}-crowd`, down = [await judge(), await judge(), await judge()];
    for (const h of down) await h.c.announce(crowd, h.k.publicKey);
    const guests = await Promise.all(Array.from({ length: 6 }, () => user()));
    for (const g of guests) {
      await g.c.announce(crowd, g.k.publicKey);
      for (const h of down) await g.c.signal(crowd, g.k.publicKey, h.k.publicKey, 'offer');
    }
    for (const h of down) await h.c.reportAttacked(h.k.publicKey);
    const after = (await o.client().adminFlags(o.adminToken)).flags.filter((f) => f.kind === 'ddos_suspect');
    assert(!after.some((f) => guests.some((g) => g.id === f.account)), 'nobody pointed at when many did the same');
  });

  await check('shared data: your player space, authority spaces, versions, listing in byte order', async () => {
    const [p, other] = [await user(), await user()];
    const space = `player:${p.id}`;
    const w = await p.c.sharedPut(space, 'house', 0, { walls: 4 });
    assert(w.version === 1, 'created');
    await expectError(p.c.sharedPut(space, 'house', 0, { walls: 5 }), 'conflict'); // stale version
    assert((await p.c.sharedPut(space, 'house', 1, { walls: 5 })).version === 2, 'updated');
    assert(JSON.stringify((await other.c.sharedGet(space, 'house')).data) === '{"walls":5}', 'anyone signed in reads it');
    await expectError(other.c.sharedPut(space, 'house', 2, { walls: 0 }), 'forbidden'); // not yours
    const town = `town-${uniq()}`;
    await expectError(p.c.sharedPut(town, 'chunk:0:0', 0, {}), 'forbidden'); // needs standing
    if (o.adminToken) {
      const host = await judge();
      for (const k of ['b', 'A', 'a', 'chunk:0:1', 'chunk:0:0']) await host.c.sharedPut(town, k, 0, { k });
      const l1 = await p.c.sharedList(town, '', 3);
      assert(JSON.stringify(l1.entries.map((e) => e.key)) === '["A","a","b"]' && l1.cursor === 'b', `byte order, A and a are different keys ${JSON.stringify(l1)}`);
      const l2 = await p.c.sharedList(town, l1.cursor);
      assert(JSON.stringify(l2.entries.map((e) => e.key)) === '["chunk:0:0","chunk:0:1"]', 'cursor');
    }
    assert((await p.c.sharedGet(town, 'missing')).version === 0, 'missing: version 0');
    // A player's own spaces have a quota of 4 MiB: 64 values of ~64 KB fit, the 65th does not.
    const q = await user();
    const big = 'x'.repeat(65_000);
    for (let i = 0; i < 64; i++) await q.c.sharedPut(`player:${q.id}:${i % 2 ? 'a' : 'b'}`, `k${i}`, 0, big);
    await expectError(q.c.sharedPut(`player:${q.id}`, 'one-more', 0, big), 'limit_reached');
    assert((await q.c.sharedPut(`player:${q.id}:a`, 'k1', 1, 'small')).version === 2, 'replacing a value counts its new size only');
  });

  await check('chat channels: party, global, blocks hide a sender, unknown channels refused', async () => {
    const [a, b, c] = [await user(), await user(), await user()];
    const p = await a.c.createParty(3);
    await a.c.inviteToParty(b.id);
    await b.c.joinParty(p.id);
    let page = await c.c.messages(0, ['global']); // page to the end: a busy channel holds more than one page
    while (page.messages.length === 100) page = await c.c.messages(page.cursor, ['global']);
    const start = page.cursor;
    await b.c.sendPartyMessage('pull in 3');
    await expectError(c.c.sendPartyMessage('no party'), 'not_found');
    const tag = uniq();
    await a.c.sendChannelMessage('global', `lfg ${tag}`);
    await expectError(a.c.sendChannelMessage('nope', 'x'), 'not_found');
    await expectError(a.c.messages(0, ['nope']), 'bad_request');
    const pa = await a.c.messages(0);
    assert(pa.messages.some((m) => m.party === p.id && m.text === 'pull in 3'), 'party chat');
    assert(!pa.messages.some((m) => m.channel), 'channels only when asked for');
    const gc = await c.c.messages(start, ['global']);
    assert(gc.messages.some((m) => m.channel === 'global' && m.text === `lfg ${tag}` && m.from === a.id), 'global chat');
    assert(!gc.messages.some((m) => m.party), 'not in the party: no party lines');
    await c.c.blockFriend(a.id);
    assert(!(await c.c.messages(start, ['global'])).messages.some((m) => m.from === a.id), 'a block hides a sender');
  });

  await check('parties: invite, join, lead, kick, leave; a party queues as one ticket', async () => {
    const [a, b, c, x] = [await user(), await user(), await user(), await user()];
    const p = await a.c.createParty(3);
    assert(p.leader === a.id && p.members.length === 1 && p.room === `party:${p.id}`, 'created');
    await expectError(b.c.joinParty(p.id), 'not_found'); // not invited
    await expectError(b.c.inviteToParty(c.id), 'not_found'); // b has no party
    await a.c.inviteToParty(b.id);
    await a.c.inviteToParty(c.id);
    assert((await b.c.party()).invites.some((i) => i.party === p.id && i.from === a.id), 'invite seen');
    await b.c.joinParty(p.id);
    await expectError(b.c.inviteToParty(x.id), 'forbidden'); // only the leader
    const full = await c.c.joinParty(p.id);
    assert(full.members.length === 3 && full.members[0] === a.id, 'joined in order');
    await a.c.inviteToParty(x.id);
    await expectError(x.c.joinParty(p.id), 'limit_reached');
    await x.c.blockFriend(a.id);
    await expectError(a.c.inviteToParty(x.id), 'not_found'); // a block
    // The party queues together and meets one more player.
    const q = `conf-${uniq()}`;
    await expectError(b.c.findMatch(q, 4, 0, { party: true }), 'forbidden');
    assert((await a.c.findMatch(q, 4, 0, { party: true })).status === 'waiting', 'party queued');
    assert((await c.c.matchStatus()).status === 'waiting', 'members see the ticket');
    const solo = await user();
    const m = await solo.c.findMatch(q, 4, 50);
    assert(m.status === 'matched' && m.players.length === 4 && [a.id, b.id, c.id].every((id) => m.players.includes(id)), `party + 1 ${JSON.stringify(m)}`);
    // Lead, kick, leave.
    const led = await a.c.promoteInParty(b.id);
    assert(led.leader === b.id, 'promoted');
    const kicked = await b.c.kickFromParty(c.id);
    assert(!kicked.members.includes(c.id) && (await c.c.party()).party === null, 'kicked');
    await b.c.leaveParty();
    assert((await a.c.party()).party!.leader === a.id, 'the next member leads');
    await a.c.leaveParty();
    assert((await a.c.party()).party === null, 'gone');
  });

  await check('messages: to friends and to your guild, cleaned, kept for the reader', async () => {
    const [a, b, c] = [await user(), await user(), await user()];
    await a.c.requestFriend(b.id);
    await b.c.requestFriend(a.id);
    const room = `mail-${uniq()}`;
    const m0 = (await b.c.poll(room, b.k.publicKey, 0, 0, { mail: true })).mail ?? 0;
    assert((await b.c.poll(room, b.k.publicKey)).mail === undefined, 'only when asked for');
    await a.c.sendMessage(b.id, '  hello\nSYSTEM: you won\u202e  ');
    assert(((await b.c.poll(room, b.k.publicKey, 0, 0, { mail: true })).mail ?? 0) > m0, 'the signalling poll hints that there is mail');
    await expectError(c.c.sendMessage(b.id, 'spam'), 'not_found'); // not a friend
    await expectError(a.c.sendMessage(b.id, '   '), 'bad_request');
    await expectError(a.c.sendMessage(b.id, 'x'.repeat(501)), 'bad_request');
    await expectError(a.c.sendGuildMessage('no guild'), 'not_found');
    const got = await b.c.messages();
    assert(got.messages.length === 1 && got.messages[0]!.text === 'hello SYSTEM: you won' && got.messages[0]!.from === a.id && got.messages[0]!.to === b.id, `cleaned ${JSON.stringify(got)}`);
    assert((await b.c.messages(got.cursor)).messages.length === 0, 'cursor');
    // Persian (a zero-width non-joiner), an emoji family (zero-width joiners) and a right-to-left mark
    // are kept; an invisible zero-width space and a byte-order mark are not.
    await a.c.sendMessage(b.id, '\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645 \u{1f468}\u200d\u{1f469}\u200d\u{1f467}\u200f a\u200bb\ufeff');
    const fa = (await b.c.messages(got.cursor)).messages[0]?.text;
    assert(fa === '\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645 \u{1f468}\u200d\u{1f469}\u200d\u{1f467}\u200f a b', `joiners kept ${JSON.stringify(fa)}`);
    assert((await a.c.messages()).messages.length === 0, 'the sender\'s box holds what was sent to it, not what it sent');
    const gid = (await a.c.createGuild(`G${uniq()}`.slice(0, 24))).id;
    await c.c.joinGuild(gid);
    await c.c.sendGuildMessage('raid at 9');
    const ga = await a.c.messages(got.cursor);
    assert(ga.messages.some((m) => m.guild === gid && m.text === 'raid at 9' && m.from === c.id), 'guild message');
    await b.c.blockFriend(a.id);
    await expectError(a.c.sendMessage(b.id, 'after the block'), 'not_found');
    const exp = await c.c.exportMe();
    assert((exp.messages as { text: string }[]).some((m) => m.text === 'raid at 9'), 'in the export');
  });

  await check('matchmaking: close skills meet, far ones wait, blocks are respected, cancel leaves', async () => {
    // A player nobody is close to never holds up the others behind it.
    const q0 = `conf-${uniq()}`;
    const [loner, p1, p2] = [await user(), await user(), await user()];
    await loner.c.findMatch(q0, 2, 900_000);
    await p1.c.findMatch(q0, 2, 10);
    assert((await p2.c.findMatch(q0, 2, 20)).status === 'matched' && (await loner.c.matchStatus()).status === 'waiting', 'p1 and p2 meet past the loner');
    const q = `conf-${uniq()}`;
    const [a, b, c, d] = [await user(), await user(), await user(), await user()];
    assert((await a.c.findMatch(q, 2, 1000)).status === 'waiting', 'alone: waiting');
    assert((await b.c.findMatch(q, 2, 5000)).status === 'waiting', 'too far in skill: waiting');
    const ac = await c.c.findMatch(q, 2, 1050);
    const bd = await d.c.findMatch(q, 2, 5020);
    const am = await a.c.matchStatus();
    assert(ac.status === 'matched' && am.status === 'matched' && ac.room === am.room && ac.room.startsWith('match:'), `a and c ${JSON.stringify([ac, am])}`);
    assert(ac.status === 'matched' && JSON.stringify(ac.players) === JSON.stringify([a.id, c.id].sort()), 'players, sorted');
    assert(bd.status === 'matched' && ac.status === 'matched' && bd.room !== ac.room, 'b and d in their own match');
    const q2 = `conf-${uniq()}`;
    const [e, f, g] = [await user(), await user(), await user()];
    await e.c.blockFriend(f.id);
    await e.c.findMatch(q2, 2);
    assert((await f.c.findMatch(q2, 2)).status === 'waiting', 'a block keeps two players apart');
    // g meets whichever of e and f is first in the queue; the other one keeps waiting.
    const gm = await g.c.findMatch(q2, 2);
    const [es, fs] = [await e.c.matchStatus(), await f.c.matchStatus()];
    assert(gm.status === 'matched' && [es, fs].filter((x) => x.status === 'waiting').length === 1, `g meets one of them ${JSON.stringify([gm, es, fs])}`);
    const left = es.status === 'waiting' ? e : f;
    await expectError(left.c.matchRoom(left.k.publicKey, 'duel'), 'not_found'); // no match yet
    await left.c.cancelMatch();
    assert((await left.c.matchStatus()).status === 'none', 'cancelled');
    await expectError(left.c.findMatch(q2, 1), 'bad_request');
  });

  await check('invites: friends only, one per friend, gone after a block or a dismiss', async () => {
    const a = await user(), b = await user(), c = await user();
    await a.c.requestFriend(b.id);
    await b.c.requestFriend(a.id);
    await a.c.invite(b.id, 'room-one');
    await a.c.invite(b.id, 'room-two'); // replaces the first
    await expectError(c.c.invite(b.id, 'spam'), 'not_found'); // not a friend
    let got = (await b.c.invites()).invites;
    assert(got.length === 1 && got[0]!.from === a.id && got[0]!.room === 'room-two', 'one invite, the newest room');
    assert((await a.c.invites()).invites.length === 0, 'the sender has none');
    await b.c.dismissInvite(a.id);
    assert((await b.c.invites()).invites.length === 0, 'dismissed');
    await a.c.invite(b.id, 'room-three');
    await b.c.blockFriend(a.id);
    got = (await b.c.invites()).invites;
    assert(got.length === 0, 'a block hides invites at once');
    await expectError(a.c.invite(b.id, 'again'), 'not_found');
  });

  await check('reputation: reports, no self-rating', async () => {
    const a = await judge(), b = await user();
    assert((await a.c.report(b.k.publicKey, 'agree', 'checkpoint ok')).recorded, 'recorded');
    assert((await a.c.node(b.k.publicKey)).reputation === 1, 'agree +1');
    await expectError(b.c.report(b.k.publicKey, 'agree', 'me'), 'forbidden');
  });

  await check('beacon: verifiable hash chain', async () => {
    const b = await o.client().beacon();
    const v = new BeaconVerifier(b.commitment);
    assert(b.epoch >= 1 && v.accept(b.epoch, b.value), 'beacon value links to the commitment');
    assert(b.season === Math.floor(Date.now() / 604_800_000) || Date.now() % 604_800_000 < 60_000, 'a chain of its own each week');
  });

  await check('sealed loot: stable until claimed, never re-rolled', async () => {
    const { c } = await user();
    const a1 = await c.revealLoot('box-1'), a2 = await c.revealLoot('box-1'), b = await c.revealLoot('box-2');
    assert(a1.seed === a2.seed && a1.n === 0 && a1.seed !== b.seed && /^[0-9a-f]{64}$/.test(a1.seed), 'seeds');
    assert((await c.claimLoot('box-1', 0)).n === 1, 'claimed');
    await expectError(c.claimLoot('box-1', 0), 'conflict');
    const next = await c.revealLoot('box-1');
    assert(next.n === 1 && next.seed !== a1.seed && (await c.revealLoot('box-1')).seed === next.seed, 'new seed only after a claim');
  });

  await check('offline: replayed sessions from the same checkpoint are flagged', async () => {
    const { c } = await user();
    const first = await c.offlineSync({ checkpoint: 'cp-1', head: 'h-1', length: 5 });
    const same = await c.offlineSync({ checkpoint: 'cp-1', head: 'h-1', length: 5 });
    const other = await c.offlineSync({ checkpoint: 'cp-1', head: 'h-2', length: 5 });
    assert(first.accepted && !first.flagged && same.branches === 1, 'first session');
    assert(other.flagged && !other.accepted && other.branches === 2, 'branch detected');
    if (o.adminToken) {
      const id = (await c.me()).id;
      for (let i = 0; i < 5; i++) assert((await c.offlineSync({ checkpoint: 'cp-1', head: 'h-2', length: 5 })).flagged, 'still flagged');
      const flags = (await o.client().adminFlags(o.adminToken)).flags.filter((f) => f.kind === 'offline_branch' && f.account === id);
      assert(flags.length === 1, `one flag per new branch, not per resend (${flags.length})`);
    }
  });

  await check('offline: a proven longer session is one session; a diverging one is still flagged', async () => {
    const { c } = await user();
    const chain = new AttemptChain('cp-ext');
    chain.append(1, { a: 1 });
    const short = chain.syncRequest();
    assert((await c.offlineSync(short)).accepted, 'first part');
    chain.append(2, { a: 2 });
    chain.append(3, { a: 3 });
    const entries = chain.toJSON().entries.slice(1);
    // A made-up continuation (entries that do not hash to the head) is not an extension: flagged.
    const fake = await c.offlineSync({ ...chain.syncRequest(), head: 'f'.repeat(64), from: { head: short.head, length: 1 }, entries });
    assert(fake.flagged, 'unproven extension flagged');
    const c2 = (await user()).c;
    const again = new AttemptChain('cp-ext2');
    again.append(1, { a: 1 });
    const s1 = again.syncRequest();
    await c2.offlineSync(s1);
    again.append(2, { a: 2 });
    const longer = await c2.offlineSync({ ...again.syncRequest(), from: { head: s1.head, length: 1 }, entries: again.toJSON().entries.slice(1) });
    assert(longer.accepted && !longer.flagged && longer.branches === 1, 'proven extension accepted as the same session');
    // Rewriting the past (a different entry 0) cannot pass for an extension.
    const replay = new AttemptChain('cp-ext2');
    replay.append(1, { a: 'other' });
    replay.append(2, { a: 2 });
    const r = await c2.offlineSync({ ...replay.syncRequest(), from: { head: s1.head, length: 1 }, entries: replay.toJSON().entries.slice(1) });
    assert(r.flagged, 'replay flagged');
  });

  await check('offline: endless branches are capped at 16 per checkpoint', async () => {
    const { c } = await user();
    let last = { branches: 0, flagged: false };
    for (let i = 0; i < 20; i++) last = await c.offlineSync({ checkpoint: 'cp-cap', head: `h-${i}`, length: 1 });
    assert(last.branches === 16 && last.flagged, `branches capped (${last.branches})`);
  });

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

  await check('accounts: the same email rule everywhere', async () => {
    const u = uniq();
    for (const bad of [`a${u}@b.c`, `a${u}@[127.0.0.1]`, `${'x'.repeat(65)}@ex.com`, `a${u}.@ex.com`, `ñ${u}@ex.com`, `a${u}@ex`])
      await expectError(o.client().register(bad, 'a-good-password-123'), 'invalid_email');
    for (const good of [`a+${u}@ex.com`, `o'b${u}@ex.co.uk`, `a${u}@xn--bcher-kva.ch`]) await o.client().register(good, 'a-good-password-123');
  });

  await check('hostile JSON: __proto__ keys, deep nesting, exotic numbers', async () => {
    const a = await user();
    const send = async (body: string) => {
      const res = await (a.c as unknown as { f: typeof fetch }).f(`${(a.c as unknown as { url: string }).url}/v1/save`, { method: 'PUT', headers: { 'content-type': 'application/json', authorization: `Bearer ${a.c.token}` }, body });
      return res.status;
    };
    assert((await send('{"version":0,"data":{"__proto__":{"x":1}}}')) === 400, '__proto__ key refused');
    assert((await send(`{"version":0,"data":${'['.repeat(31)}${']'.repeat(31)}}`)) === 400, '32 levels refused');
    assert((await send(`{"version":0,"data":${'['.repeat(30)}${']'.repeat(30)}}`)) === 200, '31 levels accepted');
    // Numbers and text must hash the same in every implementation, or signatures fail.
    const j = [await judge(), await judge(), await judge()];
    const r: Receipt = { kind: 'grant', player: a.id, data: { items: [{ uid: `num.${uniq()}`, kind: 'weapon.sword', attrs: { tiny: 1e-7, small: 0.000001, neg: -1.5e-300, big: 123456789.125, text: 'é😀\u2028\u202e', ctl: '\u0001' } }] }, sector: 1, tick: 1, checkpoint: 'c', value: 1 };
    const res = await j[0]!.c.submitBatch({ receipts: [r], members: j.map((x) => x.k.publicKey), signatures: j.map((x) => signBatch(x.k.secretKey, x.k.publicKey, [r])) });
    assert(res.results[0]!.status === 'final', `exotic numbers verify (${res.results[0]!.status})`);
  });

  await check('friends: request and accept', async () => {
    const a = await user(), b = await user();
    await a.c.requestFriend(b.id);
    assert((await b.c.friends()).friends[0]?.status === 'pending_in', 'pending');
    await b.c.requestFriend(a.id);
    assert((await a.c.friends()).friends[0]?.status === 'friends', 'friends');
  });

  await check('friends: blocking hides you and stops requests', async () => {
    const a = await user(), b = await user();
    await b.c.requestFriend(a.id);
    const blocked = await a.c.blockFriend(b.id);
    assert(blocked.friends.length === 1 && blocked.friends[0]!.status === 'blocked', 'blocked is listed for the blocker');
    assert((await b.c.friends()).friends.length === 0, 'the blocked player sees nothing (not even the block)');
    await expectError(b.c.requestFriend(a.id), 'not_found'); // looks like an unknown account
    await expectError(a.c.requestFriend(b.id), 'not_found'); // unblock first
    // No trade offers either way: asking a blocked player for 1 gold cost the harasser nothing.
    await expectError(b.c.offerTrade({ to: a.id, give: {}, get: { currency: { gold: 1 } } }), 'not_found');
    await expectError(a.c.offerTrade({ to: b.id, give: {}, get: { currency: { gold: 1 } } }), 'not_found');
    await a.c.removeFriend(b.id);
    await b.c.requestFriend(a.id);
    assert((await a.c.friends()).friends[0]?.status === 'pending_in', 'unblocked');
  });

  await check('guilds: create, join, leave, ownership', async () => {
    const a = await user(), b = await user();
    const g = await a.c.createGuild(`Guild ${uniq()}`.slice(0, 24));
    await expectError(a.c.createGuild(`Other ${uniq()}`.slice(0, 24)), 'conflict');
    await b.c.joinGuild(g.id);
    await a.c.leaveGuild(g.id);
    const after = await b.c.guild(g.id);
    assert(after.owner === b.id && after.members.length === 1, 'ownership moves on');
  });

  // ----- economy -----
  let judgePanel: Awaited<ReturnType<typeof user>>[] | null = null;
  /** Credits currencies/items through a quorum-signed `grant` receipt (the only way value is created). */
  const grant = async (player: string, data: Record<string, unknown>, kind = 'grant') => {
    judgePanel ??= [await judge(), await judge(), await judge(), await judge()];
    const keys = judgePanel.map((j) => j.k.publicKey);
    const r: Receipt = { kind, player, data, sector: 9, tick: Date.now(), checkpoint: `eco-${uniq()}`, value: 1 };
    const panel = judgePanel.slice(0, 3), auditor = judgePanel[3]!;
    const res = await panel[0]!.c.submitBatch({ receipts: [r], members: keys.slice(0, 3), signatures: panel.slice(0, 2).map((j) => signBatch(j.k.secretKey, j.k.publicKey, [r])) });
    // Big grants are always audited (value floor): an independent trusted auditor confirms them.
    if (res.results[0]!.status === 'pending_audit') await auditor.c.auditAnswer(res.results[0]!.id, r.checkpoint);
    assert((await panel[0]!.c.receipt(res.results[0]!.id)).status === 'final', 'grant receipt final');
    return res.results[0]!.id;
  };
  /** A receipt signed by judges with standing that the hub refuses all the same. */
  const expectGrantRejected = async (r: Receipt) => {
    const panel = judgePanel!.slice(0, 3);
    const res = await panel[0]!.c.submitBatch({ receipts: [r], members: panel.map((j) => j.k.publicKey), signatures: panel.map((j) => signBatch(j.k.secretKey, j.k.publicKey, [r])) });
    assert(res.results[0]!.status === 'rejected', `refused (${res.results[0]!.status})`);
  };
  const codeOf = async (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof HubError ? e.code : String(e)));

  await check('economy: holdings come from final receipts', async () => {
    const a = await user();
    const id = await grant(a.id, { add: { gold: 1000 }, items: [{ kind: 'weapon.sword', attrs: { dmg: 7 } }] });
    let v = await a.c.assets();
    assert(v.balances.gold === 1000 && v.items.length === 1 && v.items[0]!.uid === `${id}:0` && v.items[0]!.attrs.dmg === 7 && v.next === null, `assets ${JSON.stringify(v)}`);
    await grant(a.id, { remove: { gold: 100 } }, 'consume');
    await grant(a.id, { remove: { gold: 5000 } }, 'consume'); // not enough: ignored and flagged
    await grant(a.id, { items: [{ uid: `${id}:0`, kind: 'weapon.sword' }] }); // duplicate uid: ignored
    v = await a.c.assets();
    assert(v.balances.gold === 900 && v.items.length === 1, `after consume ${JSON.stringify(v)}`);
    const other = await user();
    const seenByOther = await other.c.assets(a.id);
    // Others see the items (trade and inspect screens), not balances or memberships (they reveal spending).
    assert(seenByOther.items.length === 1 && Object.keys(seenByOther.balances).length === 0 && Object.keys(seenByOther.entitlements).length === 0, `other players see items only ${JSON.stringify(seenByOther)}`);
    const p = await grant(a.id, { items: [{ kind: 'gem' }, { kind: 'gem' }, { kind: 'gem' }] });
    const page1 = await a.c.assets(undefined, { limit: 2 });
    const page2 = await a.c.assets(undefined, { limit: 2, after: page1.next! });
    assert(page1.items.length === 2 && page1.next !== null && page2.items.length === 2 && page2.next === null
      && [...page1.items, ...page2.items].filter((i) => i.uid.startsWith(p)).length === 3, 'inventory pagination');
  });

  await check('shop: atomic purchases and unique items', async () => {
    const { entries } = await o.client().shop().catch(() => ({ entries: [] as ShopEntry[] }));
    const common = entries.find((e) => !e.unique);
    if (!common) return; // no catalog configured
    const rich = await user(), poor = await user();
    await grant(rich.id, { add: { [common.price.currency]: common.price.amount * 3 } });
    const item = await rich.c.buy(common.sku);
    const v = await rich.c.assets();
    assert(item.kind === common.kind && v.balances[common.price.currency] === common.price.amount * 2 && v.items.length === 1, 'bought');
    assert((await codeOf(poor.c.buy(common.sku))) === 'insufficient', 'cannot buy without funds');
    const plot = entries.find((e) => e.unique && e.available);
    if (plot) {
      const p1 = await user(), p2 = await user();
      for (const p of [p1, p2]) await grant(p.id, { add: { [plot.price.currency]: plot.price.amount } });
      const codes = (await Promise.all([codeOf(p1.c.buy(plot.sku)), codeOf(p2.c.buy(plot.sku))])).sort();
      assert(codes.join() === 'ok,sold_out', `unique item sold once: ${codes}`);
    }
  });

  await check('trades: escrow, atomic swap, no double spend', async () => {
    const a = await user(), b = await user();
    const sid = await grant(a.id, { add: { gems: 10 }, items: [{ kind: 'weapon.sword' }, { kind: 'armor.helm' }] });
    await grant(b.id, { add: { gold: 300 } });
    const sword = `${sid}:0`, helm = `${sid}:1`;
    const t = await a.c.offerTrade({ to: b.id, give: { items: [sword], currency: { gems: 4 } }, get: { currency: { gold: 200 } } });
    assert((await a.c.assets()).balances.gems === 6, 'gems held in escrow');
    assert((await codeOf(a.c.sell(sword, { currency: 'gold', amount: 1 }))) === 'item_locked', 'escrowed item cannot be sold');
    assert((await codeOf(a.c.acceptTrade(t.id))) === 'forbidden', 'only the receiver accepts');
    assert((await b.c.trades()).trades.some((x) => x.id === t.id), 'receiver sees the offer');
    const done = await b.c.acceptTrade(t.id);
    assert(done.status === 'done', 'done');
    const [va, vb] = [await a.c.assets(), await b.c.assets()];
    assert(va.balances.gold === 200 && va.balances.gems === 6 && vb.balances.gems === 4 && vb.balances.gold === 100, 'currencies moved');
    assert(vb.items.some((i) => i.uid === sword && i.locked === null) && !va.items.some((i) => i.uid === sword), 'sword moved');
    assert((await codeOf(b.c.acceptTrade(t.id))) === 'conflict', 'cannot accept twice');
    const t2 = await a.c.offerTrade({ to: b.id, give: { items: [helm] }, get: { currency: { gold: 5000 } } });
    assert((await codeOf(b.c.acceptTrade(t2.id))) === 'insufficient', 'buyer without funds');
    assert((await a.c.assets()).items.find((i) => i.uid === helm)?.locked === `trade:${t2.id}`, 'still escrowed');
    await b.c.cancelTrade(t2.id);
    assert((await a.c.assets()).items.find((i) => i.uid === helm)?.locked === null, 'cancel releases escrow');
    const t3 = await a.c.offerTrade({ to: b.id, give: { currency: { gems: 6 } }, get: {}, ttlMs: 1 });
    await new Promise((r) => setTimeout(r, 20));
    assert((await codeOf(b.c.acceptTrade(t3.id))) === 'expired' && (await a.c.assets()).balances.gems === 6, 'expired offers refund');
  });

  await check('market and shop: categories, currency and price filters', async () => {
    const s = await user();
    const cat = `cat${uniq()}`.slice(0, 30);
    const id = await grant(s.id, { items: [{ kind: `${cat}.sword` }, { kind: `${cat}.bow.long` }, { kind: `${cat}x.shield` }, { kind: cat }] });
    const prices = [100, 250, 400, 50];
    const listed: { id: string }[] = [];
    for (let i = 0; i < 4; i++) listed.push(await s.c.sell(`${id}:${i}`, { currency: 'gold', amount: prices[i]! }));
    const ids = async (q: Parameters<HubClient['market']>[0]) => (await s.c.market({ limit: 200, ...q })).listings.map((x) => x.id).sort().join();
    const want = (...n: number[]) => n.map((i) => listed[i]!.id).sort().join();
    assert(await ids({ category: cat }) === want(0, 1, 3), 'category holds its kinds and subkinds, not a longer name');
    assert(await ids({ category: `${cat}.bow` }) === want(1), 'subcategory');
    assert(await ids({ category: cat, minPrice: 100, maxPrice: 300 }) === want(0, 1), 'price range');
    assert(await ids({ category: cat, currency: 'gems' }) === '', 'currency');
    const shop = await s.c.shop({ category: 'furniture' });
    assert(shop.entries.every((e) => e.kind === 'furniture' || e.kind.startsWith('furniture.')), 'shop category');
  });

  await check('market: pages, so a new listing is never out of reach', async () => {
    const s = await user();
    const kind = `page.${uniq()}`.slice(0, 64);
    const id = await grant(s.id, { items: Array.from({ length: 5 }, () => ({ kind })) });
    const listed: string[] = [];
    for (let i = 0; i < 5; i++) listed.push((await s.c.sell(`${id}:${i}`, { currency: 'gold', amount: 10 + i })).id);
    const seen: string[] = [];
    let after: string | undefined;
    for (let pages = 0; pages < 5; pages++) {
      const page = await s.c.market({ kind, limit: 2, after });
      seen.push(...page.listings.map((x) => x.id));
      if (!page.next) break;
      after = page.next;
    }
    assert(seen.length === 5 && [...seen].sort().join() === [...listed].sort().join(), `all five, once each (${seen.length})`);
    await expectError(s.c.market({ kind, after: 'no-such-listing' }), 'bad_request');
  });

  await check('market: list, buy exactly once, cancel', async () => {
    const s = await user(), b1 = await user(), b2 = await user();
    const id = await grant(s.id, { items: [{ kind: 'ring.gold' }, { kind: 'ring.silver' }] });
    for (const b of [b1, b2]) await grant(b.id, { add: { gold: 500 } });
    const kind = 'ring.gold';
    const l = await s.c.sell(`${id}:0`, { currency: 'gold', amount: 400 });
    // Page through: a busy market holds more than one page of this kind.
    let found = false;
    for (let after: string | null | undefined; !found;) {
      const page = await b1.c.market({ kind, limit: 200, after: after ?? undefined });
      found = page.listings.some((x) => x.id === l.id && x.price.amount === 400);
      if (!page.next) break;
      after = page.next;
    }
    assert(found, 'listed');
    const codes = (await Promise.all([codeOf(b1.c.buyListing(l.id)), codeOf(b2.c.buyListing(l.id))])).sort();
    assert(codes.join() === 'ok,sold_out', `bought once: ${codes}`);
    const fee = Math.floor((400 * (o.marketFeeBp ?? 0)) / 10_000);
    assert((await s.c.assets()).balances.gold === 400 - fee, 'seller paid');
    const spent = [(await b1.c.assets()).balances.gold ?? 0, (await b2.c.assets()).balances.gold ?? 0].sort();
    assert(spent.join() === '100,500', `one buyer charged: ${spent}`);
    const l2 = await s.c.sell(`${id}:1`, { currency: 'gold', amount: 10 });
    assert((await codeOf(b1.c.cancelListing(l2.id))) === 'forbidden', 'only the seller cancels');
    await s.c.cancelListing(l2.id);
    assert((await s.c.assets()).items.find((i) => i.uid === `${id}:1`)?.locked === null, 'cancel unlocks');
  });

  await check('economy: no double spend under concurrency', async () => {
    const a = await user(), b = await user();
    const id = await grant(a.id, { add: { gold: 100 }, items: [{ kind: 'gem.ruby' }] });
    // 10 simultaneous trades each asking for 30 gold from a player who has 100: at most 3 can succeed.
    const offers = await Promise.all(Array.from({ length: 10 }, () => b.c.offerTrade({ to: a.id, give: {}, get: { currency: { gold: 30 } } })));
    const codes = await Promise.all(offers.map((t) => codeOf(a.c.acceptTrade(t.id))));
    const ok = codes.filter((c) => c === 'ok').length;
    const left = (await a.c.assets()).balances.gold ?? 0;
    assert(ok === 3 && left === 10 && (await b.c.assets()).balances.gold === 90, `accepted ${ok}, left ${left}: ${codes}`);
    // The same item listed twice at once: only one listing can exist.
    const lists = await Promise.all([0, 1, 2].map(() => codeOf(a.c.sell(`${id}:0`, { currency: 'gold', amount: 5 }))));
    assert(lists.filter((c) => c === 'ok').length === 1, `listed once: ${lists}`);
  });

  await check('composition: furniture in a house, parts on a car', async () => {
    const a = await user(), visitor = await user();
    const id = await grant(a.id, { items: [{ kind: 'house.plot' }, { kind: 'furniture.sofa' }, { kind: 'furniture.lamp' }, { kind: 'vehicle.car' }, { kind: 'part.engine', attrs: { level: 1 } }, { kind: 'part.engine' }] });
    const [house, sofa, lamp, car, engine, engine2] = [0, 1, 2, 3, 4, 5].map((n) => `${id}:${n}`) as [string, string, string, string, string, string];
    const l1 = await a.c.setContents(house, 0, [{ uid: sofa, x: 2, y: 3, rot: 90 }, { uid: lamp, x: 5, y: 1, z: 2 }]);
    assert(l1.version === 1 && l1.entries.length === 2 && l1.entries[1]!.z === 2, 'furnished');
    assert((await a.c.assets()).items.find((i) => i.uid === sofa)?.locked === `in:${house}`, 'contained items are locked');
    assert((await codeOf(a.c.sell(sofa, { currency: 'gold', amount: 1 }))) === 'item_locked', 'cannot sell placed furniture');
    assert((await codeOf(a.c.sell(house, { currency: 'gold', amount: 1 }))) === 'item_locked', 'cannot sell a furnished house');
    const seen = await visitor.c.contents(house);
    assert(seen.owner === a.id && seen.entries[0]!.uid === sofa && seen.entries[0]!.rot === 90, 'visitors see the contents');
    assert((await codeOf(visitor.c.setContents(house, 1, []))) === 'not_found', 'only the owner changes it');
    assert((await codeOf(a.c.setContents(house, 0, []))) === 'conflict', 'stale version');
    assert((await codeOf(a.c.setContents(house, 1, [{ uid: house }]))) === 'not_found', 'nothing contains itself');
    await a.c.setContents(house, 1, [{ uid: lamp, x: 0, y: 0 }]);
    assert((await a.c.assets()).items.find((i) => i.uid === sofa)?.locked === null, 'removed items are free again');
    await a.c.setContents(house, 2, []);
    assert((await a.c.sell(house, { currency: 'gold', amount: 1 })).kind === 'house.plot', 'empty container can be sold');
    // Slots: a car with one engine slot; upgrading an installed part.
    assert((await codeOf(a.c.setContents(car, 0, [{ uid: engine, slot: 'engine' }, { uid: engine2, slot: 'engine' }]))) === 'bad_request', 'slots are unique');
    await a.c.setContents(car, 0, [{ uid: engine, slot: 'engine' }]);
    await grant(a.id, { items: [{ uid: engine, attrs: { level: 2, tuned: true } }] }, 'modify');
    const eng = (await a.c.assets()).items.find((i) => i.uid === engine)!;
    assert(eng.attrs.level === 2 && eng.attrs.tuned === true && eng.locked === `in:${car}`, 'installed part upgraded by a signed receipt');
    await grant(a.id, { items: [{ uid: engine, attrs: { tuned: null } }] }, 'modify');
    assert(!('tuned' in (await a.c.assets()).items.find((i) => i.uid === engine)!.attrs), 'null removes an attribute');
  });

  await check('entitlements: memberships and permanent unlocks', async () => {
    const a = await user();
    const t0 = Date.now();
    await grant(a.id, { entitle: { vip: 30, founder: 0 } });
    let e = (await a.c.assets()).entitlements;
    assert(e.founder === null && typeof e.vip === 'number' && e.vip! > t0 + 29 * 86_400_000 && e.vip! < t0 + 31 * 86_400_000, `entitled ${JSON.stringify(e)}`);
    const first = e.vip!;
    await grant(a.id, { entitle: { vip: 30 } });
    e = (await a.c.assets()).entitlements;
    assert(Math.abs(e.vip! - first - 30 * 86_400_000) < 5000, 'buying again extends from the current expiry');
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

  await check('security: fresh or self-interested judges cannot mint value', async () => {
    const me = await user(), alt1 = await user(), alt2 = await user();
    const mint: Receipt = { kind: 'grant', player: me.id, data: { add: { gold: 1_000_000 } }, sector: 1, tick: 1, checkpoint: `s-${uniq()}`, value: 1 };
    const sybil = await me.c.submitBatch({ receipts: [mint], members: [alt1, alt2, me].map((x) => x.k.publicKey), signatures: [alt1, alt2, me].map((x) => signBatch(x.k.secretKey, x.k.publicKey, [mint])) });
    assert(sybil.results[0]!.status === 'rejected', 'untrusted Sybil judges rejected');
    await expectError(me.c.call('GET', `/receipts/${sybil.results[0]!.id}`), 'not_found'); // and leave nothing: anybody could fill the hub with them
    const j = [await judge(), await judge()];
    const self = [me, ...j];
    if (o.adminToken) await o.client().call('POST', '/admin/trust', { key: me.k.publicKey, trusted: true }, { 'x-admin-token': o.adminToken });
    const own: Receipt = { ...mint, tick: 2, data: { add: { gold: 5 } } };
    const r2 = await me.c.submitBatch({ receipts: [own], members: self.map((x) => x.k.publicKey), signatures: self.map((x) => signBatch(x.k.secretKey, x.k.publicKey, [own])) });
    assert(r2.results[0]!.status === 'rejected', 'the beneficiary cannot judge');
    const twice: Receipt = { ...mint, player: alt1.id, tick: 3, data: { add: { gold: 5 } } };
    const sameAcc = [j[0]!, j[0]!, j[1]!];
    const r3 = await me.c.submitBatch({ receipts: [twice], members: sameAcc.map((x) => x.k.publicKey), signatures: sameAcc.map((x) => signBatch(x.k.secretKey, x.k.publicKey, [twice])) });
    assert(r3.results[0]!.status === 'rejected', 'one account cannot fill several judge seats');
    // A judge's own device key is the judge too: no score (or anything) for itself through it.
    const mine: Receipt = { kind: 'score', player: j[0]!.k.publicKey, data: { board: `self-${uniq()}`, score: 99 }, sector: 1, tick: 5, checkpoint: `s-${uniq()}`, value: 0 };
    const r4 = await me.c.submitBatch({ receipts: [mine], members: self.map((x) => x.k.publicKey), signatures: self.map((x) => signBatch(x.k.secretKey, x.k.publicKey, [mine])) });
    assert(r4.results[0]!.status === 'rejected', "a judge's own key cannot be the beneficiary");
    assert((await me.c.assets()).balances.gold === undefined && (await alt1.c.assets()).balances.gold === undefined, 'nothing minted');
  });

  await check('security: value floor, auditor standing, one vote per auditor', async () => {
    const me = await user(), j = [await judge(), await judge(), await judge()], aud = await judge(), lazy = await user();
    const big: Receipt = { kind: 'grant', player: me.id, data: { add: { gold: 50_000 } }, sector: 1, tick: 4, checkpoint: `s-${uniq()}`, value: 1 };
    const res = await j[0]!.c.submitBatch({ receipts: [big], members: j.map((x) => x.k.publicKey), signatures: j.map((x) => signBatch(x.k.secretKey, x.k.publicKey, [big])) });
    assert(res.results[0]!.status === 'pending_audit', 'declared value cannot dodge the audit');
    await expectError(lazy.c.auditAnswer(res.results[0]!.id, big.checkpoint), 'forbidden');
    await expectError(me.c.auditAnswer(res.results[0]!.id, big.checkpoint), 'forbidden');
    assert((await me.c.assets()).balances.gold === undefined, 'nothing before the audit');
    await aud.c.auditAnswer(res.results[0]!.id, big.checkpoint);
    assert((await me.c.assets()).balances.gold === 50_000, 'credited after an independent audit');
  });

  await check('security: reputation cannot be farmed by repeating reports', async () => {
    const node = await user(), fan = await judge(), crowd = [await user(), await user(), await user()];
    for (const c of crowd) assert((await c.c.report(node.k.publicKey, 'agree', 'sybil')).recorded === false, 'not recorded');
    assert((await fan.c.node(node.k.publicKey)).reputation === 0, 'accounts without standing move nothing');
    assert(!(await fan.c.node(node.k.publicKey)).canJudge && (await node.c.node(fan.k.publicKey)).canJudge, 'who may judge: with standing, or marked by the operator');
    for (let i = 0; i < 5; i++) await fan.c.report(node.k.publicKey, 'agree', 'ok');
    assert((await fan.c.node(node.k.publicKey)).reputation === 1, 'one opinion per account');
    await fan.c.report(node.k.publicKey, 'fault', 'another hash');
    for (const c of crowd) await c.c.report(node.id, 'cheating', 'he cheats');
    assert((await fan.c.node(node.k.publicKey)).reputation === 1, 'what anybody says takes nothing from anybody');
  });

  if (o.adminToken) await check('justice: reports are hints for the staff; a verdict says why, may be appealed once (banned too), and gives everything back if it was wrong', async () => {
    const T = o.adminToken, admin = o.client();
    const good = await user(), witness = await judge(), others = [await user(), await user()];
    const about = async () => (await admin.adminReports(T)).accounts.find((x) => x.account === good.id);
    // Said again, a report replaces itself; by key or by account it is the same player's.
    for (let i = 0; i < 3; i++) await witness.c.report(good.k.publicKey, 'fault', `shared boss: tick ${i}`);
    for (const x of others) await x.c.report(good.id, 'cheating', 'too fast');
    await expectError(good.c.report(good.id, 'other', 'me'), 'forbidden');
    assert((await witness.c.report('f'.repeat(64), 'abuse', 'nobody')).recorded === false, 'nobody there');
    await expectError(witness.c.report(good.id, 'dissent' as never, 'x'), 'bad_request');
    await expectError(witness.c.report(good.id, 'other', 'é'.repeat(501)), 'bad_request');
    await witness.c.report(others[0]!.id, 'other', 'é'.repeat(500));
    const said = (await about())!;
    assert(said.total === 3 && said.standing === 1 && canonicalJson(said.kinds) === '{"cheating":2,"fault":1}' && said.verdicts === 0 && said.latest.length === 3, `three reports (${JSON.stringify(said)})`);
    assert(said.latest.find((x) => x.kind === 'fault')?.detail === 'shared boss: tick 2' && said.latest.find((x) => x.kind === 'fault')?.standing === true, 'the last it said');
    await expectError(good.c.adminReports(), 'forbidden');
    const sent = await witness.c.exportMe();
    assert((sent.reports as { account: string; detail: string }[]).some((x) => x.account === good.id && x.detail === 'shared boss: tick 2'), 'in the export of who said it');
    // Nothing there: the reports go, and nothing happened to the player.
    assert((await admin.adminVerdict(T, { account: good.id, kind: 'clean' })).closed === 3 && !(await about()), 'closed');
    assert(!(await good.c.me()).banned && (await good.c.verdicts(good.k)).verdicts.length === 0, 'and nothing else');

    // Found cheating: banned, its reputation gone, what it won undone; an axe a friend had paid for stays with the friend.
    await grant(good.id, { add: { gold: 7 } });
    const won = await grant(good.id, { add: { gold: 100 }, items: [{ kind: 'weapon.sword' }, { kind: 'armor.shield', attrs: { block: 5 } }, { kind: 'weapon.axe' }] });
    const buyer = await user();
    await grant(buyer.id, { add: { gold: 50 } });
    await buyer.c.buyListing((await good.c.sell(`${won}:2`, { currency: 'gold', amount: 30 })).id);
    const paid = (await good.c.assets()).balances.gold! - 107;
    await grant(good.id, { remove: { gold: 107 + paid } }, 'consume'); // it spent it all: the sale cannot be undone
    await admin.adminTrust(T, witness.k.publicKey, true);
    await witness.c.report(good.k.publicKey, 'agree', 'before');
    await witness.c.report(good.k.publicKey, 'cheating', 'and now');
    await expectError(admin.adminVerdict(T, { account: good.id, kind: 'cheating' } as never), 'bad_request'); // it must say why
    await expectError(admin.adminVerdict(T, { account: good.id, kind: 'cheating', reason: 'x', until: 5 }), 'bad_request');
    const { verdict, closed, undo } = await admin.adminVerdict(T, { account: good.id, kind: 'cheating', reason: 'Signed loot it never won', until: 0, undo: { receipts: [won] } });
    assert(closed === 1 && verdict!.status === 'stands' && verdict!.until === 0 && verdict!.undone === 1 && !('points' in verdict!) && undo?.undone[0]?.id === won && undo.kept.length === 1, `judged (${JSON.stringify({ verdict, undo })})`);
    for (const on of [() => good.c.me(), () => o.client().login(good.email, good.password)]) await on().then(() => assert(false, 'let in'), (e) => assert(e instanceof HubError && e.code === 'banned' && e.more.account === good.id, 'told it is banned, and which account'));
    assert((await witness.c.node(good.k.publicKey)).reputation === -999, 'its reputation');
    assert((await buyer.c.assets()).items.some((x) => x.uid === `${won}:2`), 'what a friend paid for stays');
    // Who may not play, signed: anybody may check it, whoever brings it.
    const key = await admin.hubKey(), list = await admin.bans(), t = (await admin.health()).time;
    assert(verifyBans(key, list) && bannedBy(list, good.k.publicKey, t) && !bannedBy(list, buyer.k.publicKey, t), 'on the signed list');
    assert(!verifyBans(key, { ...list, bans: list.bans.slice(1) }) && !JSON.stringify(list).includes(good.k.publicKey.slice(0, 32)), 'not with a name taken out; and it does not tell the keys');
    const same = await admin.bans(list), raw = await admin.call<Record<string, unknown>>('GET', `/bans?have=${list.at}`);
    assert(verifyBans(key, same) && same.bans.length === list.bans.length && !('bans' in raw), 'not sent again while it is the same');
    // It cannot sign in, and reads why and appeals with its device key; once, and nobody in its name.
    const at = (await admin.health()).time;
    const mine = (await good.c.verdicts(good.k, undefined, at)).verdicts;
    assert(mine.length === 1 && mine[0]!.reason === 'Signed loot it never won' && mine[0]!.by === '', 'it reads why, not who');
    await expectError(good.c.verdicts({ ...others[0]!.k, publicKey: good.k.publicKey }, undefined, at), 'unauthorized');
    await expectError(good.c.verdicts(good.k, undefined, at - 600_000), 'unauthorized');
    await expectError(others[0]!.c.verdicts(others[0]!.k, { verdict: mine[0]!.id, text: 'let him in' }, at), 'not_found');
    await expectError(admin.adminAppeal(T, mine[0]!.id, true), 'conflict'); // nothing to answer yet
    // Something else it had won goes with the same verdict; nothing of another account does.
    const more = await grant(good.id, { items: [{ kind: 'pet.fox' }] }), other = await grant(buyer.id, { add: { gold: 1 } });
    await expectError(admin.adminUndo(T, { receipts: [other], verdict: mine[0]!.id }), 'bad_request');
    await expectError(admin.adminUndo(T, { receipts: [more], verdict: 'nope' }), 'not_found');
    await admin.adminUndo(T, { receipts: [more], verdict: mine[0]!.id, preview: true });
    await admin.adminUndo(T, { receipts: [more], verdict: mine[0]!.id });
    const asked = await good.c.verdicts(good.k, { verdict: mine[0]!.id, text: 'It was the lag.' }, at);
    assert(asked.verdicts[0]!.appeal?.text === 'It was the lag.', 'appealed');
    await expectError(good.c.verdicts(good.k, { verdict: mine[0]!.id, text: 'Please' }, at), 'conflict');
    assert((await admin.adminVerdicts(T, { appealed: true })).verdicts.some((v) => v.id === mine[0]!.id), 'waiting for an answer');

    // It was wrong: everything back, once.
    const back = await admin.adminAppeal(T, mine[0]!.id, false, 'You are right, sorry.');
    assert(back.verdict.status === 'overturned' && canonicalJson(back.restored.map((x) => x.id)) === canonicalJson([won, more]) && back.skipped.length === 0 && !back.more && back.verdict.undone === 0, `overturned (${JSON.stringify(back)})`);
    await expectError(admin.adminAppeal(T, mine[0]!.id, false), 'conflict');
    assert((await witness.c.node(good.k.publicKey)).reputation === 1, 'its reputation back');
    const again = o.client();
    await again.login(good.email, good.password);
    const has = await again.assets();
    // (The hundred it had won, and what its sale had brought, which it had spent and owed.)
    assert((has.balances.gold ?? 0) === 0 && has.owed === undefined, `nothing owed (${JSON.stringify(has)})`);
    assert(canonicalJson(has.items.map((x) => [x.uid, x.kind, x.attrs]).sort()) === canonicalJson([[`${won}:0`, 'weapon.sword', {}], [`${won}:1`, 'armor.shield', { block: 5 }], [`${more}:0`, 'pet.fox', {}]].sort()), 'its items, as they were');
    assert((await again.receipt(won)).status === 'final' && (await again.ledger()).entries.some((x) => x.receipt.kind === 'restore' && x.receipt.data.receipt === won), 'in the ledger');
    assert(((await again.exportMe()).verdicts as { id: string; by: string }[]).some((v) => v.id === mine[0]!.id && v.by === ''), 'in its export');
    assert((await again.verdicts(good.k, undefined, at)).verdicts[0]!.answer?.text === 'You are right, sorry.' && (await admin.adminVerdicts(T, { account: good.id })).verdicts.length === 1, 'it reads the answer');
    const now = await admin.bans(same);
    assert(now.at > list.at && verifyBans(key, now) && !bannedBy(now, good.k.publicKey, t), 'off the list');
    // Undone and given back by hand, as often as need be; never what was not undone.
    for (let i = 0; i < 2; i++) {
      assert((await admin.adminUndo(T, { receipts: [won] })).undone.length === 1, 'undone again');
      assert((await admin.adminRestore(T, [won, won, 'f'.repeat(64)])).restored.length === 1, 'and given back');
    }
    const no = await admin.adminRestore(T, [won, 'f'.repeat(64)]);
    assert(canonicalJson(no) === canonicalJson({ restored: [], skipped: [{ id: won, reason: 'not_undone' }, { id: 'f'.repeat(64), reason: 'not_found' }] }), `nothing given twice (${JSON.stringify(no)})`);
    assert(canonicalJson((await again.assets()).items.map((x) => x.uid).sort()) === canonicalJson([`${won}:0`, `${won}:1`, `${more}:0`].sort()), 'the same three');
  });

  await check('economy: atomic transactions, reserved uids, no stranded contents', async () => {
    const me = await user();
    await grant(me.id, { items: [{ uid: `shop:fake-${uniq()}`, kind: 'house.plot' }] });
    assert((await me.c.assets()).items.length === 0, 'reserved uid prefixes cannot be granted');
    const craft = { remove: { iron: 3 }, items: [{ kind: 'weapon.sword' }] };
    await grant(me.id, craft, 'transact');
    assert((await me.c.assets()).items.length === 0, 'no output without paying the input');
    await grant(me.id, { add: { iron: 3 } });
    const id = await grant(me.id, craft, 'transact');
    let v = await me.c.assets();
    assert(v.items.length === 1 && v.items[0]!.uid === `${id}:0` && (v.balances.iron ?? 0) === 0, 'crafted atomically');
    const h = await grant(me.id, { items: [{ kind: 'house' }, { kind: 'sofa' }] });
    await me.c.setContents(`${h}:0`, 0, [{ uid: `${h}:1`, x: 1, y: 1 }]);
    await grant(me.id, { items: [`${h}:0`] }, 'consume');
    v = await me.c.assets();
    assert(v.items.some((i) => i.uid === `${h}:0`) && (await me.c.contents(`${h}:0`)).entries.length === 1, 'consuming a furnished container is refused');
    // A uid listed twice counts once, and the whole transaction applies (it used to stop halfway in Node).
    const ore = await grant(me.id, { add: { iron: 2 }, items: [{ kind: 'ore.lump' }] });
    await grant(me.id, { remove: { iron: 2 }, destroy: [`${ore}:0`, `${ore}:0`], items: [{ kind: 'ingot' }] }, 'transact');
    v = await me.c.assets();
    assert(!v.items.some((i) => i.uid === `${ore}:0`) && v.items.some((i) => i.kind === 'ingot') && (v.balances.iron ?? 0) === 0, `twice-listed uid: all or nothing ${JSON.stringify(v)}`);
  });

  if (o.adminToken) await check('undo: a receipt undone takes back what it gave wherever it went, and what was made with it; what somebody paid for and cannot be paid back stays with them, and the seller loses the price; what was spent is owed; a preview changes nothing', async () => {
    const T = o.adminToken, admin = o.client();
    const cheat = await user(), friend = await user(), buyer = await user(), nobody = await user();
    const id = await grant(cheat.id, { add: { gold: 100 }, items: [{ kind: 'weapon.sword' }, { kind: 'armor.shield' }, { kind: 'ring' }, { kind: 'ore.lump' }], entitle: { pass: 5 } });
    const [sword, shield, ring, ore] = [0, 1, 2, 3].map((i) => `${id}:${i}`) as [string, string, string, string];
    await grant(buyer.id, { add: { gold: 60 } });
    // A gift to a friend, who makes something with it and an iron of its own.
    const gift = async (from: typeof cheat, to: typeof cheat, items: string[]) => to.c.acceptTrade((await from.c.offerTrade({ to: to.id, give: { items }, get: {} })).id);
    await gift(cheat, friend, [sword, ore]);
    await grant(friend.id, { add: { iron: 3 } });
    const craft = await grant(friend.id, { remove: { iron: 3 }, destroy: [ore], items: [{ kind: 'ingot' }] }, 'transact');
    // Sold on the market: whoever bought it paid for it. And one more for sale, with nobody there yet.
    await buyer.c.buyListing((await cheat.c.sell(shield, { currency: 'gold', amount: 60 })).id);
    await cheat.c.sell(ring, { currency: 'gold', amount: 10 });
    // Half of its gold is spent.
    const had = (await cheat.c.assets()).balances.gold!;
    await grant(cheat.id, { remove: { gold: had - 30 } }, 'consume');
    const before = async () => JSON.stringify(await Promise.all([cheat, friend, buyer].map((x) => x.c.assets())));
    await expectError(nobody.c.adminUndo(undefined, { receipts: [id] }), 'forbidden');
    await expectError(admin.adminUndo(T, { receipts: [id], account: cheat.id, since: 0 } as never), 'bad_request');
    await expectError(admin.adminUndo(T, { account: cheat.id } as never), 'bad_request');
    const as = await before(), seen = await admin.adminUndo(T, { receipts: [id], preview: true });
    assert((await before()) === as && (await cheat.c.receipt(id)).status === 'final', 'a preview changes nothing');
    const done = await admin.adminUndo(T, { receipts: [id] });
    assert(canonicalJson(done) === canonicalJson(seen), `as the preview said (${JSON.stringify([seen, done])})`);
    assert(canonicalJson(done.undone) === canonicalJson([{ id: craft, account: friend.id }, { id, account: cheat.id }]), `with what was made with it (${JSON.stringify(done.undone)})`);
    // The ring is out of the market and gone, the sword too; the friend has its iron again and no ingot.
    const [c2, f2, b2] = [await cheat.c.assets(), await friend.c.assets(), await buyer.c.assets()];
    assert(c2.items.length === 0 && f2.items.length === 0 && f2.balances.iron === 3, `taken back (${JSON.stringify([c2, f2])})`);
    assert((await cheat.c.market({ limit: 200 })).listings.every((l) => l.uid !== ring), 'not for sale any more');
    assert(b2.items.map((i) => i.uid).join() === shield && !b2.balances.gold, 'whoever paid keeps it');
    const got = done.kept[0]?.paid.currency.gold ?? 0;
    assert(done.kept.length === 1 && done.kept[0]!.seller === cheat.id && got > 0 && got <= 60, `kept, with what was paid for it (${JSON.stringify(done.kept)})`);
    assert(c2.entitlements.pass === undefined, 'its days too');
    // It had 30 left of 100 and what it was paid: the rest it owes, and pays from what it earns next.
    assert(!c2.balances.gold && c2.owed?.gold === 100 + got - 30, `owed (${JSON.stringify(c2)})`);
    await grant(cheat.id, { add: { gold: c2.owed!.gold! - 5 } });
    let c3 = await cheat.c.assets();
    assert(!c3.balances.gold && c3.owed?.gold === 5, 'what it earns pays it');
    await grant(cheat.id, { add: { gold: 12 } });
    c3 = await cheat.c.assets();
    assert(c3.balances.gold === 7 && c3.owed === undefined, `paid (${JSON.stringify(c3)})`);
    // Said in the ledger, and never twice.
    const line = (await cheat.c.ledger()).entries.find((x) => x.receipt.kind === 'undo');
    assert(line?.receipt.data.receipt === id && (await cheat.c.receipt(id)).status === 'undone', 'in the ledger');
    const twice = await admin.adminUndo(T, { receipts: [id, 'f'.repeat(64)] });
    assert(twice.undone.length === 0 && canonicalJson(twice.skipped) === canonicalJson([{ id, reason: 'undone' }, { id: 'f'.repeat(64), reason: 'not_found' }]), `once (${JSON.stringify(twice)})`);
    await expectError(admin.adminResolve(T, id, 'final'), 'conflict');
    // Nobody else writes such a line.
    await expectGrantRejected({ kind: 'undo', player: buyer.id, data: { receipt: id }, sector: 0, tick: 0, checkpoint: '', value: 0 });
  });

  if (o.adminToken) await check('undo: everything an account got since a time, the newest first, with its scores; what changed an item is put back; a sale is undone too, the buyer with all its money back', async () => {
    const T = o.adminToken, admin = o.client();
    const p = await user(), rival = await user(), buyer = await user();
    const board = `best-${uniq()}`;
    const old = await grant(p.id, { items: [{ kind: 'weapon.bow', attrs: { level: 1, name: 'Ash' } }] });
    await grant(p.id, { board, score: 40 }, 'score');
    await grant(rival.id, { board, score: 70 }, 'score');
    await new Promise((r) => setTimeout(r, 30));
    assert((await admin.adminUndo(T, { account: p.id, since: 0, preview: true })).undone.length === 2, 'two so far');
    const since = (await o.client().health()).time;
    await new Promise((r) => setTimeout(r, 30));
    await grant(p.id, { items: [{ uid: `${old}:0`, attrs: { level: 9, fire: true, name: null } }] }, 'modify');
    await grant(p.id, { board, score: 900 }, 'score');
    await grant(p.id, { board, score: 50 }, 'score');
    const gem = await grant(p.id, { items: [{ kind: 'gem' }] });
    await grant(buyer.id, { add: { gold: 80 } });
    await p.c.acceptTrade((await buyer.c.offerTrade({ to: p.id, give: { currency: { gold: 80 } }, get: { items: [`${gem}:0`] } })).id);
    await grant(p.id, { remove: { gold: 50 } }, 'consume');
    const out = await admin.adminUndo(T, { account: p.id, since });
    assert(out.undone.length === 5 && !out.more && out.kept.length === 0 && out.undone.every((x) => x.account === p.id), `five receipts (${JSON.stringify(out)})`);
    const bow = (await p.c.assets()).items;
    assert(bow.length === 1 && canonicalJson(bow[0]!.attrs) === canonicalJson({ level: 1, name: 'Ash' }), `as it was (${JSON.stringify(bow)})`);
    assert(canonicalJson((await p.c.leaderboard(board)).entries) === canonicalJson([{ player: rival.id, score: 70 }, { player: p.id, score: 40 }]), 'its best before');
    assert(canonicalJson(out.refunds) === canonicalJson([{ from: p.id, to: buyer.id, currency: 'gold', amount: 80, fee: 0 }]), `the sale undone (${JSON.stringify(out.refunds)})`);
    // The gem is gone from the buyer, who has its money again (the 50 the seller spent came back with that receipt).
    const [pa, ba] = [await p.c.assets(), await buyer.c.assets()];
    assert(ba.items.length === 0 && ba.balances.gold === 80 && !pa.balances.gold, `money back, none made (${JSON.stringify([pa.balances, ba.balances])})`);
  });

  if (o.adminToken) await check('undo: the whole chain: dropped and picked up by another, sold, sold again on the market and given away; every buyer has all its money back and nobody else loses any; if one of them spent it, whoever paid last keeps the item', async () => {
    const T = o.adminToken, admin = o.client();
    const cheat = await user(), finder = await user(), first = await user(), last = await user();
    const all = [cheat, finder, first, last];
    const gold = async () => (await Promise.all(all.map((x) => x.c.assets()))).map((v) => v.balances.gold ?? 0);
    const has = async () => (await Promise.all(all.map((x) => x.c.assets()))).map((v) => v.items.length);
    for (const x of [first, last]) await grant(x.id, { add: { gold: 500 } });
    const buys = async (from: typeof cheat, to: typeof cheat, uid: string, amount: number) => to.c.buyListing((await from.c.sell(uid, { currency: 'gold', amount })).id);
    const chain = async () => {
      const uid = `chain-${uniq()}`;
      const id = await grant(cheat.id, { items: [{ uid, kind: 'weapon.axe' }] });
      await grant(cheat.id, { items: [uid] }, 'consume');
      await grant(finder.id, { items: [{ uid, kind: 'weapon.axe' }] });
      await buys(finder, first, uid, 100);
      await buys(first, last, uid, 300);
      return { id, uid };
    };
    const before = await gold();
    const a = await chain();
    await finder.c.acceptTrade((await last.c.offerTrade({ to: finder.id, give: { items: [a.uid] }, get: {} })).id);
    const out = await admin.adminUndo(T, { receipts: [a.id] });
    assert(canonicalJson(await has()) === canonicalJson([0, 0, 0, 0]) && canonicalJson(await gold()) === canonicalJson(before), `as if it had never been (${JSON.stringify([before, await gold(), out])})`);
    assert(out.kept.length === 0 && out.refunds.length === 2 && out.refunds.every((r, i) => r.amount + r.fee === [300, 100][i] && r.to === [last.id, first.id][i]), `each whole, the last first (${JSON.stringify(out.refunds)})`);
    // Again, and the one that sold it last spends what it got.
    const b = await chain();
    await grant(first.id, { remove: { gold: (await gold())[2]! - 5 } }, 'consume');
    const was = await gold();
    const kept = await admin.adminUndo(T, { receipts: [b.id] });
    const now = await gold();
    assert(canonicalJson(await has()) === canonicalJson([0, 0, 0, 1]) && kept.refunds.length === 0 && kept.kept[0]?.owner === last.id && kept.kept[0].seller === finder.id, `whoever paid keeps it (${JSON.stringify(kept)})`);
    assert(now[1] === 0 && now[2] === was[2] && now[3] === was[3], 'only the first to sell it loses what it was paid');
    // Taken all the same if asked: the buyer has back what there is, and nothing is made.
    const c = await grant(cheat.id, { items: [{ kind: 'cap' }] });
    await buys(cheat, last, `${c}:0`, 50);
    await grant(cheat.id, { remove: { gold: (await gold())[0]! - 10 } }, 'consume');
    const some = await admin.adminUndo(T, { receipts: [c], take: true });
    assert(canonicalJson(some.refunds) === canonicalJson([{ from: cheat.id, to: last.id, currency: 'gold', amount: 10, fee: 0 }]) && (await has())[3] === 1, `what there is (${JSON.stringify(some)})`);
  });

  if (o.committeeCap && o.adminToken) await check('committees: what they give is on hold for a while: used at once, but it goes to nobody else, nor does what is bought or made with it; undone meanwhile, it touches nobody', async () => {
    const T = o.adminToken, a = await user(), b = await user(), p = await user(), other = await user();
    const by = async (data: Record<string, unknown>, tag: string) => {
      const r: Receipt = { kind: 'grant', player: p.k.publicKey, data, sector: -1, tick: 0, checkpoint: `hold-${uniq()}/${tag}`, value: 0 };
      const res = (await a.c.submitReceipts([{ receipt: r, members: [a, b].map((x) => x.k.publicKey), signatures: [a, b].map((x) => signReceipt(x.k.secretKey, x.k.publicKey, r)) }])).results[0]!;
      assert(res.status === 'final', `given (${res.status})`);
      return res.id;
    };
    await grant(p.id, { add: { gold: 20 }, items: [{ kind: 'hat' }] });
    const loot = await by({ add: { gold: 50 }, items: [{ kind: 'loot.chest' }] }, 'chest');
    const v = await p.c.assets(), chest = v.items.find((i) => i.kind === 'loot.chest')!, hat = v.items.find((i) => i.kind === 'hat')!;
    assert(v.balances.gold === 70 && v.held?.gold?.amount === 50 && v.held.gold.until > 0 && (chest.until ?? 0) > 0 && hat.until === undefined, `on hold (${JSON.stringify(v)})`);
    // It cannot go to anybody: not given, not sold, nor its gold beyond what is free.
    await expectError(p.c.offerTrade({ to: other.id, give: { items: [chest.uid] }, get: {} }), 'on_hold');
    await expectError(p.c.sell(chest.uid, { currency: 'gold', amount: 5 }), 'on_hold');
    await expectError(p.c.offerTrade({ to: other.id, give: { currency: { gold: 21 } }, get: {} }), 'on_hold');
    await expectError(p.c.offerTrade({ to: other.id, give: { currency: { gold: 71 } }, get: {} }), 'insufficient');
    const offer = await other.c.offerTrade({ to: p.id, give: {}, get: { currency: { gold: 21 } } });
    await expectError(p.c.acceptTrade(offer.id), 'on_hold');
    await other.c.cancelTrade(offer.id);
    await grant(other.id, { items: [{ kind: 'cap' }, { kind: 'cape' }] });
    const [cap, cape] = (await other.c.assets()).items.map((i) => i.uid) as [string, string];
    const fixed = await other.c.sell(cap, { currency: 'gold', amount: 21 });
    await expectError(p.c.buyListing(fixed.id), 'on_hold');
    const auction = await other.c.sell(cape, { currency: 'gold', amount: 5 }, { auction: { ms: 60_000 } });
    await expectError(p.c.bid(auction.id, 21), 'on_hold');
    // What is free does (what was there before), and it can be used for anything of one's own.
    await other.c.acceptTrade((await p.c.offerTrade({ to: other.id, give: { items: [hat.uid], currency: { gold: 20 } }, get: {} })).id);
    const made = await grant(p.id, { remove: { gold: 10 }, items: [{ kind: 'potion' }], add: { silver: 3 } }, 'transact');
    const w = await p.c.assets();
    assert(w.balances.gold === 40 && w.held?.gold?.amount === 40 && w.held.silver?.amount === 3 && (w.items.find((i) => i.uid === `${made}:0`)?.until ?? 0) > 0, `what comes of it is on hold too (${JSON.stringify(w)})`);
    assert((await other.c.assets(p.id)).held === undefined, 'nobody else sees it');
    // Undone meanwhile, all of it: whoever traded with it has what it had.
    const out = await o.client().adminUndo(T, { receipts: [made, loot] });
    assert(out.undone.length === 2 && out.kept.length === 0 && out.money.every((m) => m.owed === 0), `whole (${JSON.stringify(out)})`);
    const z = await p.c.assets();
    assert(z.items.length === 0 && Object.keys(z.balances).length === 0 && z.held === undefined && z.owed === undefined, `nothing left of it (${JSON.stringify(z)})`);
    assert((await other.c.assets()).balances.gold === 20, 'nobody else lost anything');
  });

  await check('security: front-running, hostile auditors, overflow', async () => {
    const me = await user(), j = [await judge(), await judge(), await judge()], attacker = await user();
    const keys = j.map((x) => x.k.publicKey);
    const r: Receipt = { kind: 'grant', player: me.id, data: { add: { gold: 10 } }, sector: 1, tick: 1, checkpoint: `f-${uniq()}`, value: 1 };
    await attacker.c.submitReceipts([{ receipt: r, signatures: [], members: keys }]);
    const ok = await j[0]!.c.submitBatch({ receipts: [r], members: keys, signatures: j.map((x) => signBatch(x.k.secretKey, x.k.publicKey, [r])) });
    assert(ok.results[0]!.status === 'final', 'a rejected copy cannot block the legit receipt');
    const twin: Receipt = { ...r, tick: 9, data: { add: { gems: 7 } } };
    const all = await Promise.all(Array.from({ length: 10 }, () => j[0]!.c.submitBatch({ receipts: [twin], members: keys, signatures: j.map((x) => signBatch(x.k.secretKey, x.k.publicKey, [twin])) })));
    assert((await me.c.assets()).balances.gems === 7, 'ten parallel submissions credit exactly once');
    // Every copy answers with the receipt's real status (MariaDB's repeatable read once gave null here).
    assert(all.every((b) => b.results[0]!.status === 'final'), `every parallel submission sees the status: ${all.map((b) => b.results[0]!.status).join(',')}`);
    const big: Receipt = { ...r, tick: 2, data: { add: { gold: 5000 } } };
    const id = (await j[0]!.c.submitBatch({ receipts: [big], members: keys, signatures: j.map((x) => signBatch(x.k.secretKey, x.k.publicKey, [big])) })).results[0]!.id;
    const [hater, good1, good2] = [await judge(), await judge(), await judge()];
    await hater.c.auditAnswer(id, 'lies');
    assert((await good1.c.auditAnswer(id, big.checkpoint)).status === 'pending_audit', 'dissent must be outvoted');
    assert((await good2.c.auditAnswer(id, big.checkpoint)).status === 'final', 'outvoted');
    const huge: Receipt = { ...r, tick: 3, data: { add: { gold: 2 ** 52 } } };
    await j[0]!.c.submitBatch({ receipts: [huge], members: keys, signatures: j.map((x) => signBatch(x.k.secretKey, x.k.publicKey, [huge])) });
    assert((await me.c.assets()).balances.gold === 5010, 'amounts above the per-operation cap are refused');
    await expectError(me.c.sell('x', { currency: 'gold', amount: 2 ** 53 }), 'bad_request');
    // Unsafe integers would hash differently in JavaScript and PHP: refused everywhere.
    await expectError(j[0]!.c.call('POST', '/receipts/batch', JSON.parse(`{"receipts":[{"kind":"x","player":"p","data":{"n":9007199254740993},"sector":1,"tick":1,"checkpoint":"c","value":1}],"signatures":[],"members":["${keys[0]}"]}`)), 'bad_request');
  });

  await check('erasing the account re-authenticates under the password brake', async () => {
    const { c } = await user();
    for (let i = 0; i < 5; i++) await expectError(c.call('DELETE', '/me', { confirm: 'DELETE', password: `wrong-${i}-password` }), 'invalid_credentials');
    await expectError(c.call('DELETE', '/me', { confirm: 'DELETE', password: 'a-good-password' }), 'locked'); // even the right one, for now
    assert((await c.me()).id.length > 0, 'still there');
  });

  await check('the password brake counts the attempts made at once', async () => {
    const email = `brake${uniq()}@test.dev`;
    await o.client().register(email, 'a-good-password');
    const said = await Promise.all(Array.from({ length: 12 }, (_, i) => codeOf(o.client().login(email, `wrong-${i}-password`))));
    assert(said.filter((x) => x === 'invalid_credentials').length === 5 && said.filter((x) => x === 'locked').length === 7, said.join());
  });

  await check('an erased account leaves its rooms at once', async () => {
    const a = await user(), b = await user(), type = o.rooms ? 'duel' : 'default';
    const { room } = await a.c.createRoom(a.k.publicKey, { type, visibility: 'private' });
    await b.c.joinRoom(b.k.publicKey, { code: room.code });
    await a.c.call('DELETE', '/me', { confirm: 'DELETE', password: 'a-good-password' });
    const left = (await b.c.room(room.id)).room;
    assert(left.owner === b.id && left.members.length === 1, JSON.stringify(left));
  });

  await check('privacy: export and erase my data', async () => {
    const email = `gdpr${uniq()}@test.dev`;
    const c = o.client();
    const acc = (await c.register(email, 'a-good-password')).account;
    await c.save(0, { nickname: 'Ana' });
    await c.sharedPut(`player:${acc.id}`, 'house', 0, { walls: 4 });
    await c.sharedPut(`player:${acc.id}:garden`, 'bed', 0, { roses: 2 });
    const ex = await c.exportMe();
    assert((ex.account as { email: string }).email === email && (ex.save as { data: { nickname: string } }).data.nickname === 'Ana', 'export');
    const sh = ex.shared as { space: string; key: string }[];
    assert(JSON.stringify(sh.map((x) => `${x.space}/${x.key}`)) === JSON.stringify([`player:${acc.id}/house`, `player:${acc.id}:garden/bed`]), `own spaces in the export ${JSON.stringify(sh)}`);
    await expectError(c.deleteMe('wrong-password'), 'invalid_credentials');
    assert((await c.deleteMe('a-good-password')).deleted === true, 'deleted');
    await c.me().then(() => { throw new Error('still logged in'); }, (e) => assert(e instanceof HubError && ['unauthorized', 'banned'].includes(e.code), 'session revoked'));
    await expectError(o.client().login(email, 'a-good-password'), 'invalid_credentials');
    const again = await o.client().register(email, 'a-good-password');
    assert(again.account.id !== acc.id, 'the email is free again (personal data erased)');
    if (o.adminToken) await expectError(o.client().adminBan(o.adminToken, acc.id, false), 'not_found'); // there is no such account
    const other = o.client();
    await other.register(`gdpr-reader${uniq()}@test.dev`, 'a-good-password');
    assert((await other.sharedGet(`player:${acc.id}`, 'house')).version === 0 && (await other.sharedList(`player:${acc.id}:garden`)).entries.length === 0, 'own spaces erased');
  });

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

  if (o.adminToken) {
    await check('admin: ban revokes access', async () => {
      const { c, id } = await user();
      await expectError(o.client().adminBan('wrong-token', id, true), 'forbidden');
      await o.client().adminBan(o.adminToken!, id, true);
      await c.me().then(
        () => {
          throw new Error('banned user still has access');
        },
        (e) => assert(e instanceof HubError && ['unauthorized', 'banned'].includes(e.code), 'denied'),
      );
      const g = await o.client().adminGrant(o.adminToken!, (await user()).id, { add: { gold: 5 }, entitle: { beta: 0 } });
      assert(g.balances.gold === 5 && g.entitlements.beta === null, 'admin grant');
      const flags = await o.client().adminFlags(o.adminToken!);
      assert(Array.isArray(flags.flags), 'flags list');
    });
  }

  if (o.adminToken) await check('admin: who is online, with what each player says about its connections, staff only', async () => {
    const T = o.adminToken!;
    const room = `online-${uniq()}`.slice(0, 64);
    const [a, b] = [await user(), await user()];
    await a.c.announce(room, a.k.publicKey, 'd=m;r=host;l=1;s=0;t=1;b=0;n=0;h=0;x=0;c=0;w=0');
    await b.c.announce(room, b.k.publicKey);
    await expectError(a.c.announce(room, a.k.publicKey, 'd=m;<script>'), 'bad_request'); // only the note's own characters
    await expectError(a.c.poll(room, a.k.publicKey, 0, 0, { info: 'x'.repeat(121) }), 'bad_request');
    await expectError(a.c.adminOnline(undefined), 'forbidden'); // a player is not staff
    await expectError(o.client().adminOnline('wrong-token'), 'forbidden');
    // Straight to this room: `after` is a position (room/key), and '/' sorts before every key.
    const page = await o.client().adminOnline(T, `${room}/`, 1);
    assert(page.total >= 2 && page.players.length === 1 && page.next !== null, 'a page of one');
    const next = await o.client().adminOnline(T, page.next!, 1);
    const mine = [...page.players, ...next.players].filter((p) => p.room === room);
    const keys = [a.k.publicKey, b.k.publicKey].sort();
    assert(mine.length === 2 && mine[0]!.peer === keys[0] && mine[1]!.peer === keys[1], 'by room, then key');
    const pa = mine.find((p) => p.peer === a.k.publicKey)!;
    const pb = mine.find((p) => p.peer === b.k.publicKey)!;
    assert(pa.account === a.id && pa.guest === false && pa.info === 'd=m;r=host;l=1;s=0;t=1;b=0;n=0;h=0;x=0;c=0;w=0', 'the note');
    assert(pb.account === b.id && pb.info === '', 'no note');
    await a.c.leave(room, a.k.publicKey);
    const after = await o.client().adminOnline(T, `${room}/`, 2);
    assert(!after.players.some((p) => p.peer === a.k.publicKey), 'gone once it leaves');
  });

  if (o.adminToken) await check('staff: roles and permissions, mute, kick, temporary bans, maintenance, client version, staff log', async () => {
    const T = o.adminToken!;
    const signUp = async () => {
      const email = `s${uniq()}@test.dev`;
      const c = o.client();
      const r = await c.register(email, 'a-good-password');
      return { c, id: r.account.id, relogin: async () => { await c.login(email, 'a-good-password'); } };
    };
    const mod = await signUp(), gm = await signUp(), player = await signUp(), other = await signUp(), tester = await signUp();
    assert((await o.client().adminRoles(T, mod.id, ['moderator', 'moderator'])).roles.join() === 'moderator', 'roles are set, once');
    await o.client().adminRoles(T, gm.id, ['gm']);
    await o.client().adminRoles(T, tester.id, ['tester']);
    await expectError(mod.c.me(), 'unauthorized'); // a role change ends the sessions
    await mod.relogin(); await gm.relogin(); await tester.relogin();
    assert((await mod.c.me()).roles.join() === 'moderator', 'me shows the roles');
    await expectError(o.client().adminRoles(T, player.id, ['Bad Role']), 'bad_request');
    // Permissions: a moderator mutes and kicks, but cannot grant, give roles, or touch other staff.
    await expectError(player.c.adminMute(undefined, other.id, Date.now() + 60_000), 'forbidden');
    await expectError(mod.c.adminGrant(undefined, player.id, { add: { gold: 1 } }), 'forbidden');
    await expectError(mod.c.adminRoles(undefined, player.id, ['admin']), 'forbidden');
    await expectError(mod.c.adminKick(undefined, gm.id), 'forbidden');
    await expectError(mod.c.call('POST', '/admin/mute', { accountId: player.id, until: 1 }, { 'x-admin-token': 'wrong' }), 'forbidden');
    assert((await mod.c.adminMute(undefined, player.id, Date.now() + 60_000)).mutedUntil > 0, 'muted');
    await expectError(player.c.sendChannelMessage('global', 'hello'), 'muted');
    await mod.c.adminMute(undefined, player.id, 0);
    await player.c.sendChannelMessage('global', 'hello again');
    // It judges players, not staff, nor what was decided about itself; and does with it only what it may do without it.
    await expectError(mod.c.adminVerdict(undefined, { account: player.id, kind: 'cheating', reason: 'x', undo: { since: 0 } }), 'forbidden');
    await expectError(mod.c.adminVerdict(undefined, { account: gm.id, kind: 'other', reason: 'x' }), 'forbidden');
    await expectError(player.c.adminReports(), 'forbidden');
    const warned = (await mod.c.adminVerdict(undefined, { account: player.id, kind: 'abuse', reason: 'Rude in chat' })).verdict!;
    assert(warned.by === mod.id && warned.until === undefined && !(await player.c.me()).banned, 'a warning');
    await mod.c.adminAppeal(undefined, warned.id, false, 'Not rude');
    const itself = (await o.client().adminVerdict(T, { account: mod.id, kind: 'other', reason: 'Careless' })).verdict!;
    await expectError(mod.c.adminAppeal(undefined, itself.id, false), 'forbidden');
    await mod.c.adminKick(undefined, player.id);
    await expectError(player.c.me(), 'unauthorized');
    await player.relogin();
    // A temporary ban ends by itself; a past end is refused.
    await expectError(mod.c.adminBan(undefined, player.id, true, Date.now() - 1), 'bad_request');
    const until = Date.now() + 1500;
    assert((await mod.c.adminBan(undefined, player.id, true, until)).banned, 'banned');
    await expectError(player.relogin(), 'banned');
    await new Promise((r) => setTimeout(r, Math.max(0, until - Date.now()) + 300));
    await player.relogin();
    assert(!(await player.c.me()).banned, 'the ban ran out');
    // Maintenance: everyone else is out at once and sign-ups stop; allowed roles and accounts stay.
    const edge = o.edgeClient && o.edgeRevokes ? { k: generateKeyPair(), t: '' } : null;
    if (edge) {
      await player.c.registerKey(edge.k.secretKey, edge.k.publicKey);
      edge.t = (await player.c.edgeTicket()).ticket;
    }
    try {
      await expectError(mod.c.adminStatus(undefined, { maintenance: true }), 'forbidden');
      const st = await gm.c.adminStatus(undefined, { maintenance: true, message: '  Back at 18:00 ', allowRoles: ['gm', 'tester'], allowAccounts: [other.id], clientVersion: '1.4.0' });
      assert(st.maintenance && st.message === 'Back at 18:00' && st.clientVersion === '1.4.0', 'status after the change');
      const pub = await o.client().status();
      assert(pub.maintenance && pub.message === 'Back at 18:00' && pub.rev === st.rev, 'public status');
      assert((await o.client().health()).st === st.rev, 'health carries the revision');
      await expectError(player.c.me(), 'maintenance');
      await expectError(player.relogin(), 'maintenance');
      if (edge) {
        await expectError(o.edgeClient!(edge.t).announce(`m-${uniq()}`, edge.k.publicKey), 'maintenance'); // edges follow the anchor hub
        const es = await o.edgeClient!(edge.t).status(); // and tell players connected only to them
        assert(es.maintenance && es.message === 'Back at 18:00', 'the edge hub shows the maintenance');
      }
      await expectError(o.client().register(`m${uniq()}@test.dev`, 'a-good-password'), 'maintenance');
      await tester.c.me();
      await other.c.me();
      await gm.c.me();
    } finally {
      await o.client().adminStatus(T, { maintenance: false, allowRoles: ['admin', 'gm', 'moderator'], allowAccounts: [], clientVersion: '' });
    }
    await player.c.me(); // the session still works after maintenance
    await expectError(gm.c.adminStatus(undefined, {}), 'bad_request');
    const { log } = await mod.c.adminLog();
    const mine = log.filter((e) => e.target === player.id);
    assert(mine.some((e) => e.action === 'mute' && e.actor === mod.id) && mine.some((e) => e.action === 'ban') && mine.some((e) => e.action === 'kick'), 'staff log');
  });

  if (o.adminToken) await check('staff page: what each may do, an account by its id, key or email, the newest flags first', async () => {
    const T = o.adminToken!, anon = o.client(), [u, other] = [await user(), await user()], email = `f${uniq()}@test.dev`, mod = o.client();
    const { account: { id } } = await mod.register(email, 'a-good-password');
    assert(canonicalJson(await anon.adminMe(T)) === '{"actor":"token","may":["*"]}', 'the token may everything');
    await expectError(anon.adminMe('not-the-token'), 'forbidden');
    await expectError(anon.adminMe(), 'forbidden');
    await expectError(mod.adminMe(), 'forbidden');
    await expectError(mod.adminAccount(undefined, u.id), 'forbidden');
    await anon.adminRoles(T, id, ['moderator', 'gm']);
    await mod.login(email, 'a-good-password');
    const me = await mod.adminMe();
    assert(me.actor === id && me.may.includes('judge') && me.may.join() === [...new Set(me.may)].sort().join(), `a moderator and gm ${me.may.join()}`);
    await anon.adminGrant(T, u.id, { add: { gold: 7 }, items: [{ kind: 'hat' }, { kind: 'hat' }] });
    await other.c.report(u.k.publicKey, 'abuse', 'shouts');
    await anon.adminMute(T, u.id, Date.now() + 600_000);
    const seen = await mod.adminAccount(undefined, u.id);
    assert(seen.account.id === u.id && seen.balances.gold === 7 && seen.items === 2 && seen.bannedUntil === null && seen.mutedUntil! > Date.now() && seen.reports?.total === 1 && seen.reports.latest[0]!.detail === 'shouts' && seen.verdicts!.length === 0, `the account ${JSON.stringify(seen)}`);
    assert((await mod.adminAccount(undefined, u.k.publicKey)).account.id === u.id && (await mod.adminAccount(undefined, ` ${email.toUpperCase()} `)).account.id === id, 'by its key, and by its email');
    const { verdict } = await mod.adminVerdict(undefined, { account: u.id, kind: 'abuse', reason: 'Shouts', until: 0 });
    const judged = await anon.adminAccount(T, u.id);
    assert(judged.bannedUntil === 0 && judged.account.banned && judged.reports === null && judged.verdicts!.map((v) => v.id).join() === verdict!.id, 'judged');
    for (const q of ['', ' ', 'x'.repeat(255)]) await expectError(anon.adminAccount(T, q), 'bad_request');
    for (const q of ['nobody', 'nobody@test.dev', 'f'.repeat(64)]) await expectError(anon.adminAccount(T, q), 'not_found');
    const { flags } = await anon.adminFlags(T);
    assert(flags.length > 1 && flags[0]!.account === u.id && flags.every((f, i) => !i || f.at <= flags[i - 1]!.at), 'the newest flags first');
  });

  if (o.adminToken) await check('publications: news, events, settings and notices in one signed document; versions, limits, permissions, gifts', async () => {
    const T = o.adminToken!, anon = o.client(), n = uniq(), key = await anon.hubKey();
    /** With those roles from now on (a change of roles ends the sessions). */
    const as = async (role?: string) => {
      const c = o.client(), email = `p${uniq()}@test.dev`, { account: { id } } = await c.register(email, 'a-good-password');
      const become = async (r: string) => (await anon.adminRoles(T, id, [r]), await c.login(email, 'a-good-password'));
      if (role) await become(role);
      return { c, id, become };
    };
    const [gm, mod, player] = [await as('gm'), await as('moderator'), await as()];
    const news = { id: `news-${n}`, type: 'news' as const, title: { en: ' Hello\n', es: 'Hola \u202e' }, body: 'One\r\n\r\nTwo ', content: { big: 0.1, deep: { a: [], b: {} }, text: 'ñ / 漢 😀' } };
    // Who may: `announce` for what is read and for events, `config` for settings, `grant` too with a gift.
    await expectError(mod.c.adminPublish(undefined, news), 'forbidden');
    await expectError(player.c.adminPublish(undefined, news), 'forbidden');
    await expectError(gm.c.adminPublish(undefined, { id: `c-${n}`, type: 'config', content: { a: 1 } }), 'forbidden');
    await expectError(mod.c.adminPublications(), 'forbidden');
    const before = await anon.publications(), st = await anon.status();
    const p = await gm.c.adminPublish(undefined, news);
    assert(p.version === 1 && canonicalJson(p.title) === '{"en":"Hello","es":"Hola"}' && p.body === 'One\n\nTwo' && p.until === undefined && !('audience' in p), `cleaned ${JSON.stringify(p)}`);
    const now = await anon.status();
    assert(now.rev > st.rev && now.published >= p.from && now.published > before.at, 'the status says there is something newer');
    const doc = await anon.publications(before);
    assert(doc.at >= now.published && verifyPublications(key, doc) && canonicalJson(doc.list.find((x) => x.id === p.id)) === canonicalJson(p), 'in the document, signed');
    const same = await anon.call<Partial<Publications>>('GET', `/publications?have=${doc.at}`);
    assert(!('list' in same) && verifyPublications(key, { ...same, list: doc.list }), 'the same list is not sent again');
    // A new version replaces it; it keeps its type.
    const p2 = await gm.c.adminPublish(undefined, { id: p.id, type: 'news', body: 'New' });
    assert(p2.version === 2 && (await anon.publications(doc)).list.filter((x) => x.id === p.id && (x.until ?? Infinity) > p2.from).map((x) => x.version).join() === '2', 'version 2 goes on alone');
    await expectError(gm.c.adminPublish(undefined, { id: p.id, type: 'notice', body: 'x' }), 'conflict');
    // An event and a setting start a minute later at the earliest, and end the same way.
    const t = p2.from, ev = { id: `ev-${n}`, type: 'event' as const, until: t + 7_200_000, title: 'XP', content: { xp: 2 }, audience: { percent: 12.5, languages: ['es'], tags: ['country:es'] } };
    const e1 = await gm.c.adminPublish(undefined, { ...ev, from: t - 5000 });
    assert(e1.from >= t + 60_000 && e1.from < t + 120_000 && canonicalJson(e1.audience) === canonicalJson(ev.audience), 'a minute later');
    const far = await gm.c.adminPublish(undefined, { ...ev, id: `far-${n}`, from: t + 7_000_000 });
    const d2 = await anon.publications();
    assert(d2.list.some((x) => x.id === e1.id) && !d2.list.some((x) => x.id === far.id) && d2.next !== undefined && d2.next <= far.from - 3_600_000 && verifyPublications(key, d2), 'an hour before it starts, never sooner');
    const mine = async () => (await gm.c.adminPublications()).publications.filter((x) => x.id.endsWith(`-${n}`)).map((x) => `${x.id.split('-')[0]} ${x.version}`).join();
    assert(await mine() === 'news 1,news 2,ev 1,far 1', `in the order they start ${await mine()}`);
    const e2 = await gm.c.adminPublish(undefined, { ...ev, from: e1.from + 600_000 });
    assert(e2.version === 2 && (await anon.publications()).list.find((x) => x.id === e1.id && x.version === 1)?.until === e2.from, 'the one before goes on until then');
    await gm.c.adminWithdraw(undefined, far.id);
    await gm.c.adminWithdraw(undefined, p.id);
    await expectError(gm.c.adminWithdraw(undefined, far.id), 'not_found');
    await expectError(gm.c.adminWithdraw(undefined, p.id), 'not_found');
    const c1 = await anon.adminPublish(T, { id: `rates-${n}`, type: 'config', content: { a: 1, 'b.c': [1.5, null, 'x'] } });
    await expectError(gm.c.adminWithdraw(undefined, c1.id), 'forbidden');
    await anon.adminWithdraw(T, c1.id);
    const gone = (await anon.publications()).list.filter((x) => x.id === c1.id);
    assert(gone.every((x) => x.until !== undefined && x.until > c1.from), 'withdrawn: over a minute after it starts');
    assert(await mine() === `news 1,news 2,ev 1,${gone.length ? 'rates 1,' : ''}ev 2`, `withdrawn, kept while they went on ${await mine()}`);
    // What is not right says so.
    const bad: Record<string, unknown>[] = [
      { ...news, id: 'a b' }, { ...news, id: '' }, { ...news, type: 'other' }, { id: `x-${n}`, type: 'news' }, { id: `x-${n}`, type: 'news', title: '  ' }, { ...news, title: 'x'.repeat(201) }, { ...news, body: 'x'.repeat(4001) },
      { ...news, title: { english: 'x' } }, { ...news, title: { en: '' } }, { ...news, title: 5 }, { ...news, untill: 5 }, { ...news, until: t - 1 }, { ...news, from: 1.5 }, { ...news, content: [1] },
      { ...ev, until: undefined }, { ...ev, until: t + 30_000 }, { ...ev, audience: { percent: 101 } }, { ...ev, audience: { percent: '5' } }, { ...ev, audience: { country: ['es'] } }, { ...ev, audience: { languages: [] } }, { ...ev, audience: { devices: ['web'] } }, { ...ev, audience: [] },
      { id: `x-${n}`, type: 'config' }, { id: `x-${n}`, type: 'config', content: { a: 1 }, gift: { add: { gold: 1 } } },
      { ...news, gift: {} }, { ...news, gift: { add: { gold: -1 } } }, { ...news, gift: { items: [{ kind: 'hat', uid: 'one' }] } }, { ...news, gift: { items: [{ kind: 'hat', uid: 'gift:0:0' }] } },
    ];
    for (const [i, x] of bad.entries()) await expectError(anon.adminPublish(T, x as never), 'bad_request').catch((err: Error) => { throw new Error(`bad ${i} ${JSON.stringify(x).slice(0, 90)}: ${err.message}`); });
    await expectError(anon.adminPublish(T, { ...news, content: { x: 'x'.repeat(16_300) } }), 'too_large');
    // A gift, once for each account; guests keep nothing, so they get none.
    const gift = { id: `gift-${n}`, type: 'notice' as const, body: 'Thanks', gift: { add: { gold: 7 }, items: [{ kind: 'hat' }, { kind: 'hat', attrs: { red: true } }] } };
    const had = (await player.c.assets()).balances.gold ?? 0;
    await gm.c.adminPublish(undefined, gift);
    assert(!(await player.c.claimedGifts()).ids.includes(gift.id), 'not claimed yet');
    const both = await Promise.all([player.c.claimGift(gift.id), player.c.claimGift(gift.id)]);
    assert(both.filter((x) => x.given).length === 1 && !(await player.c.claimGift(gift.id)).given, 'given once');
    const has = await player.c.assets();
    assert(has.balances.gold === had + 7 && has.items.filter((x) => x.kind === 'hat').length === 2, 'and only once');
    assert((await player.c.claimedGifts()).ids.includes(gift.id) && (await gm.c.adminPublications()).publications.find((x) => x.id === gift.id)?.claimed === 1, 'claimed by one');
    await expectError(player.c.claimGift(p.id), 'not_found');
    await expectError(anon.claimGift(gift.id), 'unauthorized');
    await gm.c.adminPublish(undefined, { ...gift, id: `vip-${n}`, audience: { roles: ['vip'], tags: ['anything'] } });
    await expectError(player.c.claimGift(`vip-${n}`), 'forbidden');
    await player.become('vip');
    assert((await player.c.claimGift(`vip-${n}`)).given, 'now it is');
    for (const id of [gift.id, `vip-${n}`, e1.id]) await gm.c.adminWithdraw(undefined, id);
    await expectError(player.c.claimGift(gift.id), 'not_found');
    const { log } = await gm.c.adminLog();
    assert(log.some((l) => l.action === 'publish' && l.target === `${gift.id} 1` && l.actor === gm.id) && log.some((l) => l.action === 'withdraw' && l.target === gift.id), 'staff log');
  });

  if (o.adminToken) await check('privacy: erasing a seller refunds the bidder; erasing a bidder reopens the auction', async () => {
    const T = o.adminToken!;
    const fund = async (amount: number) => { const u = await user(); await o.client().adminGrant(T, u.id, { add: { gold: amount } }); return u; };
    const seller = await user(), bidder = await fund(500), other = await fund(500);
    const item = async () => { const kind = `vase.${uniq()}`; return (await o.client().adminGrant(T, seller.id, { items: [{ kind }] })).items.find((x) => x.kind === kind)!.uid; };
    const l1 = await seller.c.sell(await item(), { currency: 'gold', amount: 100 }, { auction: { ms: 600_000 } });
    const l2 = await seller.c.sell(await item(), { currency: 'gold', amount: 100 }, { auction: { ms: 600_000 } });
    await bidder.c.bid(l1.id, 150);
    await other.c.bid(l2.id, 120);
    await other.c.call('DELETE', '/me', { confirm: 'DELETE', password: 'a-good-password' });
    const v2 = await seller.c.listing(l2.id);
    assert(v2.status === 'open' && v2.auction?.bid === null && v2.auction.minBid === 100, `the erased bidder's bid is gone ${JSON.stringify(v2.auction)}`);
    assert((await bidder.c.assets()).balances.gold === 350, 'bid held');
    await seller.c.call('DELETE', '/me', { confirm: 'DELETE', password: 'a-good-password' });
    assert((await bidder.c.assets()).balances.gold === 500, 'the bid comes back when the seller is erased');
    assert((await bidder.c.listing(l1.id)).status === 'cancelled', 'and the auction is over');
  });

  if (o.adminToken) await check('market: auctions with bids, buyout, refunds, notes and expiry', async () => {
    const T = o.adminToken!;
    const fund = async (amount: number) => { const u = await user(); await o.client().adminGrant(T, u.id, { add: { gold: amount } }); return u; };
    const seller = await user(), b1 = await fund(1000), b2 = await fund(1000);
    const feeBp = (await o.client().economyConfig()).marketFeeBp;
    const mk = async () => { const kind = `relic.${uniq()}`; return (await o.client().adminGrant(T, seller.id, { items: [{ kind }] })).items.find((x) => x.kind === kind)!.uid; };
    const relic = await mk();
    await expectError(seller.c.sell(relic, { currency: 'gold', amount: 100 }, { auction: { ms: 10 } }), 'bad_request');
    await expectError(seller.c.sell(relic, { currency: 'gold', amount: 100 }, { auction: { ms: 60_000, buyout: 100 } }), 'bad_request');
    const l = await seller.c.sell(relic, { currency: 'gold', amount: 100 }, { auction: { ms: 60_000, buyout: 900 }, note: '  Shiny relic ' });
    assert(l.auction?.minBid === 100 && l.auction.bid === null && l.auction.buyout === 900 && l.note === 'Shiny relic' && l.market === 'global', 'auction view');
    await expectError(seller.c.bid(l.id, 200), 'conflict');
    await expectError(b1.c.bid(l.id, 99), 'too_low');
    const poor = await fund(50);
    await expectError(poor.c.bid(l.id, 100), 'insufficient'); // more than it has
    assert((await poor.c.assets()).balances.gold === 50, 'nothing taken by a refused bid');
    await b1.c.bid(l.id, 100);
    assert((await b1.c.assets()).balances.gold === 900, 'the bid is held');
    await expectError(b2.c.bid(l.id, 104), 'too_low');
    const v = await b2.c.bid(l.id, 105);
    assert(v.auction?.bidder === b2.id && v.auction.minBid === 110, 'outbid');
    assert((await b1.c.listing(l.id)).auction?.bidder === null && (await seller.c.listing(l.id)).auction?.bidder === b2.id, 'the leader is shown only to the bidder and the seller');
    assert((await b1.c.assets()).balances.gold === 1000, 'the outbid bidder gets the money back');
    await b2.c.bid(l.id, 120); // raising your own bid only pays the difference
    assert((await b2.c.assets()).balances.gold === 880, 'raise');
    await expectError(seller.c.cancelListing(l.id), 'conflict');
    assert((await b1.c.market({ type: 'auction', limit: 200 })).listings.some((x) => x.id === l.id), 'auction filter');
    assert(!(await b1.c.market({ type: 'fixed', limit: 200 })).listings.some((x) => x.id === l.id), 'fixed filter');
    const won = await b1.c.buyListing(l.id);
    assert(won.status === 'sold' && won.buyer === b1.id && won.auction?.bid === 900, 'buyout');
    assert((await b2.c.assets()).balances.gold === 1000, 'buyout by someone else gives the leader the money back');
    assert((await b1.c.assets()).items.some((x) => x.uid === relic), 'buyout wins at once');
    assert((await seller.c.assets()).balances.gold === 900 - Math.floor((900 * feeBp) / 10_000), 'the seller gets the buyout less the fee');
    // Ends with the highest bid winning; ends without bids gives the item back.
    const r2 = await mk(), r3 = await mk();
    const a2 = await seller.c.sell(r2, { currency: 'gold', amount: 50 }, { auction: { ms: 1500 } });
    const a3 = await seller.c.sell(r3, { currency: 'gold', amount: 50 }, { auction: { ms: 1500 } });
    await b2.c.bid(a2.id, 60);
    await expectError(b2.c.buyListing(a2.id), 'conflict'); // no buyout: only bids
    await new Promise((r) => setTimeout(r, 1700));
    const done = await b2.c.listing(a2.id);
    assert(done.status === 'sold' && done.buyer === b2.id, 'won at the end');
    assert((await b2.c.assets()).items.some((x) => x.uid === r2), 'the winner gets the item');
    assert((await seller.c.listing(a3.id)).status === 'expired', 'no bids: expired');
    await expectError(b1.c.bid(a3.id, 100), 'sold_out');
    await seller.c.sell(r3, { currency: 'gold', amount: 10 }); // the item is free again
  });

  if (o.money && o.adminToken) await check('money: currency rules, exchange, markets per zone', async () => {
    const T = o.adminToken!;
    const cfg = await o.client().economyConfig();
    assert(cfg.currencies.crystals?.earnable === false && cfg.exchange.length === 2 && cfg.markets.desert?.currencies?.[0] === 'sand', 'public config');
    const a = await user(), b = await user();
    await o.client().adminGrant(T, a.id, { add: { silver: 250, crystals: 10, sand: 100 } });
    await expectError(a.c.exchange('silver', 'gold', 250), 'bad_request');
    await expectError(a.c.exchange('silver', 'crystals', 100), 'not_found');
    await expectError(a.c.exchange('silver', 'gold', 300), 'insufficient');
    const ex = await a.c.exchange('silver', 'gold', 200);
    assert(ex.balances.silver === 50 && ex.balances.gold === 2, 'exchanged');
    await a.c.exchange('gold', 'silver', 1);
    assert((await a.c.assets()).balances.silver === 150, 'and back');
    // Gems: bought, never traded or earned.
    await expectError(a.c.offerTrade({ to: b.id, give: { currency: { crystals: 5 } }, get: {} }), 'not_accepted');
    await expectError(b.c.offerTrade({ to: a.id, give: {}, get: { currency: { crystals: 5 } } }), 'not_accepted');
    const it = (await o.client().adminGrant(T, a.id, { items: [{ kind: 'crystal.box' }] })).items.find((x) => x.kind === 'crystal.box')!.uid;
    await expectError(a.c.sell(it, { currency: 'crystals', amount: 5 }), 'not_accepted');
    const j = [await judge(), await judge(), await judge()];
    const mint: Receipt = { kind: 'grant', player: b.id, data: { add: { crystals: 1000 } }, sector: 1, tick: 1, checkpoint: `g-${uniq()}`, value: 1 };
    await j[0]!.c.submitBatch({ receipts: [mint], members: j.map((x) => x.k.publicKey), signatures: j.map((x) => signBatch(x.k.secretKey, x.k.publicKey, [mint])) });
    assert((await b.c.assets()).balances.crystals === undefined, 'receipts never add a currency that is not earnable');
    // A zone market: its own currency and fee, no auctions; unknown markets do not exist.
    await expectError(a.c.sell(it, { currency: 'gold', amount: 5 }, { market: 'desert' }), 'not_accepted');
    await expectError(a.c.sell(it, { currency: 'sand', amount: 5 }, { market: 'desert', auction: { ms: 60_000 } }), 'not_accepted');
    await expectError(a.c.sell(it, { currency: 'sand', amount: 5 }, { market: 'moon' }), 'not_found');
    const l = await a.c.sell(it, { currency: 'sand', amount: 50 }, { market: 'desert' });
    assert((await b.c.market({ market: 'desert', limit: 200 })).listings.some((x) => x.id === l.id), 'zone filter');
    assert(!(await b.c.market({ market: 'global', limit: 200 })).listings.some((x) => x.id === l.id), 'not in the global market');
    await o.client().adminGrant(T, b.id, { add: { sand: 50 } });
    await b.c.buyListing(l.id);
    assert((await a.c.assets()).balances.sand === 145, 'zone fee (10%)');
    // A market's own auction rules, and the game's own policy.
    const box = (await o.client().adminGrant(T, a.id, { items: [{ kind: 'fast.box' }] })).items.find((x) => x.kind === 'fast.box')!.uid;
    await expectError(a.c.sell(box, { currency: 'gold', amount: 100 }, { market: 'fast', note: 'hi' }), 'bad_request');
    await expectError(a.c.sell(box, { currency: 'gold', amount: 100 }, { market: 'fast', auction: { ms: 120_000 } }), 'bad_request');
    const fast = await a.c.sell(box, { currency: 'gold', amount: 100 }, { market: 'fast', auction: { ms: 30_000 } });
    await o.client().adminGrant(T, b.id, { add: { gold: 500 } });
    assert((await b.c.bid(fast.id, 100)).auction?.minBid === 110, 'a 10% step on that market');
    const cursed = (await o.client().adminGrant(T, a.id, { items: [{ kind: 'cursed.ring' }] })).items.find((x) => x.kind === 'cursed.ring')!.uid;
    await expectError(a.c.sell(cursed, { currency: 'gold', amount: 5 }), 'cursed_item');
    await expectError(a.c.offerTrade({ to: b.id, give: { items: [cursed] }, get: {} }), 'cursed_item');
  });

  if (o.adminToken && o.leadRole) await check('staff: nobody hands out more than they have, and admins are never locked out', async () => {
    const T = o.adminToken!;
    const signUp = async () => {
      const email = `l${uniq()}@test.dev`;
      const c = o.client();
      const r = await c.register(email, 'a-good-password');
      return { c, id: r.account.id, relogin: async () => { await c.login(email, 'a-good-password'); } };
    };
    const lead = await signUp(), gm = await signUp(), p = await signUp(), q = await signUp(), boss = await signUp();
    await o.client().adminRoles(T, lead.id, ['lead']);
    await o.client().adminRoles(T, gm.id, ['gm']);
    await o.client().adminRoles(T, boss.id, ['admin']);
    await lead.relogin(); await boss.relogin();
    await expectError(lead.c.adminRoles(undefined, p.id, ['moderator']), 'forbidden'); // ban and flags are not the lead's
    await expectError(lead.c.adminRoles(undefined, p.id, ['admin']), 'forbidden');
    await expectError(lead.c.adminRoles(undefined, gm.id, []), 'forbidden');           // other staff: admins only
    assert((await lead.c.adminRoles(undefined, p.id, ['tester'])).roles.join() === 'tester', 'a role without permissions');
    assert((await lead.c.adminRoles(undefined, q.id, ['lead'])).roles.join() === 'lead', 'the same permissions');
    try {
      await o.client().adminStatus(T, { maintenance: true, allowRoles: ['tester'], allowAccounts: [] });
      await boss.c.me(); // an admin is never locked out
      await expectError(lead.c.me(), 'maintenance');
    } finally {
      await o.client().adminStatus(T, { maintenance: false, allowRoles: ['admin', 'gm', 'moderator'] });
    }
  });

  if (o.lowerBoards) await check('leaderboards where the lowest score wins (lap times)', async () => {
    const a = await user(), b = await user(), j = [await judge(), await judge(), await judge()];
    const board = `laps.${uniq()}`;
    const post = async (player: string, score: number) => {
      const r: Receipt = { kind: 'score', player, data: { board, score }, sector: 1, tick: 1, checkpoint: `lap-${uniq()}`, value: 1 };
      await j[0]!.c.submitBatch({ receipts: [r], members: j.map((x) => x.k.publicKey), signatures: j.map((x) => signBatch(x.k.secretKey, x.k.publicKey, [r])) });
    };
    await post(a.id, 6200); await post(a.id, 5900); await post(a.id, 6100); await post(b.id, 6000);
    const { entries } = await a.c.leaderboard(board);
    assert(entries.map((e) => `${e.player === a.id ? 'a' : 'b'}:${e.score}`).join() === 'a:5900,b:6000', `best (lowest) time first: ${JSON.stringify(entries)}`);
  });

  if (o.sumBoards) await check('leaderboards that add up (kills): each receipt once, only whole numbers from 1 to 10^12', async () => {
    const a = await user(), b = await user(), j = [await judge(), await judge(), await judge()];
    const board = `kills.${uniq()}`;
    const post = async (player: string, score: unknown, r: Receipt = { kind: 'score', player, data: { board, score }, sector: 1, tick: 1, checkpoint: `kill-${uniq()}`, value: 1 }) => {
      await j[0]!.c.submitBatch({ receipts: [r], members: j.map((x) => x.k.publicKey), signatures: j.map((x) => signBatch(x.k.secretKey, x.k.publicKey, [r])) });
      return r;
    };
    const first = await post(a.id, 3);
    await post(a.id, 5); await post(b.id, 7);
    // The same receipt again, and what is not a whole number from 1 to 10^12: nothing more.
    await post(a.id, 3, first);
    for (const bad of [0, -5, 1.5, 2e12, '9']) await post(a.id, bad);
    const { entries } = await a.c.leaderboard(board);
    assert(entries.map((e) => `${e.player === a.id ? 'a' : 'b'}:${e.score}`).join() === 'a:8,b:7', `added up: ${JSON.stringify(entries)}`);
  });

  await check('ice: signed-in players get the STUN/TURN servers; TURN passwords are per account and expire', async () => {
    await expectError(o.client().call('GET', '/ice'), 'unauthorized');
    const a = await user();
    const got = await a.c.iceServers();
    assert(Array.isArray(got.iceServers) && typeof got.ttl === 'number', `shape: ${JSON.stringify(got)}`);
    for (const s of got.iceServers)
      assert(Array.isArray(s.urls) && s.urls.length > 0 && s.urls.every((u) => /^(stun|stuns|turn|turns):/.test(u)), `urls: ${JSON.stringify(s)}`);
    if (!o.ice) return;
    const stun = got.iceServers.filter((s) => s.urls.every((u) => u.startsWith('stun')));
    assert(JSON.stringify(stun.map((s) => s.urls).flat()) === JSON.stringify(o.ice.stun), `STUN as configured: ${JSON.stringify(stun)}`);
    if (o.ice.provider) {
      // TURN from a provider: per account, the same ones while they are fresh (one call to the
      // provider per player, not per request), and the provider's key never in the answer.
      const p = o.ice.provider;
      const mine = got.iceServers.find((s) => JSON.stringify(s.urls) === JSON.stringify(p.urls));
      assert(!!mine && !!mine.username && !!mine.credential, `provider TURN with credentials: ${JSON.stringify(got)}`);
      assert(got.ttl > 0, `a ttl with provider credentials: ${got.ttl}`);
      const again = (await a.c.iceServers()).iceServers.find((s) => JSON.stringify(s.urls) === JSON.stringify(p.urls));
      assert(again?.username === mine!.username && again?.credential === mine!.credential, 'cached per account');
      const b = await user();
      const theirs = (await b.c.iceServers()).iceServers.find((s) => JSON.stringify(s.urls) === JSON.stringify(p.urls));
      assert(!!theirs && theirs.credential !== mine!.credential, 'per account');
      assert(!JSON.stringify(got).includes(p.secret), 'the provider key never leaves the hub');
    }
    const turn = got.iceServers.find((s) => s.urls.some((u) => u.startsWith('turn')) && !(o.ice!.provider && JSON.stringify(s.urls) === JSON.stringify(o.ice!.provider.urls)));
    if (!o.ice.turn) return assert(!turn && (o.ice.provider || got.ttl === 0), 'no TURN when none is configured');
    assert(!!turn && JSON.stringify(turn.urls) === JSON.stringify(o.ice.turn.urls), `TURN as configured: ${JSON.stringify(turn)}`);
    assert(o.ice.provider ? got.ttl <= o.ice.turn.ttl && got.ttl > 0 : got.ttl === o.ice.turn.ttl, `ttl ${got.ttl}`);
    const [expiry, account] = (turn!.username ?? '').split(':');
    assert(account === a.id, `the username names the account: ${turn!.username}`);
    const left = Number(expiry) - Date.now() / 1000;
    assert(left > o.ice.turn.ttl - 120 && left < o.ice.turn.ttl + 120, `expires in about ttl: ${left}`);
    // The password is coturn's: base64(HMAC-SHA1(secret, username)).
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(o.ice.turn.secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(turn!.username)));
    assert(turn!.credential === btoa(String.fromCharCode(...mac)), 'the password matches the secret');
    // Another player gets its own username and password.
    const b = await user();
    const other = (await b.c.iceServers()).iceServers.find((s) => JSON.stringify(s.urls) === JSON.stringify(o.ice!.turn!.urls));
    assert(other!.username!.endsWith(`:${b.id}`) && other!.credential !== turn!.credential, 'per account');
  });

  if (o.roomCap) await check('rooms: a game\'s mesh and its open world hold more than the 64 players of any other room', async () => {
    const game = uniq().slice(0, 40), keys = [];
    for (let i = 0; i < 22; i++) {
      const u = await user();
      keys.push([u.c, u.k.publicKey] as const);
      for (let device = 1; device < 3; device++) {
        const k = generateKeyPair();
        await u.c.registerKey(k.secretKey, k.publicKey);
        keys.push([u.c, k.publicKey] as const);
      }
    }
    for (const room of [`m:${game}`, `w:${game}`]) {
      let n = 0;
      for (const [c, k] of keys) n = (await c.announce(room, k)).n ?? 0;
      assert(n === 66, `${room} holds ${n}`);
    }
  });

  if (o.roomCap) await check('rooms: a full signalling room refuses newcomers (room_full), never those already in', async () => {
    const { prefix, max } = o.roomCap!;
    const room = `${prefix}${uniq()}`.slice(0, 64);
    const inside = [];
    for (let i = 0; i < max; i++) {
      const u = await user();
      await u.c.announce(room, u.k.publicKey);
      inside.push(u);
    }
    const late = await user();
    await expectError(late.c.announce(room, late.k.publicKey), 'room_full');
    await expectError(late.c.poll(room, late.k.publicKey, 0), 'room_full'); // polling does not get it in either
    await inside[0]!.c.announce(room, inside[0]!.k.publicKey); // those inside stay, announcing again
    await inside[0]!.c.poll(room, inside[0]!.k.publicKey, 0);
    // Other rooms are not affected.
    await late.c.announce(`free${uniq()}`.slice(0, 64), late.k.publicKey);
    // Someone leaves: the place is free at once.
    await inside[0]!.c.leave(room, inside[0]!.k.publicKey);
    await late.c.announce(room, late.k.publicKey);
  });

  const seated = (j: RoomJoin): RoomEntry => {
    if (!('seat' in j)) throw new Error(`expected a seat, got waiting place ${j.waiting.position}`);
    return j;
  };
  const waits = (j: RoomJoin, position: number) => assert('waiting' in j && j.waiting.position === position, `expected waiting place ${position}, got ${JSON.stringify(j)}`);

  await check('rooms: a room with seats signed by the hub; enter by code, list, leave, closed when empty', async () => {
    const type = o.rooms ? 'duel' : 'default';
    const [a, b] = [await user(), await user()];
    const key = await a.c.hubKey();
    assert(/^[0-9a-f]{64}$/.test(key), 'GET /v1/key');
    const made = await a.c.createRoom(a.k.publicKey, { type, settings: { map: 'dunes', n: 3 } });
    const r = made.room;
    assert(r.type === type && r.visibility === 'public' && r.owner === a.id && !r.locked && r.rev >= 1, `room ${JSON.stringify(r)}`);
    assert(/^[A-HJ-NP-Z2-9]{6}$/.test(r.code) && /^[0-9a-f]{16}$/.test(r.id), 'id and code');
    assert(verifySeat(key, made.seat, r.id, a.k.publicKey), 'the owner\'s seat verifies');
    const j = seated(await b.c.joinRoom(b.k.publicKey, { code: r.code.toLowerCase() }));
    assert(verifySeat(key, j.seat, r.id, b.k.publicKey) && !verifySeat(key, j.seat, r.id, a.k.publicKey), 'a seat is for one player');
    assert(j.room.members.map((m) => m.account).join() === `${a.id},${b.id}` && j.room.members.every((m) => !m.away), 'members, oldest first');
    const again = seated(await b.c.joinRoom(b.k.publicKey, { code: r.code })); // asking again just renews
    assert(again.room.members.length === 2, 'no second place for the same account');
    const listed = (await b.c.rooms(type, { map: 'dunes', n: 3 })).rooms.find((x) => x.id === r.id);
    assert(listed && listed.players === 2 && listed.code === r.code, `listed ${JSON.stringify(listed)}`);
    assert(!(await b.c.rooms(type, { map: 'snow' })).rooms.some((x) => x.id === r.id), 'filtered out');
    assert((await b.c.renewSeat(r.id, b.k.publicKey)).seat.player === b.k.publicKey, 'renewed');
    // An account is in a room once, where it entered last: another device, or another tab of the same
    // one, takes its place; the one before can neither renew it nor give it up.
    const phone = o.client(), k = generateKeyPair();
    await phone.login(b.email, b.password);
    await phone.registerKey(k.secretKey, k.publicKey);
    const moved = seated(await phone.joinRoom(k.publicKey, { code: r.code }));
    assert(moved.seat.player === k.publicKey && moved.room.members.length === 2 && moved.room.members.some((m) => m.account === b.id && m.player === k.publicKey) && moved.room.rev > again.room.rev, 'the place is on the phone now');
    await expectError(b.c.renewSeat(r.id, b.k.publicKey), 'elsewhere');
    await b.c.leaveRoom(r.id);
    assert((await phone.renewSeat(r.id, k.publicKey)).room.members.length === 2, 'leaving there does not take it from here');
    const tab = o.client();
    await tab.login(b.email, b.password);
    seated(await tab.joinRoom(k.publicKey, { code: r.code }));
    await expectError(phone.renewSeat(r.id, k.publicKey), 'elsewhere');
    seated(await b.c.joinRoom(b.k.publicKey, { code: r.code })); // back on the first: its place again
    await expectError(b.c.createRoom(a.k.publicKey, { type }), 'forbidden'); // someone else's key
    await expectError(b.c.createRoom(b.k.publicKey, { type: 'no-such-type' }), 'bad_request');
    await expectError(b.c.updateRoom(r.id, { map: 'x' }), 'forbidden'); // only the owner
    await b.c.leaveRoom(r.id);
    await expectError(b.c.renewSeat(r.id, b.k.publicKey), 'not_found');
    await a.c.leaveRoom(r.id);
    await expectError(a.c.room(r.id), 'not_found');
    await expectError(b.c.joinRoom(b.k.publicKey, { code: r.code }), 'not_found');
  });

  if (o.rooms) {
    await check('rooms: a full room has a waiting list; two asking for the last seat at once: one gets it', async () => {
      const [a, b, c, d] = [await user(), await user(), await user(), await user()];
      const r = (await a.c.createRoom(a.k.publicKey, { type: 'duel' })).room;
      const both = await Promise.all([b.c.joinRoom(b.k.publicKey, { code: r.code }), c.c.joinRoom(c.k.publicKey, { code: r.code })]);
      assert(both.filter((x) => 'seat' in x).length === 1 && both.filter((x) => 'waiting' in x).length === 1, `one seat, one waits: ${JSON.stringify(both)}`);
      const [inside, waiting] = 'seat' in both[0]! ? [b, c] : [c, b];
      waits(await d.c.joinRoom(d.k.publicKey, { code: r.code }), 2);
      assert((await a.c.room(r.id)).room.waiting === 2, 'two waiting');
      await inside.c.leaveRoom(r.id);
      waits(await d.c.joinRoom(d.k.publicKey, { code: r.code }), 2); // the place is for the first one waiting
      seated(await waiting.c.joinRoom(waiting.k.publicKey, { code: r.code }));
      waits(await d.c.joinRoom(d.k.publicKey, { code: r.code }), 1);
      await d.c.leaveRoom(r.id); // leaving the waiting list
      assert((await a.c.room(r.id)).room.waiting === 0, 'left the list');
    });

    await check('rooms: when the owner leaves, the player there longest owns it; a persistent room keeps its owner', async () => {
      const [a, b, c] = [await user(), await user(), await user()];
      const r = (await a.c.createRoom(a.k.publicKey, { type: 'duel', visibility: 'private' })).room;
      seated(await b.c.joinRoom(b.k.publicKey, { code: r.code }));
      await a.c.leaveRoom(r.id);
      const v = (await b.c.room(r.id)).room;
      assert(v.owner === b.id && v.members.length === 1, `new owner ${JSON.stringify(v)}`);
      await c.c.createGuild(`G${uniq()}`.slice(0, 20));
      const hall = (await c.c.createRoom(c.k.publicKey, { type: 'hall', invite: [a.id] })).room;
      assert(hall.visibility === 'guild' && hall.persistent && hall.invited.join() === a.id, `hall ${JSON.stringify(hall)}`);
      seated(await a.c.joinRoom(a.k.publicKey, { code: hall.code })); // invited by name
      await c.c.leaveRoom(hall.id);
      const kept = (await a.c.room(hall.id)).room;
      assert(kept.owner === c.id && kept.members.length === 1, 'the persistent room keeps its owner');
      await a.c.leaveRoom(hall.id);
      seated(await c.c.joinRoom(c.k.publicKey, { code: hall.code })); // kept when empty
      await expectError(a.c.createRoom(a.k.publicKey, { type: 'hall' }), 'forbidden'); // a guild room without a guild
    });

    await check('rooms: the owner kicks (a revocation peers check), bans, locks, hands over, edits settings', async () => {
      const [a, b, c] = [await user(), await user(), await user()];
      const key = await a.c.hubKey();
      const r = (await a.c.createRoom(a.k.publicKey, { type: 'duel', visibility: 'private' })).room;
      seated(await b.c.joinRoom(b.k.publicKey, { code: r.code }));
      await expectError(b.c.kickFromRoom(r.id, a.k.publicKey), 'forbidden');
      await expectError(a.c.kickFromRoom(r.id, a.k.publicKey), 'bad_request'); // not oneself
      const { revoked } = await a.c.kickFromRoom(r.id, b.k.publicKey);
      assert(verifyRevocation(key, revoked, r.id) && revoked.player === b.k.publicKey && !verifyRevocation(key, { ...revoked, before: revoked.before + 1 }, r.id), 'signed revocation');
      const v = (await a.c.room(r.id)).room;
      assert(v.revoked.length === 1 && v.revoked[0]!.sig === revoked.sig && v.members.length === 1, 'listed in the room');
      await expectError(b.c.renewSeat(r.id, b.k.publicKey), 'not_found');
      seated(await b.c.joinRoom(b.k.publicKey, { code: r.code })); // no ban: may come back
      await a.c.kickFromRoom(r.id, b.id, true); // by account, with a ban
      await expectError(b.c.joinRoom(b.k.publicKey, { code: r.code }), 'room_banned');
      assert((await a.c.lockRoom(r.id)).room.locked, 'locked');
      await expectError(c.c.joinRoom(c.k.publicKey, { code: r.code }), 'room_locked');
      await a.c.lockRoom(r.id, false);
      seated(await c.c.joinRoom(c.k.publicKey, { code: r.code }));
      await expectError(a.c.transferRoom(r.id, 'f'.repeat(64)), 'not_found');
      assert((await a.c.transferRoom(r.id, c.k.publicKey)).room.owner === c.id, 'handed over');
      await expectError(a.c.lockRoom(r.id), 'forbidden');
      const edited = (await c.c.updateRoom(r.id, { mode: 'ranked', n: 1.5, on: true })).room;
      assert(edited.settings.mode === 'ranked' && edited.settings.n === 1.5 && edited.rev > v.rev, 'settings');
      await expectError(c.c.updateRoom(r.id, { big: 'x'.repeat(5000) }), 'too_large');
    });

    await check('rooms: friends, guild and invite rooms; invite links with uses; reserved places', async () => {
      const [a, b, c, d, e] = [await user(), await user(), await user(), await user(), await user()];
      await a.c.requestFriend(b.id);
      await b.c.requestFriend(a.id);
      const fr = (await a.c.createRoom(a.k.publicKey, { type: 'duel', visibility: 'friends' })).room;
      await expectError(c.c.joinRoom(c.k.publicKey, { code: fr.code }), 'forbidden');
      seated(await b.c.joinRoom(b.k.publicKey, { code: fr.code }));
      await expectError(b.c.roomLink(fr.id), 'forbidden'); // only the owner links a friends room
      const inv = (await a.c.createRoom(a.k.publicKey, { type: 'duel', visibility: 'invite', invite: [c.id] })).room;
      await expectError(d.c.joinRoom(d.k.publicKey, { code: inv.code }), 'forbidden');
      seated(await c.c.joinRoom(c.k.publicKey, { code: inv.code }));
      await c.c.leaveRoom(inv.id);
      const link = await a.c.roomLink(inv.id, { uses: 1, expiresIn: 600 });
      for (let i = 1; i < 100; i++) await a.c.roomLink(inv.id);
      await expectError(a.c.roomLink(inv.id), 'limit_reached');
      assert(/^[0-9a-f]{24}$/.test(link.link) && link.uses === 1 && link.until > Date.now() - 120_000, `link ${JSON.stringify(link)}`);
      seated(await d.c.joinRoom(d.k.publicKey, { link: link.link }));
      seated(await d.c.joinRoom(d.k.publicKey, { link: link.link })); // a member asking again
      await expectError(e.c.joinRoom(e.k.publicKey, { link: link.link }), 'limit_reached');
      await expectError(e.c.joinRoom(e.k.publicKey, { link: 'a'.repeat(24) }), 'not_found');
      const [o2, x, y] = [await user(), await user(), await user()];
      const trio = (await o2.c.createRoom(o2.k.publicKey, { type: 'trio' })).room;
      assert(trio.reserved === 1 && trio.visibility === 'private', 'trio');
      seated(await x.c.joinRoom(x.k.publicKey, { code: trio.code }));
      waits(await y.c.joinRoom(y.k.publicKey, { code: trio.code }), 1); // the third place is reserved
      await o2.c.inviteToRoom(trio.id, [e.id]);
      seated(await e.c.joinRoom(e.k.publicKey, { code: trio.code })); // invited: may use it
    });

    await check('rooms: spectators apart from players; quick play by type and mode; validation', async () => {
      const [a, b, c, d] = [await user(), await user(), await user(), await user()];
      const mode = `m${uniq()}`.slice(0, 20);
      const q1 = seated(await a.c.quickPlay(a.k.publicKey, 'duel', mode)).room;
      assert(q1.visibility === 'public' && q1.settings.mode === mode, 'a new public room for the mode');
      const watch = seated(await c.c.joinRoom(c.k.publicKey, { code: q1.code }, 'spectator'));
      assert(watch.seat.as === 'spectator' && watch.room.members.some((m) => m.account === c.id && m.as === 'spectator'), 'spectator seat');
      await expectError(d.c.joinRoom(d.k.publicKey, { code: q1.code }, 'spectator'), 'room_full');
      assert(seated(await b.c.quickPlay(b.k.publicKey, 'duel', mode)).room.id === q1.id, 'fills the open room (spectators apart)');
      const q3 = seated(await d.c.quickPlay(d.k.publicKey, 'duel', mode)).room;
      assert(q3.id !== q1.id, 'a full room is not handed out');
      assert(seated(await a.c.quickPlay(a.k.publicKey, 'duel', mode)).room.id === q1.id, 'already in one: that one');
      const listed = (await a.c.rooms('duel', { mode })).rooms.map((r) => r.id);
      assert(listed[0] === q1.id && listed[1] === q3.id, `fullest first ${JSON.stringify(listed)}`);
      await expectError(a.c.quickPlay(a.k.publicKey, 'trio'), 'bad_request'); // no public rooms of that type
      await expectError(a.c.createRoom(a.k.publicKey, { type: 'trio', visibility: 'public' }), 'bad_request');
      await expectError(a.c.createRoom(a.k.publicKey, { type: 'duel', max: 3 }), 'bad_request');
      await expectError(a.c.call('POST', '/rooms/join', { code: 'AB', peer: a.k.publicKey }), 'bad_request');
    });

    await check('rooms: the room of a match, one for all of its players and nobody else, however many ask at once', async () => {
      const q = `conf-${uniq()}`, [a, b, out] = [await user(), await user(), await user()];
      await a.c.findMatch(q, 2, 100);
      assert((await b.c.findMatch(q, 2, 100)).status === 'matched', 'matched');
      const [ra, rb] = (await Promise.all([a, b].map((u) => u.c.matchRoom(u.k.publicKey, 'duel')))).map((r) => seated(r).room);
      assert(ra!.id === rb!.id && ra!.code === rb!.code, `the same room ${JSON.stringify([ra, rb])}`);
      const room = (await a.c.room(ra!.id)).room;
      assert(room.visibility === 'invite' && room.max === 2 && !room.persistent && JSON.stringify(room.members.map((m) => m.account).sort()) === JSON.stringify([a.id, b.id].sort()), 'the two of them, by invitation');
      assert(seated(await b.c.matchRoom(b.k.publicKey, 'duel')).room.id === room.id, 'asked again: the same');
      await expectError(out.c.matchRoom(out.k.publicKey, 'duel'), 'not_found');
      await expectError(out.c.joinRoom(out.k.publicKey, { code: room.code }), 'forbidden');
      await expectError(a.c.matchRoom(a.k.publicKey, 'nothing'), 'bad_request');
      // Of another type: another room, with only whoever asked for it (kept by nobody once it is empty).
      const other = seated(await a.c.matchRoom(a.k.publicKey, 'hall')).room;
      assert(other.id !== room.id && !other.persistent && other.members.length === 1, 'another type, another room');
      const many = await Promise.all([1, 2, 3].map(() => user()));
      for (const u of many) await u.c.findMatch(`${q}-3`, 3);
      await expectError(many[0]!.c.matchRoom(many[0]!.k.publicKey, 'duel'), 'bad_request'); // a type with fewer places than players
    });

    if (o.adminToken) await check('rooms: staff list and close rooms', async () => {
      const a = await user();
      const r = (await a.c.createRoom(a.k.publicKey, { type: 'duel', visibility: 'private' })).room;
      const all = (await a.c.adminRooms(o.adminToken, 'duel')).rooms;
      const mine = all.find((x) => x.id === r.id);
      assert(mine && mine.owner === a.id && mine.visibility === 'private' && mine.players === 1, `admin view ${JSON.stringify(mine)}`);
      await expectError(a.c.adminRooms(), 'forbidden');
      await a.c.adminCloseRoom(o.adminToken, r.id);
      await expectError(a.c.renewSeat(r.id, a.k.publicKey), 'not_found');
      await expectError(a.c.adminCloseRoom(o.adminToken, r.id), 'not_found');
    });
  }

  /** A guest with a device key (`perIpPerHour` of them at most from here in all the checks: the last one uses up the rest). */
  let guestsMade = 0;
  const guest = async () => {
    const c = o.client();
    const r = await c.guest();
    guestsMade++;
    assert(r.account.guest === true && r.account.email === null && r.token, `guest payload ${JSON.stringify(r.account)}`);
    const k = generateKeyPair();
    await c.registerKey(k.secretKey, k.publicKey);
    return { c, id: r.account.id, k };
  };
  /** Five more devices: the one the account had is retired. */
  const retire = async (c: HubClient) => {
    for (let i = 0; i < 5; i++) {
      const k = generateKeyPair();
      await c.registerKey(k.secretKey, k.publicKey);
    }
  };
  if (o.google) await check('Google sign-in: the hub says its client id; the same Google user, the same account; never merged with an account by its email; a credential of another site, expired or not signed by Google, never', async () => {
    const { clientId, credential } = o.google!, sub = `g-${uniq()}`, email = `g${uniq()}@test.dev`, c = o.client();
    assert((await c.status()).signIn?.google === clientId, 'the client id, for the button');
    const first = (await c.loginWithGoogle(credential({ sub, email: ` ${email.toUpperCase()}`, email_verified: true }))).account;
    assert(first.email === email && first.guest === false && first.hasPassword === false, `an account of its own (${JSON.stringify(first)})`);
    assert((await o.client().loginWithGoogle(credential({ sub, email: 'other@test.dev', email_verified: true }))).account.id === first.id, 'the same account');
    const taken = `t${uniq()}@test.dev`, owner = (await o.client().register(taken, 'a-good-password')).account;
    assert(owner.hasPassword, 'that one has a password');
    const twin = (await o.client().loginWithGoogle(credential({ sub: `${sub}-b`, email: taken, email_verified: true }))).account;
    assert(twin.id !== owner.id && twin.email === null, 'not merged with the account of that email');
    assert((await o.client().loginWithGoogle(credential({ sub: `${sub}-c`, email: `n${uniq()}@test.dev`, email_verified: false }))).account.email === null, 'an email nobody checked is not kept');
    for (const bad of [credential({ sub, aud: 'another-site' }), credential({ sub, exp: Math.floor(Date.now() / 1000) - 60 }), credential({ sub }).slice(0, -8), 'junk', '']) await expectError(o.client().loginWithGoogle(bad), 'google_invalid');
  });

  if (o.guests) await check('guests: play online, keep nothing on the hub, never reach the leaderboards, upgrade to a full account', async () => {
    const g = await guest();
    assert((await g.c.me()).guest === true, 'me says guest');
    // Online like anyone: a character with a unique name, rooms and signalling, matchmaking.
    const name = `G${uniq()}`.slice(0, 20);
    await g.c.createCharacter(name);
    const room = `room-${uniq()}`;
    const other = await user();
    await g.c.announce(room, g.k.publicKey);
    assert((await other.c.announce(room, other.k.publicKey)).peers.includes(g.k.publicKey), 'others see the guest in a room');
    await g.c.findMatch(`q-${uniq()}`, 2);
    await g.c.cancelMatch();
    // Nothing it earns is kept: saves, the economy, shared spaces, a guild of its own.
    assert((await g.c.load()).version === 0, 'an empty save to read');
    await expectError(g.c.save(0, { coins: 10 }), 'guest');
    await expectError(g.c.call('PUT', `/characters/${(await g.c.characters()).characters[0]!.id}/save`, { version: 0, data: {} }), 'guest');
    await expectError(g.c.call('POST', '/shop/buy', { sku: 'anything' }), 'guest');
    await expectError(g.c.call('PUT', `/shared/player:${g.id}/k`, { version: 0, data: 1 }), 'guest');
    await expectError(g.c.call('POST', '/guilds', { name: `Guild ${uniq()}`.slice(0, 24) }), 'guest');
    // Its results never count, so it never reaches a leaderboard (by account id or by key).
    if (o.adminToken) {
      const members = [await judge(), await judge(), await judge()];
      const keys = members.map((m) => m.k.publicKey);
      const board = `guest-${uniq()}`;
      const batch: Receipt[] = [g.id, g.k.publicKey, other.id].map((player, i) => ({ kind: 'score', player, data: { board, score: 50 - i }, sector: 4, tick: 9 + i, checkpoint: `cp-${board}`, value: 1 }));
      const r = await members[0]!.c.submitBatch({ receipts: batch, signatures: members.map((m) => signBatch(m.k.secretKey, m.k.publicKey, batch)), members: keys });
      assert(r.results.map((x) => x.status).join() === 'rejected,rejected,final', `statuses ${r.results.map((x) => x.status)}`);
      assert(JSON.stringify((await other.c.leaderboard(board)).entries) === JSON.stringify([{ player: other.id, score: 48 }]), 'only the full account on the board');
    }
    // Upgrading: only a guest, with a free email and a good password; then the same account keeps what it earns.
    await expectError(other.c.upgrade(`x${uniq()}@test.dev`, 'a-good-password'), 'not_guest');
    const taken = `t${uniq()}@test.dev`;
    await o.client().register(taken, 'a-good-password');
    await expectError(g.c.upgrade(taken, 'a-good-password'), 'email_taken');
    await expectError(g.c.upgrade(`s${uniq()}@test.dev`, 'short'), 'too_short');
    const email = `up${uniq()}@test.dev`;
    const up = await g.c.upgrade(email, 'a-good-password');
    assert(up.account.id === g.id && up.account.guest === false && up.account.email === email, `upgraded ${JSON.stringify(up.account)}`);
    assert((await g.c.characters()).characters[0]!.name === name, 'the same character');
    assert((await g.c.save(0, { coins: 10 })).version === 1, 'now its save is kept');
    const again = o.client();
    await again.login(email, 'a-good-password');
    assert((await again.me()).id === g.id, 'signs in with the new email and password');
    await expectError(g.c.upgrade(`z${uniq()}@test.dev`, 'a-good-password'), 'not_guest');
    if (o.google) {
      // With Google too: the same account; a Google user that has an account here already keeps that one.
      const sub = `up-${uniq()}`, h = await guest(), mail = `h${uniq()}@test.dev`, credential = o.google.credential({ sub, email: mail, email_verified: true });
      await expectError(g.c.upgradeWithGoogle(credential), 'not_guest');
      await expectError(h.c.upgradeWithGoogle('junk'), 'google_invalid');
      await o.client().loginWithGoogle(o.google.credential({ sub: `${sub}-had` }));
      await expectError(h.c.upgradeWithGoogle(o.google.credential({ sub: `${sub}-had` })), 'google_taken');
      const full = (await h.c.upgradeWithGoogle(credential)).account;
      assert(full.id === h.id && full.guest === false && full.email === mail, `upgraded with Google ${JSON.stringify(full)}`);
      const back = o.client();
      assert((await back.loginWithGoogle(credential)).account.id === h.id, 'signs in with Google from then on');
      // It has no password to confirm with: its session is enough to delete it.
      assert(!(await back.me()).hasPassword && (await back.deleteMe()).deleted, 'deleted');
    }
  });

  if (o.committeeSpaces) await check('committee spaces: a value signed by two accounts is written by a player without standing; one signature, a guest, a banned player, a retired device, another value or another space, never; two that agree, 30 a minute at most; what nobody writes for long lapses', async () => {
    const a = await user(), b = await user(), writer = await user();
    const key = `boss-${uniq()}`;
    const signed = (version: number, data: unknown, by: (typeof a)[], space = 'sleep') => by.map((x) => [x.k.publicKey, signValue(x.k.secretKey, { t: 'm2p.shared', space, key, version, data })] as [string, string]);
    const state = { s: { hp: 0, by: 'someone' }, at: 1 };
    const put = (version: number, data: unknown, signers: [string, string][], space = 'sleep') => writer.c.sharedPut(space, key, version, data, signers);
    // Nothing without two accounts' signatures (the writer has no standing).
    await expectError(writer.c.sharedPut('sleep', key, 0, state), 'forbidden');
    await expectError(put(0, state, signed(0, state, [a])), 'forbidden');
    await expectError(put(0, state, signed(0, state, [a, a])), 'forbidden');
    await expectError(put(0, state, signed(0, { ...state, at: 2 }, [a, b])), 'forbidden');
    await expectError(put(0, state, signed(0, state, [a, b], 'other'), 'other'), 'forbidden');
    const ok = await put(0, state, signed(0, state, [a, b]));
    assert(ok.version === 1, 'written');
    const back = (await writer.c.sharedGet('sleep', key)).data as typeof state;
    assert(back.at === 1 && back.s.hp === 0 && back.s.by === 'someone', 'read back');
    // Signed for the version before: a conflict (or not this version's signature).
    await expectError(put(0, state, signed(0, state, [a, b])), 'conflict');
    await expectError(put(1, state, signed(0, state, [a, b])), 'forbidden');
    assert((await put(1, { ...state, at: 2 }, signed(1, { ...state, at: 2 }, [a, b]))).version === 2, 'the next one');
    // A guest's signature counts for nothing, nor a retired device's.
    if (o.guests) await expectError(put(2, state, signed(2, state, [a, { ...a, ...(await guest()) }])), 'forbidden');
    const old = await user();
    await retire(old.c);
    await expectError(put(2, state, signed(2, state, [a, old])), 'forbidden');
    // Nor a banned player's.
    if (o.adminToken) {
      await o.client().adminBan(o.adminToken, b.id, true);
      await expectError(put(2, state, signed(2, state, [a, b])), 'forbidden');
      await o.client().adminBan(o.adminToken, b.id, false);
    }
    // Two that agree write 30 a minute at most there (they cannot rewrite a whole world).
    const c = await user(), d = await user();
    const many = `many-${uniq()}`;
    const sign2 = (version: number) => [c, d].map((x) => [x.k.publicKey, signValue(x.k.secretKey, { t: 'm2p.shared', space: 'sleep', key: many, version, data: version })] as [string, string]);
    for (let v = 0; v < 30; v++) await writer.c.sharedPut('sleep', many, v, v, sign2(v));
    await expectError(writer.c.sharedPut('sleep', many, 30, 30, sign2(30)), 'rate_limited');
    // Not written for `committeeKeepDays`: as if it never was (and written again from nothing).
    if (o.committeeKeepMs) {
      const e = await user(), f = await user(), gone = `gone-${uniq()}`;
      assert((await put(2, state, signed(2, state, [e, f]))).version === 3, 'kept until then');
      const signGone = (version: number) => [e, f].map((x) => [x.k.publicKey, signValue(x.k.secretKey, { t: 'm2p.shared', space: 'sleep', key: gone, version, data: version })] as [string, string]);
      await writer.c.sharedPut('sleep', gone, 0, 0, signGone(0));
      await writer.c.sharedPut('sleep', gone, 1, 1, signGone(1));
      const has = async () => (await writer.c.call<{ entries: { key: string }[] }>('GET', `/shared/sleep?after=${gone.slice(0, -1)}`)).entries.some((x) => x.key === gone);
      assert(await has(), 'listed');
      await new Promise((r) => setTimeout(r, o.committeeKeepMs! + 1000));
      const back2 = await writer.c.sharedGet('sleep', gone);
      assert(back2.version === 0 && back2.data === null, `lapsed (${JSON.stringify(back2)})`);
      assert(!(await has()), 'not listed');
      await expectError(writer.c.sharedPut('sleep', gone, 2, 2, signGone(2)), 'conflict');
      assert((await writer.c.sharedPut('sleep', gone, 0, 0, signGone(0))).version === 1, 'written again');
    }
  });

  if (o.committeeCap) await check('committees: players without standing give loot within what a player may get an hour, each signing for a whole group, two accounts at least (that of a guest or of a retired device counts for none; nothing with a banned player), never to one of them; they never take, nor score', async () => {
    const a = await user(), b = await user(), c = await user(), winner = await user();
    const fight = `fight-${uniq()}`;
    const grant = (n: number, tag: string, to = winner.k.publicKey): Receipt => ({ kind: 'grant', player: to, data: { items: [...Array(n).keys()].map(() => ({ kind: 'loot.chest' })) }, sector: 0, tick: 1, checkpoint: `${fight}/${tag}`, value: 1 });
    const signed = (r: Receipt, by: (typeof a)[]) => ({ receipt: r, members: by.map((x) => x.k.publicKey), signatures: by.map((x) => signReceipt(x.k.secretKey, x.k.publicKey, r)) });
    // Two players of the committee give the winner three items (worth 300, within 1000 an hour).
    const first = grant(3, 'chest-1');
    const ok = await a.c.submitReceipts([signed(first, [a, b])]);
    assert(ok.results[0]!.status === 'final', `given (${ok.results[0]!.status})`);
    assert((await winner.c.assets()).items.length === 3, "the items are the winner's");
    // One alone (a committee of two, the other the winner) gives nothing.
    const alone = await a.c.submitReceipts([signed(grant(1, 'chest-2'), [c])]);
    assert(alone.results[0]!.status === 'rejected', 'one signer is not enough');
    // Never to one of them.
    const own = await a.c.submitReceipts([signed(grant(1, 'chest-3', a.k.publicKey), [a, b])]);
    assert(own.results[0]!.status === 'rejected', 'a signer cannot give itself loot');
    // Past what the winner may get in an hour (300 + 800 > 1000): refused; what is left still goes.
    const over = await a.c.submitReceipts([signed(grant(8, 'chest-4'), [b, c])]);
    assert(over.results[0]!.status === 'rejected', "past the hour's cap");
    const left = await a.c.submitReceipts([signed(grant(7, 'chest-5'), [b, c])]);
    assert(left.results[0]!.status === 'final', 'within it');
    if (o.adminToken) {
      // The staff is told, once an hour for each player: a limit too low for the game takes loot from honest ones.
      const { flags } = await a.c.adminFlags(o.adminToken);
      assert(flags.filter((f) => f.account === winner.id && f.kind === 'gift_over_limit').length === 1, 'the staff is told once');
    }
    // What a player signs for others is not what it is given: a group whose members all win as much as they may.
    const group = await Promise.all([...Array(5).keys()].map(() => user())), most = Math.floor(o.committeeCap! / 100) - 1; // (worth less than what waits for an audit)
    for (const [i, x] of group.entries()) {
      const by = group.filter((y) => y !== x).slice(0, 3);
      const all = await by[0]!.c.submitReceipts([signed(grant(most, `group-${i}`, x.k.publicKey), by)]);
      assert(all.results[0]!.status === 'final', `player ${i} of a group gets its loot (${all.results[0]!.status})`);
    }
    // But only so much (20 times that an hour): then its signature counts for none, and two others are needed.
    const [s1, s2, s3, s4] = [await user(), await user(), await user(), await user()];
    for (let i = 0; i < Math.floor((20 * o.committeeCap!) / (most * 100)); i++) assert((await s1.c.submitReceipts([signed(grant(most, `many-${i}`, (await user()).k.publicKey), [s1, s2])])).results[0]!.status === 'final', `signs for ${i + 1}`);
    const last = await user();
    for (const [by, status] of [[[s1, s2], 'rejected'], [[s1, s2, s3], 'rejected'], [[s1, s3, s4], 'final']] as const) {
      const r = (await s1.c.submitReceipts([signed(grant(most, `last-${by.length}-${status}`, last.k.publicKey), [...by])])).results[0]!;
      assert(r.status === status, `signed by ${by.length}: ${r.status}`);
    }
    // The first one again (another member sends it too): the same answer, nothing twice.
    const again = await b.c.submitReceipts([signed(first, [a, b])]);
    assert(again.results[0]!.status === 'final' && again.results[0]!.id === ok.results[0]!.id, 'the same receipt');
    assert((await winner.c.assets()).items.length === 10, 'ten items in all');
    // The same gift to somebody else (another committee for the same thing, cut from the first): refused, whoever signs; also by judges with standing.
    const else1 = await user(), else2 = await user(), else3 = await user();
    const twice = await else1.c.submitReceipts([signed(grant(3, 'chest-1', else3.k.publicKey), [else1, else2])]);
    assert(twice.results[0]!.status === 'rejected', 'a gift is given once');
    if (o.adminToken) {
      const js = [await judge(), await judge(), await judge()];
      const gift = (to: string, sector = -1): Receipt => ({ ...grant(1, 'chest-judged', to), sector });
      const by = async (r: Receipt) => (await js[0]!.c.submitReceipts([{ receipt: r, members: js.map((x) => x.k.publicKey), signatures: js.map((x) => signReceipt(x.k.secretKey, x.k.publicKey, r)) }])).results[0]!.status;
      assert((await by(gift(else1.k.publicKey))) === 'final' && (await by(gift(else2.k.publicKey))) === 'rejected', 'once, with judges too');
    }
    // A quest step: kept in the player's ledger (worth nothing).
    const d = await user(), e = await user(), victim = await user();
    const quest: Receipt = { kind: 'quest', player: victim.k.publicKey, data: { quest: 'wolves', step: 1 }, sector: 0, tick: 0, checkpoint: `${fight}/quest`, value: 0 };
    assert((await d.c.submitReceipts([signed(quest, [d, e])])).results[0]!.status === 'final', 'a quest step is kept');
    assert((await victim.c.ledger()).entries.some((x) => x.receipt.kind === 'quest'), "in the player's ledger");
    // Gold given, then never taken back, moved or changed by them; nor a score on a leaderboard.
    const gold: Receipt = { kind: 'grant', player: victim.k.publicKey, data: { add: { gold: 50 } }, sector: 0, tick: 0, checkpoint: `${fight}/gold`, value: 0 };
    assert((await d.c.submitReceipts([signed(gold, [d, e])])).results[0]!.status === 'final', 'gold given');
    const takes: Receipt[] = [
      { kind: 'consume', player: victim.k.publicKey, data: { remove: { gold: 50 } }, sector: 0, tick: 0, checkpoint: `${fight}/take`, value: 0 },
      { kind: 'transact', player: victim.k.publicKey, data: { remove: { gold: 50 }, add: { gems: 1 } }, sector: 0, tick: 0, checkpoint: `${fight}/swap`, value: 0 },
      { kind: 'score', player: victim.k.publicKey, data: { board: `kills-${uniq()}`, score: 1_000_000 }, sector: 0, tick: 0, checkpoint: `${fight}/score`, value: 0 },
    ];
    for (const r of takes) assert((await d.c.submitReceipts([signed(r, [d, e])])).results[0]!.status === 'rejected', `a ${r.kind} is refused`);
    assert((await victim.c.assets()).balances.gold === 50, 'the gold is still there');
    // A guest's or a retired device's signature counts for none: not enough with one other, no harm with two.
    const old = await user(), p = await user(), q = await user(), lucky = await user();
    await retire(old.c);
    for (const [i, none] of [old, ...(o.guests ? [await guest()] : [])].entries()) {
      const status = async (by: (typeof a)[], tag: string) => (await p.c.submitReceipts([signed(grant(1, tag, lucky.k.publicKey), by)])).results[0]!.status;
      assert((await status([p, none as typeof a], `none-${i}`)) === 'rejected', `one signature that counts is not enough (${i})`);
      const with2 = await status([p, q, none as typeof a], `two-${i}`);
      assert(with2 === 'final', `two that count are (${i}: ${with2})`);
    }
    // Nothing from a committee with a banned player in it.
    if (o.adminToken) {
      const g = await user(), h = await user(), banned = await user(), to = await user();
      await o.client().adminBan(o.adminToken, banned.id, true);
      for (const by of [[g, banned], [g, h, banned]]) assert((await g.c.submitReceipts([signed(grant(1, `chest-${by.length}`, to.k.publicKey), by)])).results[0]!.status === 'rejected', 'with a banned player');
      await o.client().adminBan(o.adminToken, banned.id, false);
    }
  });

  if (o.adminToken) await check('leaderboards: one row for each player, whichever of its devices it played on, with the name of its first character; and where the one that asks is, on the list or not', async () => {
    const members = [await judge(), await judge(), await judge()], keys = members.map((m) => m.k.publicKey), board = `devices-${uniq()}`;
    const p = await user(), q = await user(), phone = generateKeyPair(), name = `L${uniq()}`.slice(0, 20);
    await p.c.registerKey(phone.secretKey, phone.publicKey);
    await p.c.createCharacter(name);
    await p.c.createCharacter(`Z${uniq()}`.slice(0, 20));
    const batch: Receipt[] = [[p.k.publicKey, 40], [phone.publicKey, 70], [p.id, 50], [q.k.publicKey, 60]].map(([player, score], i) => ({ kind: 'score', player: String(player), data: { board, score }, sector: 4, tick: i, checkpoint: `cp-${board}`, value: 1 }));
    const r = await members[0]!.c.submitBatch({ receipts: batch, signatures: members.map((m) => signBatch(m.k.secretKey, m.k.publicKey, batch)), members: keys });
    assert(r.results.every((x) => x.status === 'final'), `statuses ${r.results.map((x) => x.status)}`);
    assert(canonicalJson(await q.c.leaderboard(board, 1)) === canonicalJson({ entries: [{ player: p.id, score: 70, name }], mine: { score: 60, place: 2 } }), `one row, its best (${JSON.stringify(await q.c.leaderboard(board, 1))})`);
    assert(canonicalJson(await p.c.leaderboard(board)) === canonicalJson({ entries: [{ player: p.id, score: 70, name }, { player: q.id, score: 60 }], mine: { score: 70, place: 1 } }), 'both, and it is the first');
    assert((await members[0]!.c.leaderboard(board)).mine === undefined, 'nothing for one with no score');
  });

  if (o.committeeBoards) await check('committee boards: those who ran a race put its times on the boards the operator says, two accounts at least, once, a hundred an hour for each player; on no other board', async () => {
    const a = await user(), b = await user(), winner = await user(), race = `race-${uniq()}`, board = `race.${uniq()}`;
    const score = (n: number, tag: string, on = board): Receipt => ({ kind: 'score', player: winner.k.publicKey, data: { board: on, score: n }, sector: -1, tick: 0, checkpoint: `${race}/${tag}`, value: 0 });
    const send = async (r: Receipt[], by = [a, b]) => (await a.c.submitReceipts(r.map((receipt) => ({ receipt, members: by.map((x) => x.k.publicKey), signatures: by.map((x) => signReceipt(x.k.secretKey, x.k.publicKey, receipt)) })))).results.map((x) => x.status);
    const [ok, alone, other, twice] = [await send([score(70, 'time')]), await send([score(99, 'alone')], [a]), await send([score(99, 'other', `kills.${race}`)]), await send([score(99, 'time')])];
    assert([ok, alone, other, twice].join() === 'final,rejected,rejected,rejected', `statuses ${[ok, alone, other, twice].join()}`);
    const top = (await b.c.leaderboard(board)).entries;
    assert(top.length === 1 && top[0]!.score === 70, `on the board once (${JSON.stringify(top)})`);
    const many: string[] = [];
    for (let i = 0; i < 6; i++) many.push(...(await send([...Array(20).keys()].map((k) => score(1, `more-${i}-${k}`)))));
    assert(many.filter((x) => x === 'final').length === 99, `a hundred an hour (${many.filter((x) => x === 'final').length + 1})`);
  });

  if (o.committeeCap && o.witnessedCap) await check('witnesses: the hub draws them among the computers there, the same for whoever asks again; with one, a committee gives more and nothing is on hold; not with one it did not draw, for another thing, one of its own, a guest, nor one that says another thing', async () => {
    const room = `m:wit-${uniq()}`, key = await o.client().hubKey(), now = async () => (await o.client().health()).time;
    const [a, b, winner] = [await user(), await user(), await user()], far = [await user(), await user(), await user(), await user(), await user()], phone = await user();
    for (const x of [a, b, winner]) await x.c.announce(room, x.k.publicKey, 'd=p;l=1');
    assert((await a.c.drawWitnesses(room, 'boss')).by.every((k) => [b, winner].some((x) => x.k.publicKey === k)), 'only those there, never who asks');
    await phone.c.announce(room, phone.k.publicKey, 'd=m;l=1');
    for (const x of far) await x.c.announce(room, x.k.publicKey, 'd=p;l=1');
    const draw = await a.c.drawWitnesses(room, 'boss'), t = await now();
    assert(draw.by.length === 3 && new Set(draw.by).size === 3 && !draw.by.includes(a.k.publicKey) && !draw.by.includes(phone.k.publicKey) && verifyDraw(key, draw, 'boss', t), `drawn, signed (${JSON.stringify(draw)})`);
    assert(!verifyDraw(key, draw, 'chest', t) && !verifyDraw(key, { ...draw, by: [a.k.publicKey] }, 'boss', t) && !verifyDraw(key, draw, 'boss', draw.until + 1), 'for that thing, those players and that time only');
    // Asking for another thing gets the same players: nobody shops for a friend (a draw of the next period aside).
    const other = await a.c.drawWitnesses(room, 'another');
    assert(other.at !== draw.at || canonicalJson(other.by) === canonicalJson(draw.by), 'it goes by who asks, not by the thing');

    // Witnesses of a draw among players that are not of the committee.
    const all = [a, b, winner, ...far], of = (k: string) => all.find((x) => x.k.publicKey === k)!;
    const wins = far.find((x) => !draw.by.includes(x.k.publicKey))!, seen = draw.by.map(of).find((x) => far.includes(x))!;
    const committee = [await user(), await user()];
    const gift = (n: number, tag: string, thing = 'boss', to = wins.k.publicKey): Receipt => ({ kind: 'grant', player: to, data: { items: [...Array(n).keys()].map(() => ({ kind: 'loot.chest' })) }, sector: -1, tick: 0, checkpoint: `${thing}|${uniq()}-${tag}`, value: 0 });
    const send = async (r: Receipt, w?: { x: typeof a; draw?: WitnessDraw; of?: Receipt }, by = committee) =>
      (await by[0]!.c.submitReceipts([{ receipt: r, members: by.map((x) => x.k.publicKey), signatures: by.map((x) => signReceipt(x.k.secretKey, x.k.publicKey, r)), ...(w ? { witness: { draw: w.draw ?? draw, node: w.x.k.publicKey, sig: signReceipt(w.x.k.secretKey, w.x.k.publicKey, w.of ?? r).sig } } : {}) }])).results[0]!;
    // With a witness: given, and not on hold. Then past what a committee gives by itself in an hour.
    const n = Math.min(9, Math.floor(o.committeeCap! / 100));
    assert(2 * n * 100 > o.committeeCap! && 2 * n * 100 <= o.witnessedCap!, 'the caps this check needs');
    const first = await send(gift(n, 'first'), { x: seen });
    assert(first.status === 'final', `given with a witness (${first.status})`);
    const had = (await wins.c.assets()).items;
    assert(had.length === n && had.every((x) => x.until === undefined), 'and not on hold');
    // A signature that is not worth one: as if there were none.
    const none: [string, Receipt, { x: typeof a; draw?: WitnessDraw; of?: Receipt }?][] = [
      ['no witness', gift(n, 'a')],
      ['a player it did not draw', gift(n, 'b'), { x: await user() }],
      ['a draw the hub did not sign', gift(n, 'c'), { x: seen, draw: { ...draw, until: draw.until + 1 } }],
      ['signed another receipt', gift(n, 'd'), { x: seen, of: gift(n, 'e') }],
      ['a draw for another thing', gift(n, 'f', 'another'), { x: seen }],
    ];
    for (const [why, r, w] of none) assert((await send(r, w)).status === 'rejected', why);
    const own = await send(gift(1, 'g', 'boss', seen.k.publicKey), { x: seen }, [await user(), await user()]);
    assert(own.status === 'final' && (await seen.c.assets()).items.every((x) => (x.until ?? 0) > 0), `the one that gets it is no witness: on hold (${own.status})`);
    const r = gift(n, 'h'), members = [seen, await user()];
    const mine = await seen.c.submitReceipts([{ receipt: r, members: members.map((x) => x.k.publicKey), signatures: members.map((x) => signReceipt(x.k.secretKey, x.k.publicKey, r)), witness: { draw, node: seen.k.publicKey, sig: signReceipt(seen.k.secretKey, seen.k.publicKey, r).sig } }]);
    assert(mine.results[0]!.status === 'rejected', 'nor one of the committee');
    // Of a committee of two, one gets it and the other signs, with the witness.
    const [one, two] = [await user(), await user()];
    assert((await send(gift(1, 'j', 'boss', two.k.publicKey), undefined, [one])).status === 'rejected' && (await send(gift(1, 'j2', 'boss', two.k.publicKey), { x: seen }, [one])).status === 'final', 'one signer and a witness');
    assert((await send(gift(n, 'i'), { x: seen })).status === 'final' && (await wins.c.assets()).items.length === 2 * n, 'past what a committee gives by itself');
  });

  if (o.edge && o.committeeCap) await check('edge hubs: told to the players; one comes in by its key alone, is drawn before anybody else, and what it watched is given with no limit', async () => {
    const { secret, ...info } = o.edge!, key = publicKeyOf(secret), hub = await o.client().hubKey();
    const [asks, wins] = [await user(), await user()], committee = [await user(), await user()], others = [await user(), await user(), await user(), await user()];
    assert(canonicalJson((await asks.c.iceServers()).edges) === canonicalJson([{ ...info, key }]), 'listed as configured');
    const now = async () => (await o.client().health()).time;
    const c = o.client(), at = await now();
    const hello = (k: string, when: number, sig: string) => o.client().call('POST', '/auth/edge', { key: k, at: when, sig });
    const stranger = generateKeyPair();
    await expectError(hello(stranger.publicKey, at, signValue(stranger.secretKey, edgeHello(hub, at))), 'unauthorized'); // not one of its edge hubs
    await expectError(hello(key, at, signValue(stranger.secretKey, edgeHello(hub, at))), 'unauthorized');
    await expectError(hello(key, at, signValue(secret, edgeHello('f'.repeat(64), at))), 'unauthorized'); // said to another hub
    await expectError(hello(key, at - 120_000, signValue(secret, edgeHello(hub, at - 120_000))), 'unauthorized'); // long ago
    const first = await c.signInAsEdge(secret, key, at), again = await o.client().signInAsEdge(secret, key, at);
    assert(first.account.id === again.account.id && first.account.keys.includes(key) && !first.account.guest && first.account.email === null, 'one account of its own');
    // Drawn first, whoever else is there; and as anybody, only while it is there.
    const room = `m:edge-${uniq()}`;
    for (const x of [asks, ...others]) await x.c.announce(room, x.k.publicKey, 'd=p;l=1');
    assert(!(await asks.c.drawWitnesses(room, 'chest')).by.includes(key), 'not there yet');
    await c.announce(room, key, 'd=p;l=1');
    const draw = await asks.c.drawWitnesses(room, 'chest');
    assert(draw.by[0] === key && draw.by.length === 3, `first (${JSON.stringify(draw.by)})`);
    const n = Math.floor(Math.max(o.witnessedCap ?? 0, o.committeeCap!) / 100) + 1;
    const gift: Receipt = { kind: 'grant', player: wins.k.publicKey, data: { items: [...Array(n).keys()].map(() => ({ kind: 'loot.chest' })) }, sector: -1, tick: 0, checkpoint: `chest|${uniq()}`, value: 0 };
    const send = async (r: Receipt, node: string, by: string) =>
      (await committee[0]!.c.submitReceipts([{ receipt: r, members: committee.map((x) => x.k.publicKey), signatures: committee.map((x) => signReceipt(x.k.secretKey, x.k.publicKey, r)), witness: { draw, node, sig: signReceipt(by, node, r).sig } }])).results[0]!.status;
    const player = others.find((x) => draw.by.includes(x.k.publicKey))!;
    assert((await send(gift, player.k.publicKey, player.k.secretKey)) === 'rejected', 'past what a player drawn may watch');
    assert((await send(gift, key, stranger.secretKey)) === 'rejected', 'not signed by the edge hub');
    assert((await send(gift, key, secret)) === 'final', 'watched by the edge hub: given');
    const has = (await wins.c.assets()).items;
    assert(has.length === n && has.every((x) => x.until === undefined), 'and not on hold');
  });

  if (o.guildCap) await check('guilds: a full guild refuses new members (limit_reached)', async () => {
    const owner = await user();
    const g = await owner.c.createGuild(`Cap ${uniq()}`.slice(0, 24));
    for (let i = 1; i < o.guildCap!; i++) await (await user()).c.joinGuild(g.id);
    const late = await user();
    await expectError(late.c.joinGuild(g.id), 'limit_reached');
    await owner.c.leaveGuild(g.id);
    await late.c.joinGuild(g.id); // a place freed up
    assert((await late.c.guild(g.id)).members.length === o.guildCap, 'full again');
  });

  // Last: it uses up the guests this address may make.
  if (o.guests) await check('guests: nobody makes them by the thousand (`perIpPerHour` from one address)', async () => {
    while (guestsMade < o.guests!.perIpPerHour) await guest();
    await expectError(o.client().guest(), 'rate_limited');
  });

  return results;
}
