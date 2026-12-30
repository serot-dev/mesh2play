// Mesh2Play — developed by Serot.Dev — MIT License
import { toHex, type Rng } from '@mesh2play/core';
import { HubClient, HubError, type AccountView, type AuthResponse, type LootReveal, type OfflineSyncRequest, type OfflineSyncResult, type Receipt, type Verdict, type WorldView } from '@mesh2play/hub';
import { AttemptChain, generateKeyPair, publicKeyOf, sealedRng, type AttemptEntry, type KeyPair } from '@mesh2play/proof';

/** Key/value storage (localStorage, AsyncStorage, a file…). */
export interface KeyValueStore {
  get(key: string): string | null | Promise<string | null>;
  set(key: string, value: string): void | Promise<void>;
  remove?(key: string): void | Promise<void>;
}

/** The browser's `localStorage` / `sessionStorage` shape. */
export interface WebStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Any store the SDK accepts: its own interface or a Web Storage. */
export type StoreLike = KeyValueStore | WebStorageLike;

/** The browser's `localStorage`; undefined without one, or where reading it throws (a frame with no access to storage). */
export function webStorage(): WebStorageLike | undefined {
  try {
    return (globalThis as { localStorage?: WebStorageLike }).localStorage;
  } catch {
    return undefined;
  }
}

const asStore = (s: StoreLike, failed: () => void): KeyValueStore =>
  'getItem' in s ? {
    // Web Storage throws when it is full, disabled or in some private modes: the game goes on
    // without remembering (a throw here used to fail the login that had just worked on the hub).
    get: (k) => { try { return s.getItem(k); } catch { return null; } },
    set: (k, v) => { try { s.setItem(k, v); } catch { failed(); } },
    remove: (k) => { try { s.removeItem(k); } catch { /* not kept */ } },
  } : {
    get: (k) => s.get(k),
    set: async (k, v) => { try { await s.set(k, v); } catch { failed(); } },
    ...(s.remove ? { remove: (k: string) => s.remove!(k) } : {}),
  };

/** A room to come back to, as it is kept on the device. */
export interface LastRoom {
  readonly code: string;
  readonly as: 'player' | 'spectator';
  /** The hub's time (ms) this player was last known to be in it. */
  readonly at: number;
}

/** Entries per stored piece of the offline log: a new entry rewrites only the last piece. */
const LOG_PIECE = 64;

/** In-memory store (tests, server-side bots). */
export class MemoryStore implements KeyValueStore {
  private readonly m = new Map<string, string>();
  get(k: string) {
    return this.m.get(k) ?? null;
  }
  set(k: string, v: string) {
    this.m.set(k, v);
  }
  remove(k: string) {
    this.m.delete(k);
  }
}

/** Options for `Mesh2Play.create`. */
export interface GameOptions {
  /** Hub base URL. Omit for a fully offline game. */
  hubUrl?: string;
  /** Where the session token, device key and offline log are kept (default: memory). */
  store?: StoreLike;
  fetch?: typeof fetch;
  /**
   * Prefix for storage keys (several games on one domain). Default `m2p`; when another game on
   * the same origin already uses `m2p` with a different hub (itch.io serves every HTML game from one
   * origin), `m2p@<hub host>`, so the two neither log each other out nor send one game's offline
   * log to the other's hub. Set it explicitly when you move your hub to a new address.
   */
  namespace?: string;
}

/**
 * A random id. `crypto.randomUUID` exists only on HTTPS pages (and localhost): a game served over
 * plain HTTP on a LAN would crash on it; `getRandomValues` works everywhere.
 */
const randomId = () => toHex(crypto.getRandomValues(new Uint8Array(16)));

/**
 * One object to start with. Wires the modular packages together with safe
 * defaults; everything it does is also available piece by piece.
 *
 * @example
 * ```ts
 * const game = await Mesh2Play.create({ hubUrl: 'https://api.mygame.com', store: localStorage });
 * await game.login('ana@mail.com', 'a-good-password');
 * const rng = await game.loot(`chest:${chestId}`);   // same drop on every retry
 * await game.claimLoot(`chest:${chestId}`);          // taken: the next opening rolls again
 * game.record(tick, input);                          // attempt chain while solo/offline
 * await game.sync();                                 // replay detection + upload
 * ```
 */
export class Mesh2Play {
  readonly hub: HubClient | null;
  account: AccountView | null = null;
  /** The account this device last signed in to, or tried to, if the hub's staff banned it: `verdicts()` says why, and appeals. */
  banned: string | null = null;
  private key: KeyPair | null = null;
  private chain: AttemptChain | null = null;
  /** Revealed (or in-flight) loot seeds: one request per box, however many calls. */
  private readonly lootSeeds = new Map<string, Promise<LootReveal>>();
  /** Account the current offline log belongs to (`null`: before logging in). */
  private chainOwner: string | null = null;

  private constructor(private readonly o: GameOptions, private readonly store: KeyValueStore) {
    this.hub = o.hubUrl ? new HubClient({ url: o.hubUrl, fetch: o.fetch }) : null;
  }

  static async create(o: GameOptions = {}): Promise<Mesh2Play> {
    const failed = { to: (): void => {} };
    const g = new Mesh2Play(o, o.store ? asStore(o.store, () => failed.to()) : new MemoryStore());
    failed.to = () => g.storeFailed();
    await g.pickNamespace();
    await g.restore();
    // Closing or reloading the page frees the offline log at once: the game opened again right
    // after found it still taken "by another tab" for up to 15 s (a crash still waits those 15 s).
    (globalThis as { addEventListener?: (type: string, fn: () => void) => void }).addEventListener?.('pagehide', () => void g.close());
    return g;
  }

  /**
   * Frees this instance's hold on the offline log, so another instance (the game opened again, a
   * new tab) can record at once. Called for you when the page is closed or reloaded; call it
   * yourself when you drop a `Mesh2Play` and create another in the same page.
   */
  async close(): Promise<void> {
    const key = this.k(`attempts.lock.${this.chainOwner ?? 'anon'}`);
    try {
      const held = JSON.parse((await this.store.get(key)) ?? '{}') as { tab?: string };
      if (held.tab === this.tab) await this.store.remove?.(key);
    } catch {
      /* unreadable: nothing of ours to free */
    }
  }

  private ns = 'm2p';

  /**
   * True once a write to the store failed (browser storage full or disabled): from then on the
   * offline log may not survive a reload, so call `sync()` when you can, or tell the player.
   */
  storageFailed = false;
  private writeFailures = 0;

  private storeFailed(): void {
    if (!this.storageFailed) console.warn('Mesh2Play: the store refused a write (full or disabled): progress may not survive a reload until the game syncs');
    this.storageFailed = true;
    this.writeFailures++;
  }

  /** The first game on an origin keeps `m2p`; a game with another hub there gets its own prefix. */
  private async pickNamespace(): Promise<void> {
    if (this.o.namespace !== undefined) {
      this.ns = this.o.namespace;
      return;
    }
    if (!this.o.hubUrl) return; // an offline game keeps nothing of a hub's
    let hub: URL;
    try {
      hub = new URL(this.o.hubUrl, (globalThis as { location?: { href: string } }).location?.href);
    } catch {
      return; // an address only the browser can resolve
    }
    const claimed = await this.store.get('m2p.hub');
    if (claimed === null) await this.store.set('m2p.hub', hub.origin);
    else if (claimed !== hub.origin) {
      this.ns = `m2p@${hub.host}`;
      console.warn(`Mesh2Play: another game on this origin uses the hub ${claimed}; keeping this one's data under "${this.ns}". If you moved your hub, pass namespace: 'm2p'.`);
    }
  }

  private k(name: string): string {
    return `${this.ns}.${name}`;
  }

  private async restore(): Promise<void> {
    const token = await this.store.get(this.k('token'));
    // Offline with a saved session: the log still belongs to the last account.
    let owner = token ? await this.store.get(this.k('account')) : null;
    if (token && this.hub) {
      this.hub.token = token;
      const ok = await this.resume();
      if (ok) owner = this.account!.id;
      else if (ok === false) owner = null; // logged out (expired, revoked, banned)
    }
    await this.loadChain(owner);
    this.key = (await this.readKey(owner)) ?? (owner ? await this.readKey(null) : null); // older installs kept one key
  }

  /**
   * Picks the saved session up again: checks it with the hub and renews it, so a player who
   * plays every few days is never logged out (a session unused for its whole lifetime, 7 days
   * by default, still expires). `true`: online and logged in; `false`: the session is over (it
   * expired or was revoked: log in again); `undefined`: the hub cannot be reached now.
   */
  private async resume(): Promise<boolean | undefined> {
    try {
      this.account = await this.hub!.me();
    } catch (e) {
      if (e instanceof HubError && (e.status === 401 || e.status === 403)) {
        await this.logout();
        this.isBanned(e);
        return false;
      }
      return undefined;
    }
    await this.renew();
    // This device's key was retired to make room for another device: register it again.
    const mine = await this.readKey(this.account.id);
    if (mine && !this.account.keys.includes(mine.publicKey)) {
      try {
        this.account = await this.hub!.registerKey(mine.secretKey, mine.publicKey);
      } catch {
        /* next time */
      }
    }
    return true;
  }

  /** Remembers which account the hub said is banned. */
  private isBanned(e: unknown): void {
    if (e instanceof HubError && e.code === 'banned' && typeof e.more.account === 'string') this.banned = e.more.account;
  }

  /** What the hub's staff decided about this account (`Verdict.reason`: why), the newest first; `appeal`: asks for that one to be looked at again, once. Banned too, on a device it has played on. */
  async verdicts(appeal?: { verdict: string; text: string }): Promise<Verdict[]> {
    const hub = this.needHub(), id = this.account?.id ?? this.banned, key = id === null ? null : await this.readKey(id);
    if (!key) return [];
    return (await hub.verdicts(key, appeal, (await hub.health()).time)).verdicts;
  }

  /** When the session was last renewed (ms). */
  private renewedAt = 0;

  private async renew(): Promise<void> {
    try {
      this.renewedAt = Date.now();
      await this.store.set(this.k('token'), (await this.hub!.renewSession()).token);
    } catch {
      /* the old token still works until it expires */
    }
  }

  /**
   * A game left open for days renews its session once a day, in the background: called as it uses
   * the hub, and by `World` while it runs.
   */
  keepSession(): void {
    if (this.account && this.hub && Date.now() - this.renewedAt > 86_400_000) void this.renew();
  }

  /**
   * Started offline, and the network is back: call this (on the browser's `online` event, or
   * before anything that needs the hub) to go back online with the saved session. `sync()`
   * calls it for you. Returns whether this device is logged in now.
   */
  async reconnect(): Promise<boolean> {
    if (this.account) return true;
    if (!this.hub) return false;
    const token = await this.store.get(this.k('token'));
    if (!token) return false;
    this.hub.token = token;
    return (await this.resume()) === true;
  }

  /** A key can belong to one account only, so each account on this device has its own. */
  private keyName(owner: string | null): string {
    return this.k(owner ? `device.${owner}` : 'device');
  }

  private async readKey(owner: string | null): Promise<KeyPair | null> {
    const raw = await this.store.get(this.keyName(owner));
    try {
      const k = raw ? (JSON.parse(raw) as Partial<KeyPair>) : null;
      // A damaged entry (another script, a half-written save) is treated as no key, not sent to the hub.
      return k && typeof k.secretKey === 'string' && /^[0-9a-f]{64}$/.test(k.secretKey) && typeof k.publicKey === 'string' && /^[0-9a-f]{64}$/.test(k.publicKey) ? (k as KeyPair) : null;
    } catch {
      return null;
    }
  }

  /** Each account on this device has its own offline log; `null` = played before logging in. */
  private chainKey(owner: string | null): string {
    return this.k(owner ? `attempts.${owner}` : 'attempts');
  }

  /** How the log in memory was last stored: its key, checkpoint and pieces, and how many pieces are complete. */
  private stored: { key: string; checkpoint: string; head: string; length: number; pieces: number; done: number } | null = null;

  private async loadChain(owner: string | null): Promise<void> {
    const key = this.chainKey(owner);
    const raw = await this.store.get(key);
    type Meta = { v?: number; checkpoint?: string; head?: string; length?: number; pieces?: number; entries?: unknown };
    const meta = ((): Meta | null => {
      try {
        return raw ? (JSON.parse(raw) as Meta) : null;
      } catch {
        return null;
      }
    })();
    // Called before every record(): when the store still holds what this tab last wrote (no other
    // tab wrote since), the log in memory is kept: not read and re-hashed again, and not replaced
    // by an older one when the store refused the last writes.
    if (this.chain && this.chainOwner === owner && (this.stored
      ? this.stored.key === key && meta?.v === 2 && meta.checkpoint === this.stored.checkpoint && meta.head === this.stored.head && meta.length === this.stored.length
      : this.storageFailed && !meta)) return;
    this.chainOwner = owner;
    this.chain = null;
    this.stored = null;
    if (!meta) return;
    try {
      if (meta.v === 2) {
        const entries: AttemptEntry[] = [];
        for (let i = 0; i < (meta.pieces ?? 0); i++) entries.push(...(JSON.parse((await this.store.get(`${key}.${i}`)) ?? 'null') as AttemptEntry[]));
        this.chain = AttemptChain.fromJSON({ checkpoint: meta.checkpoint!, entries });
        if (this.chain.head !== meta.head) throw new Error('pieces out of step');
        this.stored = { key, checkpoint: this.chain.checkpoint, head: this.chain.head, length: this.chain.length, pieces: meta.pieces ?? 0, done: Math.floor(this.chain.length / LOG_PIECE) };
      } else this.chain = AttemptChain.fromJSON(meta as unknown as { checkpoint: string; entries: AttemptEntry[] }); // a log stored whole by an older version
    } catch {
      this.chain = null; // tampered local log: discard (the hub still has the head)
      this.stored = null;
    }
  }

  /** This device's signing key (created on first use, kept in the store). */
  async deviceKey(): Promise<KeyPair> {
    if (!this.key) {
      this.key = generateKeyPair();
      await this.store.set(this.keyName(this.account?.id ?? null), JSON.stringify(this.key));
    }
    return this.key;
  }

  /** Keeps something small on this device for this account (null: forgets it). For the library's own use. */
  async remember(name: string, value: unknown): Promise<void> {
    const key = this.k(`${name}.${this.account?.id ?? 'anon'}`);
    if (value === null) await (this.store.remove ? this.store.remove(key) : this.store.set(key, 'null'));
    else await this.store.set(key, JSON.stringify(value));
  }

  /** What `remember` kept, or null. */
  async recall(name: string): Promise<unknown> {
    try {
      return JSON.parse((await this.store.get(this.k(`${name}.${this.account?.id ?? 'anon'}`))) ?? 'null') as unknown;
    } catch {
      return null; // not ours
    }
  }

  /**
   * The room of an app (its `id`, as in `joinWorld`) that this account was last in on this device and did not leave (its page was
   * closed or reloaded), and when, on the hub's clock; or null. `World.rooms.resume` goes back into it.
   */
  async lastRoom(app: string): Promise<LastRoom | null> {
    const l = (await this.recall(`room.${app}`)) as LastRoom | null;
    return l && typeof l === 'object' && typeof l.code === 'string' && (l.as === 'player' || l.as === 'spectator') && Number.isFinite(l.at) ? l : null;
  }

  private async signIn(ask: Promise<{ token: string; account: AccountView }>): Promise<AccountView> {
    const r = await ask.catch((e: unknown) => {
      this.isBanned(e);
      throw e;
    });
    this.banned = null;
    await this.store.set(this.k('token'), r.token);
    this.renewedAt = Date.now(); // a brand-new session
    await this.store.set(this.k('account'), r.account.id);
    this.lootSeeds.clear(); // sealed seeds are per account
    if (this.chainOwner !== r.account.id) {
      if (this.chainOwner === null && this.chain?.length) {
        // Played before logging in: that session is this player's.
        await this.removeLog(this.chainKey(null));
        this.chainOwner = r.account.id;
        await this.persist();
      } else await this.loadChain(r.account.id);
    }
    // This account's key on this device. A key made before logging in goes to the first account that logs in.
    let k = await this.readKey(r.account.id);
    if (!k) {
      k = (await this.readKey(null)) ?? generateKeyPair();
      await this.store.set(this.keyName(r.account.id), JSON.stringify(k));
      // The pre-login key is now this account's: never hand it to another one.
      if (this.store.remove) await this.store.remove(this.keyName(null));
      else await this.store.set(this.keyName(null), JSON.stringify(generateKeyPair()));
    }
    this.key = k;
    this.account = r.account.keys.includes(k.publicKey) ? r.account : await this.hub!.registerKey(k.secretKey, k.publicKey);
    return this.account;
  }

  private needHub(): HubClient {
    if (!this.hub) throw new Error('Mesh2Play: this action needs a hub (hubUrl)');
    return this.hub;
  }

  register(email: string, password: string) {
    return this.signIn(this.needHub().register(email, password));
  }

  login(email: string, password: string) {
    return this.signIn(this.needHub().login(email, password));
  }

  /**
   * Plays as a guest, on hubs with guests on: no email or password; the session is remembered on
   * this device. A guest plays online like anyone, but the hub keeps nothing it earns (saves,
   * receipts, the economy) until `upgrade`. Unused for the hub's `guests.ttlDays`, it is deleted.
   */
  playAsGuest() {
    return this.signIn(this.needHub().guest());
  }

  /** Comes in as one of the hub's edge hubs, by its key (`@mesh2play/edge` does it). */
  async signInAsEdge(secretKey: string): Promise<AccountView> {
    const hub = this.needHub(), key: KeyPair = { secretKey, publicKey: publicKeyOf(secretKey) };
    await this.store.set(this.keyName(null), JSON.stringify(key)); // this device's key is the edge hub's
    return this.signIn(hub.signInAsEdge(secretKey, key.publicKey, (await hub.health()).time));
  }

  /**
   * Turns this guest into a full account with an email and a password: the same account, characters and
   * friends, and from now on what it earns is kept. `account.guest` becomes false.
   */
  upgrade(email: string, password: string): Promise<AccountView> {
    return this.upgraded(this.needHub().upgrade(email, password));
  }

  /** The same with Google (the `credential` of its button's callback). */
  upgradeWithGoogle(credential: string): Promise<AccountView> {
    return this.upgraded(this.needHub().upgradeWithGoogle(credential));
  }

  private async upgraded(call: Promise<AuthResponse>): Promise<AccountView> {
    const r = await call;
    await this.store.set(this.k('token'), r.token);
    this.renewedAt = Date.now();
    this.account = r.account;
    return r.account;
  }

  /** Google Identity Services credential (the `credential` of the callback). */
  loginWithGoogle(credential: string) {
    return this.signIn(this.needHub().loginWithGoogle(credential));
  }

  async logout(): Promise<void> {
    this.account = null;
    this.lootSeeds.clear();
    this.chain = null; // kept in the store under its account, back on the next login
    this.chainOwner = null;
    this.key = null; // same: each account's key stays in the store
    if (this.hub) this.hub.token = undefined;
    await this.store.remove?.(this.k('token'));
    await this.store.remove?.(this.k('account'));
  }

  /** Ends every session of this account on every device (lost phone, suspected leak), then logs out here. */
  async logoutEverywhere(): Promise<void> {
    await this.needHub().logoutEverywhere();
    await this.logout();
  }

  /** Changes the password. Other devices are logged out; this one keeps a fresh session. */
  async changePassword(current: string, next: string): Promise<void> {
    const r = await this.needHub().changePassword(current, next);
    await this.store.set(this.k('token'), r.token);
  }

  /**
   * Client for a regional edge hub (signalling close to the player). Uses
   * short-lived tickets from the anchor hub and renews them automatically.
   * Pass it as `hub` to `HubSignaler`.
   */
  edge(url: string): Promise<HubClient> {
    if (!this.account) throw new Error('Mesh2Play: log in before using an edge hub');
    return this.needHub().edge(url, this.o.fetch);
  }

  /**
   * Worlds for a server picker. With edge hubs, pass their URLs: online
   * counts are added up across them (each edge only sees its own rooms).
   */
  async worlds(edgeUrls: string[] = []): Promise<WorldView[]> {
    const { worlds } = await this.needHub().worlds();
    if (!edgeUrls.length) return worlds;
    const counts = await Promise.all(
      edgeUrls.map((u) => new HubClient({ url: u, fetch: this.o.fetch }).worlds().then((r) => r.worlds, () => [] as WorldView[])),
    );
    return worlds.map((w) => {
      const online = w.online + counts.flat().filter((x) => x.id === w.id).reduce((s, x) => s + x.online, 0);
      return { ...w, online, full: w.capacity !== undefined && online >= w.capacity };
    });
  }

  /**
   * Rebuilds valuable state (gold, items, XP…) from the player's ledger of
   * final receipts — the only trustworthy source. Pass the previous result
   * to continue incrementally.
   *
   * @example
   * ```ts
   * let wallet = await game.rebuild({ gold: 0 }, (s, r) => r.kind === 'gold' ? { gold: s.gold + (r.data.gold as number) } : s);
   * wallet = await game.rebuild(wallet.state, reducer, wallet.cursor); // later: only new receipts
   * ```
   */
  async rebuild<S>(initial: S, apply: (state: S, receipt: Receipt) => S, after = 0, player?: string): Promise<{ state: S; cursor: number }> {
    let state = initial, cursor = after;
    for (;;) {
      const page = await this.needHub().ledger({ player, after: cursor, limit: 500 });
      for (const e of page.entries) state = apply(state, e.receipt);
      if (page.entries.length < 500 || page.cursor <= cursor) return { state, cursor: Math.max(cursor, page.cursor) };
      cursor = page.cursor;
    }
  }

  /** Loads the cloud save (`{ version, data }`). */
  load<T = Record<string, unknown>>() {
    this.keepSession();
    return this.needHub().load<T>();
  }

  /** Saves with optimistic concurrency (throws HubError 'conflict' if another device saved first). */
  save(version: number, data: unknown) {
    this.keepSession();
    return this.needHub().save(version, data);
  }

  /**
   * Random generator for a loot box that cannot be rerolled: the hub seals
   * the seed per account and box. Without a hub, falls back to the attempt
   * chain (the roll is recorded and checked on sync).
   *
   * The seed is fixed until claimed, so fetch it early (when the boss is
   * pulled, when the chest comes into view): the call at the moment of the
   * kill is then answered from memory, with no network round trip in the
   * middle of the fight. `claimLoot` can run in the background afterwards.
   */
  async loot(boxId: string): Promise<Rng> {
    if (this.hub && this.account) {
      this.keepSession();
      let sealed = this.lootSeeds.get(boxId);
      if (!sealed) {
        const pending = this.hub.revealLoot(boxId);
        this.lootSeeds.set(boxId, (sealed = pending));
        pending.catch(() => this.lootSeeds.delete(boxId));
      }
      return sealedRng((await sealed).seed);
    }
    return this.inTurn(async () => {
      await this.takeLog();
      const chain = this.attempts();
      // At the last recorded tick: `chain.length` was used, which is behind the game's ticks after a
      // record(), so an offline chest opened mid-fight threw "ticks must not go back".
      const head = chain.append(chain.lastTick, { loot: boxId });
      await this.persist();
      return sealedRng(head);
    });
  }

  /**
   * Takes the roll revealed by `loot(boxId)`: the next opening of the same box
   * (next boss kill, next daily chest) gets a new seed. Until then, every
   * retry returns the same roll — there is nothing to gain by not claiming.
   *
   * Throws `HubError` `conflict` when that roll was already taken, on another device of the
   * same account: do not grant it. The roll this device remembered is forgotten, so the next
   * `loot(boxId)` asks the hub for the current one.
   */
  async claimLoot(boxId: string): Promise<void> {
    const sealed = this.lootSeeds.get(boxId);
    if (!sealed) throw new Error('Mesh2Play: call loot(boxId) before claimLoot(boxId)');
    try {
      await this.needHub().claimLoot(boxId, (await sealed).n);
    } catch (e) {
      // Taken elsewhere: without this, the old roll stayed in memory and every later loot() and
      // claimLoot() on this device returned it and failed again, until the game was reloaded.
      if (e instanceof HubError && e.code === 'conflict') this.lootSeeds.delete(boxId);
      throw e;
    }
    this.lootSeeds.delete(boxId);
  }

  /** This instance (a browser tab), for the offline-log lock. */
  private readonly tab = randomId();

  /**
   * Before touching the offline log: read it again (another tab may have written or synced
   * it) and take the lock. Two tabs playing offline at once are, to the hub, the same as one
   * player replaying a fight in two windows and keeping the better one, so the honest player was
   * flagged. Now one tab records at a time; the lock lapses 15 s after its last action (a closed
   * or crashed tab frees it).
   */
  private async takeLog(): Promise<void> {
    await this.loadChain(this.chainOwner);
    const key = this.k(`attempts.lock.${this.chainOwner ?? 'anon'}`);
    const now = Date.now();
    let held: { tab?: string; until?: number } = {};
    try {
      held = JSON.parse((await this.store.get(key)) ?? '{}') as typeof held;
    } catch {
      /* unreadable: take it */
    }
    // A lock ending more than 15 s from now was written before the clock was set back (players do
    // set their clocks): it would have kept the game locked for as long as the clock moved.
    if (held.tab && held.tab !== this.tab && (held.until ?? 0) > now && (held.until ?? 0) - now <= 15_000) {
      throw new Error('Mesh2Play: the game is being played offline in another tab or window');
    }
    await this.store.set(key, JSON.stringify({ tab: this.tab, until: now + 15_000 }));
  }

  /**
   * The current attempt chain. A brand-new log starts from its own unique point: when every log
   * started from "genesis", a second device, or this browser after its data was cleared, looked
   * to the hub like the same session played twice, and the honest player was flagged. (A
   * restored backup brings its old starting point back, so a real replay is still caught.)
   */
  attempts(checkpoint?: string): AttemptChain {
    if (!this.chain) this.chain = new AttemptChain(checkpoint ?? `start:${randomId()}`);
    return this.chain;
  }

  /** Records an action while solo/offline. */
  record(tick: number, action: unknown, state?: string): Promise<string> {
    return this.inTurn(async () => {
      await this.takeLog();
      const head = this.attempts().append(tick, action, state);
      await this.persist();
      return head;
    });
  }

  private logTurn: Promise<unknown> = Promise.resolve();

  /** What touches the offline log goes one at a time: what is recorded while a sync is on its way starts the next log. */
  private inTurn<T>(run: () => Promise<T>): Promise<T> {
    const done = this.logTurn.then(run);
    this.logTurn = done.catch(() => {});
    return done;
  }

  /** Deletes a stored log and its pieces. */
  private async removeLog(key: string): Promise<void> {
    let pieces = 0;
    try {
      pieces = (JSON.parse((await this.store.get(key)) ?? '{}') as { pieces?: number }).pieces ?? 0;
    } catch {
      /* unreadable: just the key */
    }
    for (let i = 0; i < pieces; i++) await this.store.remove?.(`${key}.${i}`);
    await this.store.remove?.(key);
    if (this.stored?.key === key) this.stored = null;
  }

  /**
   * Stores the log in pieces of LOG_PIECE entries: a new entry rewrites only the last piece
   * (rewriting the whole log on every record() grew slower and slower in a long offline session).
   */
  private async persist(): Promise<void> {
    if (!this.chain) return;
    const key = this.chainKey(this.chainOwner);
    const { checkpoint, entries } = this.chain.toJSON();
    const same = this.stored?.key === key && this.stored.checkpoint === checkpoint && this.stored.length <= entries.length;
    const pieces = Math.ceil(entries.length / LOG_PIECE);
    const failures = this.writeFailures;
    for (let i = same ? this.stored!.done : 0; i < pieces; i++) await this.store.set(`${key}.${i}`, JSON.stringify(entries.slice(i * LOG_PIECE, (i + 1) * LOG_PIECE)));
    await this.store.set(key, JSON.stringify({ v: 2, checkpoint, head: this.chain.head, length: entries.length, pieces }));
    const old = this.stored?.key === key ? this.stored.pieces : 0;
    for (let i = pieces; i < old; i++) await this.store.remove?.(`${key}.${i}`); // a longer log replaced by a new one
    // After a refused write, what is stored is still the older log: the next persist() writes again from there.
    if (this.writeFailures === failures) this.stored = { key, checkpoint, head: this.chain.head, length: entries.length, pieces, done: Math.floor(entries.length / LOG_PIECE) };
  }

  /**
   * Reports the offline session to the hub. A second, different session
   * from the same checkpoint is flagged (replay / backup restore).
   * On success the next chain starts from `newCheckpoint`.
   */
  sync(newCheckpoint?: string): Promise<OfflineSyncResult | null> {
    return this.inTurn(() => this.synced(newCheckpoint));
  }

  private async synced(newCheckpoint?: string): Promise<OfflineSyncResult | null> {
    if (!this.account) await this.reconnect(); // started offline: the network may be back
    await this.loadChain(this.chainOwner); // what is in the store now: another tab may have synced it
    if (!this.chain || this.chain.length === 0) return null;
    const req: OfflineSyncRequest = this.chain.syncRequest();
    // The answer to a previous sync of this log may have been lost (and the player played on):
    // send what was sent then and the entries since, so the hub sees one longer session.
    const sentKey = this.k(`attempts.sent.${this.chainOwner ?? 'anon'}`);
    let sent: { checkpoint?: string; head?: string; length?: number } = {};
    try {
      sent = JSON.parse((await this.store.get(sentKey)) ?? '{}') as typeof sent;
    } catch {
      /* none */
    }
    const all = this.chain.toJSON().entries;
    if (sent.checkpoint === req.checkpoint && typeof sent.length === 'number' && sent.length > 0 && sent.length < all.length
      && AttemptChain.hashEntry(all[sent.length - 1]!) === sent.head && all.length - sent.length <= 5000) {
      req.from = { head: sent.head, length: sent.length };
      req.entries = all.slice(sent.length);
    }
    await this.store.set(sentKey, JSON.stringify({ checkpoint: req.checkpoint, head: req.head, length: req.length }));
    const r = await this.needHub().offlineSync(req);
    if (r.accepted) {
      await this.store.remove?.(sentKey); // answered: nothing to prove next time
      this.chain = new AttemptChain(newCheckpoint ?? this.chain.head);
      await this.persist();
    }
    return r;
  }
}
