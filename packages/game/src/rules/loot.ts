// Mesh2Play — developed by Serot.Dev — MIT License
import { Rng, seedFrom } from '@mesh2play/core';
import { rollDrops, type DropTable } from './drops';

/**
 * How an item of the shared roll finds its owner:
 *
 * - `'random'`: any eligible player, same chance for all.
 * - `'contribution'`: random, weighted by contribution (damage, healing…).
 * - `'round-robin'`: each item to the next player in turn (keep `cursor` between kills).
 * - `'need-greed'`: random among the players who declared `need` for that item; if
 *   nobody did, among everyone.
 * - `'leader'`: everything to `leader` (master loot), who can hand it out with trades.
 * - `'last-hit'`: everything to `lastHit`, the player who landed the killing blow.
 * - `'top'`: everything to the highest contribution (ties: lowest id).
 * - `'free'`: nobody yet: the items go to `ground` and your simulation decides who
 *   picks them up first.
 */
export type LootAssign = 'random' | 'contribution' | 'round-robin' | 'need-greed' | 'leader' | 'last-hit' | 'top' | 'free';

/** A player taking part in a loot event, with their contribution. */
export interface LootParticipant {
  id: string;
  /** Damage, healing, time in the fight…: any non-negative number (default 0). */
  contribution?: number;
  /** Extra chance on personal rolls (see `rollDrops`). */
  luckBp?: number;
  /** Items this player needs (`'need-greed'`). */
  need?: readonly string[];
  /**
   * Seed of this player's personal roll, for example from the hub's sealed
   * loot (`game.loot(boxId)`), so nobody can reroll it. Default: derived from
   * the plan's `seed`.
   */
  seed?: number;
}

/**
 * Your own rule for who gets a shared item: any condition of your game (the killing blow,
 * whoever used a key, the best healer…). It gets the item and the eligible players as you
 * passed them (with any fields you added), sorted by id, and a seeded `rng` for draws.
 * Return the owner's id, or `undefined` to leave the item free for whoever picks it up.
 * It must be deterministic: no `Math.random`, no clock, only the plan and `rng`.
 */
export type LootRule<P extends LootParticipant = LootParticipant> = (item: string, eligible: readonly P[], rng: Rng) => string | undefined;

/** Everything needed to split one loot event fairly and reproducibly. */
export interface LootPlan<P extends LootParticipant = LootParticipant> {
  /**
   * Unique id of this loot event, e.g. `boss:7:kill:1234`. Item uids are built
   * from it, so granting the same event twice (a retry, a failover) can never
   * give anything twice: the hub refuses an item uid that already exists.
   */
  id: string;
  /**
   * Seed nobody knew before the kill: a beacon value, `seedFrom(beacon, bossId, killTick)`…
   * Every judge with the same plan computes the same result.
   */
  seed: number | string;
  /** The players, with any fields your rules need (team, items used, class…). */
  participants: readonly P[];
  /**
   * Rolled once for every eligible player: each gets their own result (instanced loot).
   * A function gives each player its own table, or none: a condition of your game
   * (`(p) => p.usedKey ? withKey : base`, `(p) => p.team ? teamBonus : undefined`).
   */
  personal?: DropTable | ((player: P) => DropTable | undefined);
  /** Rolled once for the group: each item goes to one player, chosen by `assign`. */
  shared?: DropTable;
  /** Rule for the shared items (default `'random'`), or your own ({@link LootRule}). */
  assign?: LootAssign | LootRule<P>;
  /** Shared items split in equal parts among the eligible players instead (e.g. `['gold']`). */
  split?: readonly string[];
  /** Least share of the total contribution needed to get anything, in basis points (default 0: everyone). */
  minShareBp?: number;
  /** Who receives everything with `assign: 'leader'`. */
  leader?: string;
  /** Who landed the killing blow (`assign: 'last-hit'`). */
  lastHit?: string;
  /**
   * Drop the loot on the ground instead of handing it over: every item goes to `ground`,
   * reserved for its owner. Personal items are also private: only their owner sees them
   * (see {@link canSee} and {@link canPickUp}). Default false.
   */
  onGround?: boolean;
  /** Where the `'round-robin'` rotation stands (default 0); the result returns the next one. */
  cursor?: number;
}

/** An item given to a player. */
export interface LootAward {
  player: string;
  item: string;
  qty: number;
  /** Deterministic and unique per event: use it as the item uid in the grant receipt. */
  uid: string;
  from: 'personal' | 'shared';
}

/** An item on the ground, waiting to be picked up. */
export interface GroundDrop {
  item: string;
  qty: number;
  uid: string;
  /** Only this player may pick it up (none: whoever gets there first). */
  owner?: string;
  /** Only the owner sees it (personal loot on the ground): never send it to anyone else. */
  private?: boolean;
  from: 'personal' | 'shared';
}

/** Whether a player may see this drop. Use it when choosing what to send each client. */
export function canSee(drop: Pick<GroundDrop, 'owner' | 'private'>, player: string): boolean {
  return !drop.private || drop.owner === player;
}

/** Whether a player may pick this drop up. Check it where it counts (a shared thing's `step`, your server), never only on the client. */
export function canPickUp(drop: Pick<GroundDrop, 'owner'>, player: string): boolean {
  return drop.owner === undefined || drop.owner === player;
}

/**
 * Why a player may not pick a drop up, or `null` if it may. A drop the player may not see
 * answers `'not_found'`, exactly like a drop that does not exist: item uids can be guessed,
 * and a different answer would tell a cheater who got what. Send the player nothing more.
 */
export function pickUpError(drop: GroundDrop | undefined, player: string): 'not_found' | 'reserved' | null {
  if (!drop || !canSee(drop, player)) return 'not_found';
  return canPickUp(drop, player) ? null : 'reserved';
}

/** The award for a drop picked up (feed it to `lootGrants`); its uid stays the drop's uid. */
export function pickedUp(drop: GroundDrop, player: string): LootAward {
  return { player, item: drop.item, qty: drop.qty, uid: drop.uid, from: drop.from };
}

/** Outcome of a loot split: awards and items left on the ground. */
export interface LootResult {
  awards: LootAward[];
  /** Items on the ground: `assign: 'free'`, or everything with `onGround`. */
  ground: GroundDrop[];
  /** Players who could receive loot, sorted by id. */
  eligible: string[];
  /** Next `cursor` for `'round-robin'`. */
  cursor: number;
}

/**
 * Decides who gets what after a kill: personal loot (each player rolls their
 * own), shared loot (one roll for the group, each item to one player), or
 * both at once, with the assignment rule you choose. Deterministic: the same
 * plan gives the same result on every judge, whatever the order of
 * `participants`.
 *
 * @example
 * ```ts
 * const result = distributeLoot({
 *   id: `boss:${bossId}:${killTick}`,
 *   seed: seedFrom(beaconValue, bossId, killTick),
 *   participants: raid.map((p) => ({ id: p.id, contribution: p.damage })),
 *   personal: DropTableSchema.parse([{ item: 'gold', chance: 10000, min: 50, max: 80 }]),  // everyone
 *   shared: DropTableSchema.parse([{ chance: 3000, oneOf: [{ item: 'crown', weight: 1 }, { item: 'cape', weight: 3 }] }]), // one for the raid
 *   assign: 'contribution',
 *   minShareBp: 500, // at least 5% of the damage
 * });
 * ```
 */
export function distributeLoot<P extends LootParticipant>(plan: LootPlan<P>): LootResult {
  const seed = String(plan.seed);
  // Item uids are built from these: kept to the characters hubs accept, and under their 128-character limit.
  if (!/^[\w.:-]{1,40}$/.test(plan.id)) throw new Error('distributeLoot: id must be 1–40 characters of [A-Za-z0-9_.:-]');
  const byId = new Map<string, P>();
  for (const p of plan.participants) {
    if (!/^[\w.:-]{1,64}$/.test(p.id)) throw new Error(`distributeLoot: participant id ${JSON.stringify(p.id)} must be 1–64 characters of [A-Za-z0-9_.:-]`);
    if (byId.has(p.id)) throw new Error(`distributeLoot: participant ${p.id} appears twice`);
    const c = p.contribution ?? 0;
    if (!Number.isFinite(c) || c < 0) throw new Error(`distributeLoot: contribution of ${p.id} must be a finite number ≥ 0`);
    byId.set(p.id, p);
  }
  const all = [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const total = all.reduce((n, p) => n + (p.contribution ?? 0), 0);
  const min = plan.minShareBp ?? 0;
  const eligible = min <= 0 ? all : all.filter((p) => total > 0 && ((p.contribution ?? 0) * 10000) / total >= min);
  const awards: LootAward[] = [];
  const ground: LootResult['ground'] = [];
  let cursor = plan.cursor ?? 0;

  if (plan.personal) {
    for (const p of eligible) {
      const rng = new Rng(p.seed ?? seedFrom(seed, 'personal', plan.id, p.id));
      const table = typeof plan.personal === 'function' ? plan.personal(p) : plan.personal;
      if (!table) continue;
      rollDrops(table, rng, p.luckBp ?? 0).forEach((d, n) => {
        const uid = `${plan.id}:p:${p.id}:${n}`;
        if (plan.onGround) ground.push({ item: d.item, qty: d.qty, uid, owner: p.id, private: true, from: 'personal' });
        else awards.push({ player: p.id, item: d.item, qty: d.qty, uid, from: 'personal' });
      });
    }
  }

  if (plan.shared && eligible.length) {
    const drops = rollDrops(plan.shared, new Rng(seedFrom(seed, 'shared', plan.id)));
    const pick = new Rng(seedFrom(seed, 'assign', plan.id));
    const split = new Set(plan.split ?? []);
    const assign = plan.assign ?? 'random';
    drops.forEach((d, n) => {
      const uid = `${plan.id}:s:${n}`;
      if (split.has(d.item)) {
        // Equal parts; the remainder goes one unit each to players in a seeded order.
        const k = eligible.length, base = Math.floor(d.qty / k);
        const order = shuffled(eligible.map((p) => p.id), pick);
        const extra = new Set(order.slice(0, d.qty - base * k));
        for (const p of eligible) {
          const qty = base + (extra.has(p.id) ? 1 : 0);
          if (qty <= 0) continue;
          if (plan.onGround) ground.push({ item: d.item, qty, uid: `${uid}:${p.id}`, owner: p.id, from: 'shared' });
          else awards.push({ player: p.id, item: d.item, qty, uid: `${uid}:${p.id}`, from: 'shared' });
        }
        return;
      }
      let owner: string | undefined;
      if (typeof assign === 'function') {
        owner = assign(d.item, eligible, pick);
        if (owner !== undefined && !eligible.some((p) => p.id === owner)) throw new Error(`distributeLoot: rule gave ${d.item} to ${owner}, who is not eligible`);
        if (owner === undefined) {
          ground.push({ item: d.item, qty: d.qty, uid, from: 'shared' });
          return;
        }
      } else if (assign === 'free') {
        ground.push({ item: d.item, qty: d.qty, uid, from: 'shared' });
        return;
      } else if (assign === 'leader' && plan.leader && eligible.some((p) => p.id === plan.leader)) {
        owner = plan.leader;
      } else if (assign === 'last-hit' && plan.lastHit && eligible.some((p) => p.id === plan.lastHit)) {
        owner = plan.lastHit;
      } else if (assign === 'top' && total > 0) {
        owner = eligible.reduce((best, p) => ((p.contribution ?? 0) > (best.contribution ?? 0) ? p : best)).id;
      } else if (assign === 'round-robin') {
        owner = eligible[cursor++ % eligible.length]!.id;
      } else if (assign === 'need-greed') {
        const needers = eligible.filter((p) => p.need?.includes(d.item));
        owner = pick.pick(needers.length ? needers : eligible).id;
      } else if (assign === 'contribution' && total > 0) {
        owner = weighted(eligible, pick);
      } else {
        owner = pick.pick(eligible).id;
      }
      if (plan.onGround) ground.push({ item: d.item, qty: d.qty, uid, owner, from: 'shared' });
      else awards.push({ player: owner, item: d.item, qty: d.qty, uid, from: 'shared' });
    });
  }

  return { awards, ground, eligible: eligible.map((p) => p.id), cursor };
}

function shuffled<T>(list: T[], rng: Rng): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

function weighted(players: readonly LootParticipant[], rng: Rng): string {
  const total = players.reduce((n, p) => n + (p.contribution ?? 0), 0);
  let r = rng.float() * total;
  for (const p of players) {
    r -= p.contribution ?? 0;
    if (r < 0) return p.id;
  }
  // Rounding left a crumb: the last player with any contribution.
  return [...players].reverse().find((p) => (p.contribution ?? 0) > 0)!.id;
}

/**
 * Groups awards per player as the `data` of a `grant` receipt: currencies in
 * `add`, everything else as items with the award's deterministic uid.
 *
 * @example
 * ```ts
 * // `gives` of a shared thing: what this tick gives, to whom.
 * lootGrants(result, { currencies: ['gold'] }).map((g) => ({ id: `boss-7:${fight}:${g.player}`, player: g.player, ...g.data }));
 * ```
 */
export function lootGrants(
  result: Pick<LootResult, 'awards'>,
  o: { currencies?: readonly string[]; kindOf?: (item: string) => string } = {},
): { player: string; data: { add?: Record<string, number>; items?: { uid: string; kind: string }[] } }[] {
  const currencies = new Set(o.currencies ?? []);
  const per = new Map<string, { add?: Record<string, number>; items?: { uid: string; kind: string }[] }>();
  for (const a of result.awards) {
    const g = per.get(a.player) ?? {};
    per.set(a.player, g);
    if (currencies.has(a.item)) (g.add ??= {})[a.item] = (g.add[a.item] ?? 0) + a.qty;
    else for (let i = 0; i < a.qty; i++) (g.items ??= []).push({ uid: a.qty > 1 ? `${a.uid}:${i}` : a.uid, kind: o.kindOf?.(a.item) ?? a.item });
  }
  return [...per].sort(([a], [b]) => (a < b ? -1 : 1)).map(([player, data]) => ({ player, data }));
}
