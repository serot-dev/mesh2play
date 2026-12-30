// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * A shared thing (a boss, the ball, a door) kept by a small committee instead of one owner. One
 * member leads: it gathers the actions sent to the thing, runs one tick with them and sends the
 * tick (its actions and the hash of the state after it) to the others, who run it too and say
 * whether they got the same. A tick two members agree on is confirmed: kept in two places.
 *
 * The leader holds a lease, renewed by every tick its members answer. If it goes quiet for longer
 * than the lease, the next member takes over with the next term, once most of the committee agree
 * (each grants one term, and only to a member at least as far along as itself), and carries on from
 * its own last tick: what was confirmed is never lost, and no action is applied twice (each one is
 * sent to every member, so the new leader has the ones the old one never ran). A leader that hears
 * from none of its members for a lease stops; one that sees a higher term steps down. Members are
 * chosen by rendezvous hashing over the candidates the game gives (those with the thing near),
 * weighted by what each can carry, so every screen comes to the same list without voting.
 *
 * Every member shows the tick due by the clock (`view`, `predicted`): past the leader's last one it
 * predicts the next from the actions it has, so it does not wait for the leader's ticks and nobody
 * sees the thing stop when they are late (`predict: 'late'`: only then). The leader's tick, when it
 * comes, replaces the prediction, and what a prediction showed that the tick did not take yet stays
 * shown. The member after the leader is its substitute (a computer before a phone). If the leader is gone, the substitute stands first, and a member votes only once it
 * no longer hears the leader itself (never the leader while it holds its lease); the one elected
 * carries on from its prediction, so nothing jumps back. When it goes quiet itself, the next member
 * is the substitute; one the game says may keep it no more (`may`: killed, and back elsewhere) is
 * out at once, a leader handing the lead to its substitute first. How late is late follows each
 * leader's usual gaps (their mean and deviation, as TCP's retransmission timer does): late after
 * two ticks at least, a new leader after six. A prediction is never past the ticks due by the
 * clock. A tick is confirmed when most of the committee has it, so a new leader always has it.
 *
 * What players add (`add`: hits, points) is kept in the committee's state as each player's running
 * total, signed by that player: a tick takes the newest of each, so a total sent twice, late or to
 * a new leader counts once, and none is lost when the leader changes. Votes are signed, so whoever
 * leads can show it (`mandate`): those outside the committee (the players of a tree) follow no
 * leader that most of the committee before it did not choose.
 *
 * Each action is signed by its player too, once. It runs at once; what a member did not get
 * straight from its player it checks after, away from the page's thread: a leader that ran what it
 * cannot show the signature of, or that leaves out what its members have, is replaced, and what it
 * made up is undone (`Evidence`).
 */
import { Rng, fnv1a, hashState, plain } from '@mesh2play/core';
import { Evidence } from './evidence';
import type { Action, Position, StepContext, ThingId, TickConfig } from './kinds';

/** Messages of the committees. */
export const COMMITTEE_TAG = 'm2p.cm';
/** Ticks run at most in one call (a leader that took over catches up a little at a time). */
const CATCH_UP = 50;
/** Ticks kept: a member that falls behind further gets the whole state. */
const KEEP = 64;
/** Actions waiting at most (the oldest go first), and of one player (its oldest go first: one that floods takes nobody else's place). */
const MAX_POOL = 4096;
const MAX_POOL_EACH = 128;
/**
 * Which of each player's actions ran is kept in the committee's state (so whoever leads, and a
 * member that joins, never runs one twice): the newest of each session of the player, and which of
 * the 32 before it ran (one that comes later than that is too late, and is dropped).
 */
const WINDOW = 32;
/** Players whose actions it keeps track of, at most. */
const MAX_ACTORS = 65_536;
/** An action's id: its player (short), the session it was made in (a player that starts again numbers afresh), its number. */
const actionKey = (id: string): [number, number] | null => {
  const m = /^[^:]{1,64}:(\d{1,15}):(\d{1,15})$/.exec(id);
  return m ? [Number(m[1]), Number(m[2])] : null;
};
/** Which actions of one player ran: its session, its newest, and a bit for each of the 32 before it. */
type Ran32 = [session: number, max: number, bits: number];
const ranPart = (by: string, r: Ran32 | undefined) => (r ? fnv1a(`${by}|${r[0]}|${r[1]}|${r[2]}`) : 0);
/** Whether action number `seq` of session `session` ran, as `r` says. */
const hasRun = (r: Ran32 | undefined, session: number, seq: number) => {
  if (!r) return false;
  if (session !== r[0]) return session < r[0];
  if (seq > r[1]) return false;
  if (seq === r[1]) return true;
  const i = r[1] - 1 - seq;
  return i >= WINDOW || ((r[2] >>> i) & 1) === 1;
};
/** `r` with action `seq` of `session` run. */
const markRun = (r: Ran32 | undefined, session: number, seq: number): Ran32 => {
  if (!r || session > r[0]) return [session, seq, 0];
  if (seq > r[1]) {
    const d = seq - r[1];
    const bits = d >= WINDOW + 1 ? 0 : d === WINDOW ? 0 : ((r[2] << d) | (1 << (d - 1))) >>> 0;
    return [r[0], seq, d === WINDOW ? (1 << (WINDOW - 1)) >>> 0 : bits];
  }
  const i = r[1] - 1 - seq;
  return i < 0 || i >= WINDOW ? r : [r[0], r[1], (r[2] | (1 << i)) >>> 0];
};
/** Actions in one tick at most, taken in turn from each player. */
const MAX_TICK_ACTS = 256;
/** An attempt runs in a tick due within this long of when it was made (and not before it was made, by a second at most), or never. */
const TRY_MS = 3000;
/**
 * How far before it came an action's own time (`at`) is taken for its place in a tick: one that
 * says it was made longer ago is put there. One that came straight from its actor, whose round
 * trip is known (`rttOf`): half of it and `REWIND_SLACK_MS` at most (a near player cannot say it
 * acted earlier than a far one did).
 */
const REWIND_MS = 250;
const REWIND_SLACK_MS = 30;
/** This player's attempts waiting to hear how they went, at most: one more is undone at once (it is not sent). */
const MAX_TRYING = 8;
/** Attempts run that each member keeps (for twice `TRY_MS`), so their actors hear how each went. */
const MAX_TRIED = 1024;
/** Players' totals in one tick at most (the rest go in the next), and players whose totals are kept. */
const MAX_TOTALS = 512;
const MAX_COUNTED = 65_536;
/** This player's own total goes again this often while it changed in the last half minute (a copy lost on the way, a new leader). */
const TOTAL_AGAIN_MS = 2000;
const TOTAL_ACTIVE_MS = 30_000;
/** Mandates kept and shown (a player that missed more changes of leader takes the newest, as a newcomer does). */
const CHAIN = 8;
/** A member taken out for being silent is not chosen again for this long. */
const BENCH_MS = 10_000;
/** Before its first leader: one another player says runs it is a candidate for this long, and how many of those at most. */
const NAMED_MS = 3000;
const MAX_NAMED = 64;
/** A member that alone finds its leader at fault, in a committee short of members, waits this long for another to say who is right. */
const ALONE_MS = 5000;
/** One that never answered at all (its page has not opened the thing, or says nothing on purpose), for this long. */
const MUTE_MS = 60_000;
/**
 * Most of the committee gone without a word (nothing heard from it since its leader went): those
 * left go on without it after this long. Before, it may be them that are cut off, and most of it
 * goes on elsewhere.
 */
const LOST_MS = 10_000;
/** Players outside it that take it over (all its keepers gone) have the state they were shown, not what had been counted: each player's total offered this soon is taken as counted already. */
const BASELINE_MS = 5000;
/** A leader most of its committee found at fault: never followed, voted for or chosen again for this long; one that only read an older copy (`stale`), less. */
const FAULT_MS = 10 * 60_000;
const STALE_MS = 10_000;
/**
 * The places a leader gives its ticks (`near`) against what each member sees: looked at this often;
 * false for this long to a member, it says so; what a member said counts this long. A leader
 * replaced for it is left out this long, and no other is meanwhile: were it the game that gives
 * each screen other places, the lead would only go round.
 */
const NEAR_EVERY_MS = 500;
const NEAR_FALSE_MS = 3000;
const NEAR_SAID_MS = 2500;
const NEAR_FAULT_MS = 2 * 60_000;
/** Each member asks its leader for the signature of one total it counted, this often (only those it has none of). */
const SAMPLE_MS = 2000;
/** Totals asked for at once, at most; and what a member has not got from its player this long after it ran, it asks its leader for. */
const SAMPLE_TOTALS = 8;
const PROOF_WAIT_MS = 500;
/** Signatures asked for (or shown) in one message, and how often one player may ask. */
const MAX_PROOFS = 64;
const PROOFS_EVERY_MS = 50;
/** A member asks its leader for signatures this often at most (again for each after half a lease without them). */
const ASK_PROOFS_MS = 200;
/** Ticks a new leader can undo what the one before made up in, in ms (and ticks at most). */
const UNDO_MS = 8000;
const MAX_UNDO = 256;
/** A gift waits this long at most for the totals counted before it to be shown (its tick's actions, always). */
const GIFT_WAIT_MS = 2500;
/** What a member has and its leader does not run: sent to it again after the first, and left out on purpose after the second. */
const LEFT_OUT_AGAIN_MS = 1500;
const LEFT_OUT_MS = 4500;
/** An action passed on by another made this long before the thing's first tick is of another time: refused. */
const OLD_ACTION_MS = 10 * 60_000;
/**
 * A committee that starts from spawn holds what players do this long at most while it reads what
 * the thing slept with (`slept`), and a member the leader's ticks until it read it too. After it,
 * the thing goes on as spawned meanwhile (`awake` false): what players do shows, and runs again on
 * what it slept with once that is read, however late.
 */
const WAKE_WAIT_MS = 1500;
/** What it slept with, not read (the hub does not answer): asked again after this long, twice as long each time up to the second; one not answered in the third is asked again. */
const READ_AGAIN_MS = 1000;
const READ_AGAIN_MAX_MS = 30_000;
const READ_LOST_MS = 10_000;
/** Another committee's leader of the same term is told who leads here this often at most. */
const MEET_EVERY_MS = 500;
/** What a leader that gave way signed is shown this long with the mandate of the one that goes on (whoever followed it moved by then). */
const WORDS_MS = 60_000;
/** Actions a thing that goes on as spawned remembers, to run again on what it slept with. */
const MAX_SINCE = 1024;
/** Kept this long before the thing started: whoever read it since saw that (their clocks may differ a little). */
const KEPT_BEFORE_MS = 5000;
/**
 * How far past the last real tick a screen goes on, predicted (a member) or run on (a player
 * outside): as long as those left may take to go on without most of the committee (`LOST_MS`, and
 * to choose who leads), in ticks; and never fewer than the first nor more than the second.
 */
const AHEAD_MS = LOST_MS + 3000;
const AHEAD_TICKS = [40, 240] as const;
/** Ticks running that change nothing before a leader sends one only now and then (`quietMs`). */
const QUIET_AFTER = 3;
/** Rounds (seconds) running a substitute must be much nearer the others before the lead goes to it, and the least a leader leads first. */
const NEARER_ROUNDS = 3;
const LEAD_AT_LEAST_MS = 10_000;
/** Gifts waiting here for their ticks to be confirmed, at most. */
const MAX_GIFTS = 256;
/** A dispute over what its leader said it has no signature of (else it did not answer). */
const NONE = 'none';
/** Nothing added (a tick run with no totals). */
const NOTHING: ReadonlyMap<string, number> = new Map();
/** Another committee's mandate passed to the leader at most this often by a member. */
const RIVAL_MS = 1000;

/**
 * Who leads a committee's term, shown to those outside it: the term, its leader, the committee
 * that elected it and their signed votes; the committee of the term before as its leader last
 * signed it (`p`: whose votes count), and the committee now (`r`). See `checkMandate`.
 */
export interface Mandate {
  readonly i: string;
  readonly term: number;
  readonly l: string;
  readonly m: readonly string[];
  readonly v: readonly (readonly [string, string])[];
  readonly p?: Roster;
  readonly r?: Roster;
  /** What the leaders that gave way to this one signed (committees that met), one way or through others: so those following them follow this one. */
  readonly g?: readonly Handover[];
}

/** A leader giving way to another committee's (they met): signed by it, for its term, naming the one it follows. */
export interface Handover {
  readonly from: string;
  readonly term: number;
  readonly to: number;
  readonly l: string;
  readonly s: string;
}

const handoverOf = (i: string, h: Pick<Handover, 'from' | 'term' | 'to' | 'l'>) => ({ t: 'm2p.cm.g', i, from: h.from, term: h.term, to: h.to, l: h.l });

/** Handovers a mandate shows, at most (the newest). */
const MAX_HANDOVERS = 8;

/** Handovers of several mandates as one list: each once, the newest last. */
export function joinHandovers(...lists: (readonly Handover[] | undefined)[]): readonly Handover[] {
  const out = new Map<string, Handover>();
  for (const list of lists) if (Array.isArray(list)) for (const h of (list as readonly Handover[]).slice(-MAX_HANDOVERS)) if (isObj(h)) out.set(`${h.from}|${h.term}|${h.l}|${h.to}`, h);
  return [...out.values()].slice(-MAX_HANDOVERS);
}

/**
 * Whether `next` may be followed by one that follows `prev` because `prev`'s leader gave way to it
 * (`next.g`, signed by that leader), or to another that gave way to it in turn (three committees
 * that met at once): the one way to follow a mandate that does not come from the one before it.
 * `next` must still hold together on its own.
 */
export function handedOver(prev: Mandate, next: Mandate, verify?: (player: string, value: unknown, signature: string) => boolean): boolean {
  const left = new Set(joinHandovers(next.g));
  const goes = (l: string, term: number): boolean => {
    for (const h of left) {
      if (h.from !== l || !idOf(h.l) || termOf(h.term) === null || termOf(h.to) === null || h.term < term || typeof h.s !== 'string') continue;
      left.delete(h);
      if (verify && !verify(h.from, handoverOf(next.i, h), h.s)) continue;
      if ((h.l === next.l && h.to <= next.term) || goes(h.l, h.to)) return true;
    }
    return false;
  };
  return goes(prev.l, prev.term) && checkMandate(undefined, next, verify);
}

/**
 * A committee as its leader signed it: the term, the leader, the members (the leader first, its
 * substitute next), the tick it changed at, and which of the thing's two trees its leader is the
 * root of (`x`, default 0; the substitute is the other's).
 */
export interface Roster {
  readonly term: number;
  readonly l: string;
  readonly m: readonly string[];
  readonly n: number;
  readonly x?: 0 | 1;
  /** When the thing's tick 0 was: of two committees that meet, the one of the older thing goes on. */
  readonly o?: number;
  /** Those left of a committee (most of it gone, or cut from it), since when: if they meet the rest, the rest goes on. */
  readonly f?: number;
  /** 0: what the thing slept with is not read yet (it goes on as spawned): if they meet one that has it, that one goes on. */
  readonly w?: 0;
  /** What its leader's browser engine gets where engines differ (`CommitteeOptions.engine`). */
  readonly e?: string;
  readonly s: string;
}

/**
 * The roots of a thing's two trees, as a mandate shows them: its leader is the root of one (`x`
 * in its committee), its substitute of the other; with no substitute, the leader of both. A
 * substitute that becomes leader keeps its tree, so one tree always goes on while the other mends.
 */
export function treeRoots(m: Mandate): readonly [string, string] {
  const r = m.r;
  const sub = r && r.m.length > 1 && r.m[0] === m.l ? r.m[1]! : m.l;
  return (r?.x ?? 0) === 0 ? [m.l, sub] : [sub, m.l];
}

/** What a shared thing's step is given besides the actions: what each player added since the last tick (each once). */
export interface SharedContext extends StepContext {
  readonly added: ReadonlyMap<string, number>;
  /**
   * This attempt did nothing (the chest was taken already): its actor hears `conflict` instead of
   * `confirmed`. Nothing for an action that is not an attempt.
   */
  refuse(action: Action<unknown>): void;
}

/**
 * How an attempt went, once the tick it ran in is confirmed: `confirmed` (it did what it does),
 * `conflict` (it ran, and the step refused it: another got there first), or `undone` (it never
 * ran, and never will: lost on the way, or too late).
 */
export type Outcome = 'confirmed' | 'conflict' | 'undone';

/**
 * What a tick gives a player (`CommitteeOptions.gives`), told on each member once that tick is
 * confirmed (`onGift`): what `World` has the committee sign for the hub. Loot by default (a
 * `grant`), or a note in the player's ledger (a quest step, a kill counted for an achievement).
 */
export interface Gift {
  /** Unique for what it gives, for good (a chest of one fight: `fight-12/chest-3`): the hub keeps each once. */
  readonly id: string;
  /** Who gets it: its id in the mesh (its device key). */
  readonly player: string;
  /** Currencies (`{ gold: 120 }`). */
  readonly add?: Readonly<Record<string, number>>;
  /** Items (`{ kind: 'weapon.sword', attrs: { dmg: 7 } }`). */
  readonly items?: readonly { readonly kind: string; readonly attrs?: Readonly<Record<string, unknown>> }[];
  /**
   * Instead of loot, a note the hub keeps in the player's ledger (`'quest'`, `'kill'`; 32
   * characters at most), with its `data` (`{ quest: 'wolves', step: 2 }`); the game rebuilds a
   * quest's progress from it. `'score'` (`{ board, score }`) goes on a leaderboard, if the hub lets
   * a committee (`committeeBoards`). Never one that takes or moves what a player has (`consume`,
   * `modify`, `transact`): those are not signed.
   */
  readonly kind?: string;
  readonly data?: Readonly<Record<string, unknown>>;
}

/** What a committee runs: the `shared` kind's rules. */
export interface CommitteeSpec<S, A> {
  spawn(id: ThingId, ctx: StepContext): S;
  /** Depends only on its state, the actions that reached it this tick and the public positions given. */
  step(state: S, actions: readonly Action<A>[], near: readonly Position[], ctx: SharedContext): S;
}

export interface CommitteeLinks {
  send(peer: string, msg: unknown, options?: { reliable?: boolean }): boolean;
}

/** Options for `Committee`. */
export interface CommitteeOptions<S, A> {
  me: string;
  /** The thing's id, the same everywhere. */
  id: ThingId;
  spec: CommitteeSpec<S, A>;
  links: CommitteeLinks;
  /**
   * Players that may keep it (this one too, if it may), with what each can carry (default 1; a
   * phone less). With `rank` (lower is better: the round trip the others measured to it, say), the
   * best ranked are the committee, and the best of them leads. `far`: known (from others) but not
   * linked with this one: it may be chosen (the game links with its members), and is not told each
   * second who keeps it.
   */
  candidates(): Iterable<{ id: string; weight?: number; rank?: number; far?: boolean }>;
  /**
   * Whether a player may keep it (the game's `keep`): a member that may no longer (it died, or went
   * elsewhere) is out of the committee at once, a leader handing the lead to its substitute first;
   * another committee met through others (`met`) is given way to only if its leader may.
   */
  may?(player: string): boolean;
  /** Whether a player may do things to it (default: anyone): what another does or adds is not taken here. */
  acts?(player: string): boolean;
  /**
   * At the leader: who audits it from outside (operator nodes, witnesses): each tick goes to them
   * too, and they run it and check its hash, but never confirm, vote or lead.
   */
  auditors?(): Iterable<string>;
  /** This one audits (see `auditors`): it follows the leader's ticks and counts those that came out otherwise (`mismatches`). */
  audit?: boolean;
  /** Members (default 3; a function: as many as there are candidates for): one leads, the others run each tick too and confirm it. */
  size?: number | (() => number);
  /**
   * How many its importance asks for, however many candidates there are (default `size`): with
   * fewer members it is `provisional` (a room of two keeping what asks for three).
   */
  ideal?: number | (() => number);
  /** Milliseconds per tick (default 100). */
  tickMs?: number;
  /** A leader silent this long has lost its lease (default 1500 ms). */
  leaseMs?: number;
  /** A newcomer waits this long before it may start the first committee (default 0): one that exists may be shown to it first (`observe`). */
  settleMs?: number;
  /**
   * The first committee waits this long at most (default two leases) for as many candidates as it
   * wants (`size`), then starts with those there are: `provisional` until it has them. Given where
   * who is here is not all known (an open place): whoever is about to start it asks the best it
   * knows, first, whom they know.
   */
  waitMs?: number;
  /** Public positions the step sees (those near the thing): the leader's go with each tick. */
  near?(): readonly Position[];
  /**
   * How far from where a member sees them (`near`, on its own screen) the places in a leader's
   * ticks may be, at least, in the game's units (default 1): what screens differ by when all is
   * well (`World`: twice what places are rounded to). Players that move, and a wide fight, are given
   * more by themselves. A leader whose places are false to most of three members or more, for
   * seconds on end, is replaced (`places`): it cannot say that nobody is near, so that a boss
   * attacks no one, nor that somebody else is.
   */
  nearSlack?: number;
  /**
   * What a tick gives of value, from the state before it and after it (a chest picked: an item to
   * whoever picked it). Run on each member with each tick; told once the tick is confirmed (`onGift`).
   */
  gives?(before: S, after: S, tick: number): readonly Gift[];
  /**
   * How far a member is from the players near the thing, in ms (the round trip on the Netmap to
   * them, say; undefined: not known), asked at the leader once a second. The substitute is the
   * nearest of those that carry as much, and the lead goes to it, handed over (nobody waits), once
   * it is much nearer than the leader for a few seconds: by 20 ms and a fifth at least, past a
   * leader's first 10 s, so leaders do not change back and forth. (Without it, the lead only goes
   * from one that weighs less to one that weighs more; with it, unless that one is much farther.)
   */
  latency?(member: string): number | undefined;
  /**
   * Who should lead it now, from its state (the player with the ball): once a tick of the leader
   * says another player that may keep it, the lead is handed to it (it joins the committee first;
   * a second apart at least, never two at once), so its own actions wait for nobody. While it says
   * someone, the lead never goes to a nearer member instead.
   */
  lead?(state: S): string | null | undefined;
  /**
   * Whether a member is on this player's network (the same Wi-Fi, behind one router), asked at the
   * leader: the members are players on other networks while there are enough, and its substitute
   * is one of them, so an outage of its network takes only the leader (before what each carries and
   * how near it is).
   */
  sameNetwork?(member: string): boolean;
  /**
   * Most of the committee found this wrong with the leader of `term`, at `tick` (see `Fault`): it is
   * no longer followed, the members elect another at once and leave it out for a while. It says what
   * they saw, not that anybody cheated: a bug, a browser or a bad line does the same.
   */
  onFault?(leader: string, term: number, tick: number, what: Fault): void;
  /**
   * What this player's browser engine gets where engines differ (`engineMark()`): members of another
   * engine than their leader's that get another state from a step that uses `Math.sin`, say, replace
   * it (`engine`) without taking it for a liar.
   */
  engine?: string;
  /**
   * One of the game's own functions threw, or gave a state that is not plain JSON (`what`: `step`,
   * `gives`, `near`, `lead`): the same on every member, so the thing goes on without it. A `step`
   * runs again without the actions of the players it fails with, which count as run (an attempt, as
   * refused); if it fails anyway, the tick changes nothing.
   */
  onError?(what: string, error: unknown): void;
  /**
   * What the thing slept with, where it was kept (`World`: the hub): its version there, when it was
   * kept (ms, by that place's clock, the one `now` follows), what, and what had run and been counted
   * by then (`counts`). Undefined only if nothing was kept; it rejects if it could not be read (it is
   * asked again, until it is). Read by each member of a committee that starts from `spawn`. What
   * players do waits meanwhile, 1.5 s at most; then the thing goes on as spawned, `awake` false: it
   * gives nothing, no attempt runs, and once it is read, all that players did runs on it.
   */
  slept?(): Promise<{ readonly v: number; readonly at: number; readonly s: unknown; readonly c?: unknown } | undefined>;
  /**
   * What it slept with after `sleptMs` asleep (to the tick it wakes at): the same on every member,
   * which checks the leader's tick with it. Undefined (or a throw): no longer valid, it goes on as
   * spawned. Without it, as it was kept.
   */
  wake?(kept: unknown, sleptMs: number): S | undefined;
  /**
   * The other way players' totals are signed, when they come up a crowd's trees (`{ t: totalsAs, a:
   * total }`, as `Topic` signs them): proofs of a total signed that way are taken too.
   */
  totalsAs?: string;
  /**
   * What players' actions are signed under (`{ t: actsAs, by, i: id, d: { a: action } }`; default its
   * own): a crowd's trees sign what goes up them, and the same signature shows it here.
   */
  actsAs?: string;
  /**
   * Fair order, in ms (default 0): an action runs only once that long has passed since it was made,
   * so those made before it by players farther from the leader (up a tree, say) are in the same
   * tick and go first. Every action waits that much more for everyone; within a tick they always go
   * in the order they were made (each one's word for it, taken back 250 ms at most from when it came;
   * with `rttOf`, half the actor's round trip and 30 ms at most when it came straight from it).
   */
  fair?: number;
  /** The round trip to a player this one is linked with (ms), if known: how much earlier than it came its action may say it was made. */
  rttOf?(player: string): number | undefined;
  /**
   * What this player was last shown of it by its leader, while outside its committee: the state, its
   * tick, when its tick 0 was, and when it heard it. If every keeper goes, those that may keep it go
   * on from that (without it, the thing would stop).
   */
  shown?(): { readonly s: unknown; readonly n: number; readonly z: number; readonly at: number; readonly awake: boolean } | undefined;
  /** The mandates by which this player follows its leader, while outside the committee: shown to a player that asks who keeps the thing. */
  proof?(): readonly Mandate[] | undefined;
  /**
   * What a member shows (`view`): `'always'` (default) the tick due by the clock, predicted with the
   * actions it has past the leader's last one, so it never waits for the leader's ticks; `'late'`
   * the leader's last tick, predicted only while the leader's ticks are late.
   */
  predict?: 'always' | 'late';
  /** For the deterministic random of each tick (default 'world'). */
  match?: string;
  /**
   * The settings its step gets (`StepContext.config`). A leader says with each tick which it ran
   * with: members that get another state from others replace it (`stale`) without a blame.
   */
  config?: TickConfig;
  /**
   * Signs this player's votes, its committee when it leads, what it does (`act`) and its total
   * (`add`); `verify` checks the others' (a player's id is its key). Without them nothing is signed
   * (tests, a trusted room).
   */
  sign?(value: unknown): string;
  verify?(player: string, value: unknown, signature: string): boolean;
  /** As `verify`, off the page's thread where the browser can (`verifyValueLater`): used for actions and totals, so checking them never holds a frame. */
  verifyLater?(player: string, value: unknown, signature: string): Promise<boolean>;
  now?(): number;
}

/**
 * What most of a committee found wrong with its leader: `hash`, a tick that came out otherwise to
 * them from the same state; `engine`, the same, but only to members with another browser engine than
 * its own; `stale`, it woke the thing from an older copy than they read, or ran the tick with other
 * settings (`CommitteeOptions.config`); `total` or `action`, one it
 * counted or ran and says it has no signature of its player for; `silent`, asked for one, it did not
 * answer in time; `left out`, something they had that it never ran; `places`, the players near the
 * thing are not where it says.
 */
export type Fault = 'hash' | 'engine' | 'stale' | 'total' | 'action' | 'silent' | 'left out' | 'places';

const NO_CONFIG: Readonly<Record<string, unknown>> = Object.freeze({});

/** `wk`: the tick at which the committee decided whether the thing wakes (`slept`): from that version, kept then, or (0) not. */
type Tick<A> = { n: number; acts: Action<A>[]; near: Position[]; tot: [string, number][]; h: number; wk?: readonly [v: number, at: number] | 0 };
/** One tick run, not yet taken: the state after it, each player's new total, what each added, the totals' hash after it; `b`: the woken state it ran on. */
type Ran<S> = { s: S; tot: Map<string, number>; added: Map<string, number>; th: number; runs: Map<string, Ran32>; rh: number; tried: [by: string, id: string, refused: 0 | 1][]; b?: { s: S; tot: ReadonlyMap<string, number>; runs: ReadonlyMap<string, Ran32> } };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const idOf = (v: unknown) => (typeof v === 'string' && v.length > 0 && v.length <= 256 ? v : null);
const sigOf = (v: unknown) => (typeof v === 'string' && v.length <= 256 ? v : undefined);
const intOf = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null);
/**
 * Terms past this are refused: an election every 100 ms would take 3,000 years to reach it, and
 * one sent near 2^53 would leave no next term (`term + 1` would equal `term`).
 */
const MAX_TERM = 2 ** 40;
const termOf = (v: unknown) => {
  const n = intOf(v);
  return n !== null && n <= MAX_TERM ? n : null;
};
const totalOf = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 1e15 ? v : null);
/** One player's total in the totals' hash (none: 0), so the hash is the same in any order and changes by one entry. */
const part = (id: string, v: number) => (v > 0 ? fnv1a(`${id}|${v}`) : 0);
/** A committee's votes needed: most of it (of two or one: one). */
const neededOf = (k: number) => (k <= 2 ? 1 : Math.floor(k / 2) + 1);
const voteOf = (i: string, term: number, l: string) => ({ t: 'm2p.cm.y', i, term, l });
const rosterOf = (i: string, r: Pick<Roster, 'term' | 'l' | 'm' | 'n' | 'x' | 'o' | 'f' | 'w' | 'e'>) => ({ t: 'm2p.cm.m', i, term: r.term, l: r.l, m: r.m, n: r.n, x: r.x ?? 0, o: r.o ?? 0, f: r.f ?? 0, w: r.w ?? 1, e: r.e ?? '' });

/**
 * Whether a mandate may be followed by one that knew `prev` (none: the first it sees): its votes
 * are signed, come from members of the committee before it (as that leader last signed it, or as
 * the mandate shows that leader signed it), and are most of it; a higher term; or the same term
 * and leader with a newer committee. Without `verify`, signatures are not checked.
 */
export function checkMandate(prev: Mandate | undefined, next: Mandate, verify?: (player: string, value: unknown, signature: string) => boolean): boolean {
  const ok = shapeOf(next);
  if (!ok || (prev && next.i !== prev.i)) return false;
  const signedRoster = (r: Roster | undefined, l: string) => !r || (r.l === l && (!verify || verify(l, rosterOf(next.i, r), r.s)));
  if (!signedRoster(next.r, next.l) || (next.r && next.r.term !== next.term)) return false;
  if (prev && next.term < prev.term) return false;
  if (prev && next.term === prev.term) return next.l === prev.l && (next.r?.n ?? -1) >= (prev.r?.n ?? -1);
  const voters = new Set<string>();
  for (const [id, sig] of next.v) {
    if (voters.has(id) || !next.m.includes(id)) return false;
    if (verify && !verify(id, voteOf(next.i, next.term, next.l), sig)) return false;
    voters.add(id);
  }
  if (!next.m.includes(next.l) || !voters.has(next.l)) return false;
  if (!prev) return voters.size >= neededOf(next.m.length);
  // Whose votes count: the committee before, as its leader last signed it.
  let base = prev.r?.m ?? prev.m;
  if (next.p && next.p.term === prev.term && next.p.l === prev.l && next.p.n >= (prev.r?.n ?? -1) && signedRoster(next.p, prev.l)) base = next.p.m;
  let n = 0;
  for (const id of voters) if (base.includes(id)) n++;
  return n >= neededOf(base.length);
}

function shapeOf(m: unknown): m is Mandate {
  if (!isObj(m) || !idOf(m.i) || termOf(m.term) === null || !idOf(m.l)) return false;
  const list = (v: unknown) => Array.isArray(v) && v.length > 0 && v.length <= 16 && v.every((x) => !!idOf(x));
  const roster = (r: unknown) => r === undefined || (isObj(r) && termOf(r.term) !== null && !!idOf(r.l) && list(r.m) && intOf(r.n) !== null && (r.x === undefined || r.x === 0 || r.x === 1) && (r.w === undefined || r.w === 0) && (r.e === undefined || (typeof r.e === 'string' && r.e.length <= 16)) && [r.o, r.f].every((v) => v === undefined || (typeof v === 'number' && Number.isFinite(v))) && typeof r.s === 'string' && r.s.length <= 256);
  return list(m.m) && Array.isArray(m.v) && m.v.length <= 16 && m.v.every((x) => Array.isArray(x) && x.length === 2 && !!idOf(x[0]) && typeof x[1] === 'string' && x[1].length <= 256) && roster(m.p) && roster(m.r);
}

/**
 * One player's part in keeping one shared thing: as its leader, as a member that confirms its ticks,
 * or just sending actions to it. Pass it every message tagged `COMMITTEE_TAG` (`receive`), call
 * `tick` a few times a second, `act` to do something to the thing.
 *
 * @example
 * ```ts
 * const boss = new Committee({ me, id: 'boss-1', spec, links, candidates: () => near });
 * boss.act({ name: 'hit', data: { damage: 12 } });
 * boss.onState((state, n, confirmed) => draw(state));
 * ```
 */
export class Committee<S, A> {
  private term = 0;
  private leaderId: string | null = null;
  /** The committee as its leader last said (agreed), in order: the leader first. */
  private list: string[] = [];
  /** Whether this player's state is its committee's: not so for one just chosen until the leader's gets here (see `keeping`). */
  private holds = false;
  private st: S;
  private n = 0;
  /** When tick 0 was (the first leader's clock, passed on with the state). */
  private t0: number;
  /** Ticks run lately (actions, positions, hash), and the states after them, to give a member that asks. */
  private readonly ran = new Map<number, Tick<A>>();
  /** From this tick on, one that is not in `ran` changed nothing (up to it, it is not known). */
  private ranFrom = 0;
  private confirmedN = 0;
  /** The last tick another member agreed on (a committee of one confirms its own: not this). */
  private agreedN = 0;
  /** Actions sent to the thing that no tick ran yet; which ran, per player (in its state, with their hash). */
  private readonly pool = new Map<string, Action<A>>();
  /** When each waiting action came here, and how far before that its own time (`at`) is taken. */
  private readonly came = new Map<string, readonly [at: number, rewind: number]>();
  /** The last tick that ran what players did (an action, a total). */
  private acted = 0;
  private readonly poolBy = new Map<string, number>();
  private wrong = 0;
  private readonly runs = new Map<string, Ran32>();
  private runsHash = 0;
  /** Attempts run lately (`by|id`): their player and id, the tick, and whether the step refused them. */
  private readonly tried = new Map<string, { by: string; id: string; n: number; r: 0 | 1 }>();
  /** The first tick whose attempts `tried` still has (all of them). */
  private triedFrom = 0;
  private triedIndex: { size: number; n: number; by: Map<string, [string, number, 0 | 1][]> } | undefined;
  /** This player's attempts waiting to hear how they went: when each was made. */
  private readonly trying = new Map<string, { at: number; done: (o: Outcome) => void }>();
  /** This player's actions: the session they are made in (when it started), and the last number. */
  private session = 0;
  private seq = 0;
  // ---- totals: each player's counted (kept by the committee) and their hash; those offered, not yet counted; this player's own
  private readonly counted = new Map<string, number>();
  private totalsHash = 0;
  private readonly offered = new Map<string, number>();
  private mine = 0;
  private mineSent = 0;
  private mineAt = -Infinity;
  private mineSentAt = -Infinity;
  // ---- who leads: the mandates (newest last), the committee as its leader signed it
  private chain: Mandate[] = [];
  private roster: Roster | undefined;
  private rosterSent = -1;
  private readonly mandateFns = new Set<(m: Mandate) => void>();
  /** Given when this leader gave way to another committee's (see `giveWay`), until that one's mandate comes. */
  private handover: Handover | undefined;
  /** What its leaders that gave way lately signed (this one too, if it led): shown with the mandate of whom they gave way to. */
  private words: { h: Handover; at: number }[] = [];
  /** Whom this leader gave way to, until that one's state comes. */
  private gaveTo: string | undefined;
  private readonly wayFns = new Set<(h: Handover) => void>();
  /** The highest term it stood or was asked to vote in, and a vote held back while it still heard its leader. */
  private standTerm = 0;
  private lateVote: { from: string; term: number; at: number } | undefined;
  /** The lead being handed to a player (`handTo`): at the leader, and at each member it told; when the last one went. */
  private handing: { to: string; term: number; at: number; n: number; told: boolean } | undefined;
  private handedAt = -Infinity;
  /** When this one last took the lead, and for how many rounds running its substitute was much nearer the others. */
  private ledAt = -Infinity;
  private nearer = { of: '', rounds: 0 };
  /** At the leader: the last tick each member confirmed. */
  private readonly ackedN = new Map<string, number>();
  /**
   * At the leader: when each member last confirmed a tick (or joined); and those that went silent
   * (a network gone without a word, its link not yet found closed), not chosen again until then.
   */
  private readonly ackAt = new Map<string, number>();
  private readonly benched = new Map<string, number>();
  /** Who said something of this thing: it runs it. */
  private readonly runsIt = new Set<string>();
  /** Before its first leader: whom this player asked whether it runs it, since when, and when it last did (`whoRunsIt`). */
  private readonly askedIf = new Map<string, number>();
  private askedIfAt = -Infinity;
  /** Before its first leader: those that run it, as others told this one, until when each is taken for a candidate (`namesIn`). */
  private readonly named = new Map<string, number>();
  /** Before its first leader: who refused this one its vote (they know of better ones), in the term it stands for. */
  private readonly refused = new Set<string>();
  private unstoodAt = -Infinity;
  /** Before its first leader: who asked this one, and when (`notYet`). */
  private readonly askers = new Map<string, number>();
  /** Before its first leader: who told this one that they know none either, and whom they know that runs it. */
  private readonly answered = new Set<string>();
  /** What this player did before it knew any leader: sent once it knows one. */
  private early: { a: Action<A>; s?: string }[] = [];
  /** Leaders most of their committee found lying, until when they are left out. */
  private readonly caught = new Map<string, number>();
  /** The leader whose term ended in a lie: not followed in that term. */
  private deposed: { term: number; leader: string } | undefined;
  /** A tick of the leader that came out otherwise here: waiting to hear whether most members got the same. */
  private doubt: { term: number; n: number; at: number } | undefined;
  /** When its committee last had as many members as it wants. */
  private wholeAt = -Infinity;
  /** What members got for a tick of the leader that came out otherwise (`term|tick|before|theirs|leader's`), and who. */
  private readonly disputes = new Map<string, Map<string, string | undefined>>();
  /** The tick this member ran from a newer copy of what the thing slept with than its leader's. */
  private staleAt = -1;
  /** The last settings summed (`configSum`). */
  private configOf: { of: Readonly<Record<string, unknown>>; sum: number } | undefined;
  /** Each player's newest total with its signature (with `verify`): what shows a total counted is real. */
  private readonly proofs = new Map<string, { v: number; s: string }>();
  /** Which actions their players really made, as this player knows. */
  private readonly evidence: Evidence<A>;
  /** Actions and totals of the leader's ticks this member has no evidence of yet: since when, and when it asked the leader for it. */
  private readonly unproven = new Map<string, { a: Action<A>; n: number; term: number; at: number; asked?: number; again?: true; none?: true }>();
  private readonly openTot = new Map<string, { v: number; at: number; asked?: number; again?: true; none?: true }>();
  private proofsAskedAt = -Infinity;
  /** What a member has that its leader does not run (`a` an action, `t` a total and what was counted), since when, and whether it was sent again. */
  private readonly leftOut = new Map<string, { at: number; was?: number; sent: boolean }>();
  private leftOutAt = -Infinity;
  /** When each player last asked for signatures here. */
  private readonly provedTo = new Map<string, number>();
  /** The last ticks, each with what it changed: to undo what a leader made up. And what one was found to have made up. */
  private undoLog: { n: number; at: number; s: S; th: number; rh: number; acted: number; tot: [string, number | undefined][]; runs: [string, Ran32 | undefined][]; wk: boolean }[] = [];
  private forged: { term: number; key?: string; p?: string; v?: number } | undefined;
  /** What confirmed ticks gave, until what they ran is shown to be their players'. */
  private dueGifts: { g: Gift; n: number; at: number }[] = [];
  /**
   * Waking (`slept`): what this one read (null: nothing was kept; undefined: not read yet) and when;
   * the reading under way, how many there were and when to ask again; whether the committee decided
   * (a tick with `wk`, or a state that says so); until when the leader holds what players do; the
   * leader's ticks a member holds until it read it too, and whether it read it a second time (its
   * leader read something else); and what players did meanwhile, to run on what it slept with.
   */
  private sleptIs: { v: number; at: number; s: unknown; tot: Map<string, number>; runs: Map<string, Ran32> } | null | undefined;
  private sleptAt = -Infinity;
  private reading: { at: number } | undefined;
  /** Read again on purpose: answers of the reads before it no longer count. */
  private readFrom = 0;
  private reads = 0;
  private readAt = -Infinity;
  private decided = false;
  private waking: number | undefined;
  private held: { raws: [string, unknown][]; until: number } | undefined;
  private reread = false;
  private since: Action<A>[] = [];
  /** When something last came from each player of the committee, whether this one left it, and what it goes on from if all its keepers went. */
  private readonly saidAt = new Map<string, number>();
  private left = false;
  private orphan: { s: S; n: number; z: number; awake: boolean } | undefined;
  /** Leading those left of a committee (most of it gone, or cut from it): what players did since, for the others' leader if they are still there (`MAX_SINCE` at most). */
  private apart: Action<A>[] | undefined;
  /** Since when this committee is those left of one (`Roster.f`), if it is. */
  private leftAt: number | undefined;
  /** Until this tick, a player's first total is what had been counted already (`BASELINE_MS`). */
  private baseTill = -1;
  /** The term as of the last look (`tick`), and since when. */
  private termSeen = 0;
  private termAt = -Infinity;
  private sampledAt = -Infinity;
  // ---- as leader
  private readonly acks = new Map<number, Set<string>>();
  private ackedAt = -Infinity;
  // ---- as member
  private heardAt = -Infinity;
  /** Since when its leader's ticks are too far behind the clock (`leaderGone`), and since when it has no leader to follow. */
  private behindSince = -Infinity;
  private goneAt = -Infinity;
  private readonly voted = new Map<number, string>();
  private election: { term: number; votes: Map<string, string>; at: number } | null = null;
  private askedAt = -Infinity;
  /** Leaders that gave way to this one and asked for its mandate: when each last did. */
  private readonly askedBy = new Map<string, number>();
  private readonly fns = new Set<(state: S, n: number, confirmed: boolean) => void>();
  // ---- predicted: ticks this member ran itself past its last real one while the leader's were late
  private pv: { base: number; ticks: { tick: Tick<A>; ran: Ran<S> }[]; tot: Map<string, number>; runs: Map<string, Ran32>; used: Set<string> } | undefined;
  private readonly viewFns = new Set<(state: S, n: number, predicted: boolean) => void>();
  /** What ticks run here gave (`gives`), waiting for them to be confirmed; and who is told. */
  private gifts: { g: Gift; n: number }[] = [];
  private readonly giftFns = new Set<(gift: Gift, tick: number) => void>();
  /** The leader's ticks as they come here: whose, when the last came, and the gaps between them (smoothed mean and deviation). */
  private gapOf: string | null = null;
  private tickAt = -Infinity;
  private gapMean = 0;
  private gapDev = 0;
  private runFrom = 0;
  /** The places in the leader's last tick, those this member saw lately, since when they are false to it, and who says so. */
  private told: readonly Position[] | undefined;
  private readonly nearSeen: (readonly Position[])[] = [];
  private nearAt = -Infinity;
  private falseFrom: number | undefined;
  private nearFaultAt = -Infinity;
  private readonly placesSaid = new Map<string, number>();
  /** The leader said its ticks change nothing now: it sends one only now and then (`quietMs`). */
  private leaderQuiet = false;
  /** While the leader is quiet, when something came for it to run: its silence counts from then (before, it owed no tick). */
  private stirredAt = -Infinity;
  /** At the leader: the last tick it sent, when, how many ticks running changed nothing, and the last that changed it. */
  private sentN = -1;
  private sentAt = -Infinity;
  private quietRun = 0;
  private changed = 0;
  /** At the leader: which of the two trees it is the root of (in its roster). */
  private treeX: 0 | 1 = 0;
  /** At the leader: what each candidate can carry, as last given (the substitute is a computer before a phone). */
  private readonly weights = new Map<string, number>();
  private rivalAt = -Infinity;
  private adopting = false;
  private mAskAt = -Infinity;
  /** When this one last told another committee's leader of the same term who leads here (`meets`). */
  private readonly metAt = new Map<string, number>();
  /** At the leader: members seen unable to keep it, how many ticks in a row. */
  private readonly away = new Map<string, number>();
  private readonly now: () => number;
  private readonly born: number;
  /** When the first committee's wait was over (`waitMs`), and when this one was last told another stood in its term. */
  private waited: number | undefined;
  private toldNo: { term: number; at: number } | undefined;
  /** What actions are signed under. */
  private readonly actsAs: string;

  constructor(private readonly o: CommitteeOptions<S, A>) {
    this.now = o.now ?? (() => Date.now());
    this.t0 = this.now();
    this.born = this.t0;
    this.session = Math.max(0, Math.floor(this.t0));
    this.st = plain(o.spec.spawn(o.id, this.ctx(0, new Map())), o.id);
    const t = o.actsAs ?? `m2p.cm.a/${o.id}`;
    this.evidence = new Evidence<A>({ signed: (a) => ({ t, by: a.by, i: a.id, d: { a } }), ...(o.verify ? { verify: (p, v, x) => o.verify!(p, v, x) } : {}), ...(o.verifyLater ? { verifyLater: (p, v, x) => o.verifyLater!(p, v, x) } : {}) });
    this.actsAs = t;
    this.list = this.choose();
  }

  /** The state as this player has it, and its tick. */
  get state(): S {
    return this.st;
  }
  get at(): number {
    return this.n;
  }
  /**
   * The tick from which every one since ran here, from the state of the one before: later than 0
   * once a whole state was taken as its leader gave it (one that joined, or missed something). What
   * was before it, this one has only the leader's word for.
   */
  get sawFrom(): number {
    return this.runFrom;
  }
  /** The hash of the state after tick `n`, as it ran here, while it is kept (the last seconds). */
  hashAt(n: number): number | undefined {
    return this.ran.get(n)?.h;
  }
  /**
   * Whether the committee knows what the thing slept with, if anything (`slept`; always without it).
   * Until then it goes on as spawned: its state may be replaced, it gives nothing and nothing should
   * keep it.
   */
  get awake(): boolean {
    return !this.o.slept || this.decided;
  }
  /**
   * What ran and what was counted, to be kept with its state (`slept` gives it back as `c`): so
   * whoever sends an action or its total again to the committee that wakes it counts nothing twice.
   * The newest players that fit in `bytes`, the same on every member at the same tick.
   */
  counts(bytes: number): { readonly q?: readonly (readonly [string, number])[]; readonly w?: readonly (readonly [string, number, number, number])[] } | undefined {
    let left = bytes;
    const newest = <T extends readonly unknown[]>(all: T[]): T[] => {
      const out: T[] = [];
      for (let i = all.length - 1; i >= 0; i--) {
        left -= JSON.stringify(all[i]).length + 1;
        if (left < 0) break;
        out.push(all[i]!);
      }
      return out.reverse();
    };
    const q = newest([...this.counted].map(([id, v]) => [id, v] as const));
    const w = newest([...this.runs].map(([id, r]) => [id, r[0], r[1], r[2]] as const));
    return q.length || w.length ? { ...(q.length ? { q } : {}), ...(w.length ? { w } : {}) } : undefined;
  }
  /** The last tick two members agreed on. */
  get confirmed(): number {
    return this.confirmedN;
  }
  /**
   * At the leader: the last tick that changed the thing (an action, a total, or its own step). While
   * its ticks change nothing it is quiet: it sends its members a tick only now and then, and those
   * that show it to others need send it only when this moves (and now and then).
   */
  get changedAt(): number {
    return this.changed;
  }
  /** The last tick that ran what players did (an action or a total), here: what time alone does since, `step` gives again. */
  get actedAt(): number {
    return this.acted;
  }
  get leader(): string | null {
    return this.leaderId;
  }
  get currentTerm(): number {
    return this.term;
  }
  get members(): readonly string[] {
    return this.list;
  }
  get isLeader(): boolean {
    return this.leaderId === this.o.me;
  }
  /**
   * Whether this player keeps the thing now: it is one of its committee and has its state. One just
   * chosen has it only once the leader's state gets here (a link may have to open first): until then
   * it shows what it showed from outside.
   */
  get keeping(): boolean {
    return this.holds && this.list.includes(this.o.me);
  }

  /** Milliseconds since this member heard its leader (0 at the leader); outside the committee, Infinity. */
  get silent(): number {
    return !this.keeping ? Infinity : this.isLeader ? 0 : this.now() - this.heardAt;
  }

  /** The member after the leader: it predicts first, passes the state down the other tree, and stands first if the leader goes. */
  get substitute(): string | null {
    return this.list.length > 1 && this.list[0] === this.leaderId ? this.list[1]! : null;
  }

  /**
   * What to show: the tick due by the clock, predicted with the actions this member has past the
   * leader's last one (`predicted`; with `predict: 'late'`, only while the leader's ticks are late).
   * The leader's tick replaces the prediction when it comes; nothing of value goes by a prediction
   * (see `confirmed`).
   */
  get view(): S {
    return this.pv?.ticks[this.pv.ticks.length - 1]?.ran.s ?? this.st;
  }
  /** The tick of `view`. */
  get viewAt(): number {
    return this.pv ? this.pv.base + this.pv.ticks.length : this.n;
  }
  /** Whether `view` is predicted (past the leader's last tick here). */
  get predicted(): boolean {
    return !!this.pv?.ticks.length;
  }
  /** Whether the leader's ticks are late here (two ticks at least, past its usual gaps): its substitute then shows the others what it predicts. */
  get late(): boolean {
    if (!this.leaderId || this.leaderId === this.o.me || !this.list.includes(this.o.me)) return false;
    const now = this.now();
    // (Just came into the committee, no tick of this leader seen yet: how late they usually are is not known.)
    if (this.gapOf !== this.leaderId || !Number.isFinite(this.tickAt)) return this.holds && Number.isFinite(this.heardAt) && now - Math.max(this.heardAt, this.stirredAt) >= this.fillMost();
    // The leader said it hands the lead over (it pauses until the other takes it): late after one tick.
    const handing = this.handing?.told && now - this.handing.at <= this.lease();
    return now - Math.max(this.tickAt, this.stirredAt) >= (handing ? this.tickMs() : this.fillAfter() + (this.quietHere() ? this.quietMs() : 0));
  }
  /** When its tick 0 was due, on the clock (`now`): tick `n` is due at `origin + n · tickMs`. */
  get origin(): number {
    return this.t0;
  }
  /** How many ticks past the last real one are shown at most (13 s of them; 40 to 240): nobody sees the thing stop while another leader is chosen. */
  get ahead(): number {
    return Math.min(AHEAD_TICKS[1], Math.max(AHEAD_TICKS[0], Math.ceil(AHEAD_MS / this.tickMs())));
  }

  /**
   * What the thing does on its own from a state at tick `from` to tick `to` (`ahead` at most): its
   * step with no actions, no positions and nothing added (timers, attacks, movement; it
   * decides nothing from players a screen outside the committee may see otherwise). What a player
   * outside the committee shows while the leader's next state is late.
   */
  extrapolate(state: S, from: number, to: number): S {
    const last = Math.min(to, from + this.ahead);
    let s = state;
    for (let n = from + 1; n <= last; n++) s = this.stepped(s, [], [], n, NOTHING, new Set());
    return s;
  }

  /** Each gift (`gives`) once the tick that gave it is confirmed here, with that tick. */
  onGift(fn: (gift: Gift, tick: number) => void): () => void {
    this.giftFns.add(fn);
    return () => this.giftFns.delete(fn);
  }

  /** Each time what to show changes: a tick, or a prediction (`predicted`; a newer one replaces it). */
  onView(fn: (state: S, n: number, predicted: boolean) => void): () => void {
    this.viewFns.add(fn);
    return () => this.viewFns.delete(fn);
  }

  /** Fewer members than it wants (`ideal`, else `size`): what it gives of value should stay provisional until it has them, or an outside audit. */
  get provisional(): boolean {
    const i = this.o.ideal;
    return this.list.length < (i === undefined ? this.k() : Math.max(1, Math.min(16, Math.floor(typeof i === 'function' ? i() : i))));
  }

  /**
   * Ticks that came out otherwise here than at the leader that sent them (another hash): its whole
   * state was asked for instead, unless most of the committee got the same as this one (`faulty`).
   */
  get mismatches(): number {
    return this.wrong;
  }

  /** Leaders this member saw most of their committee find at fault (`onFault`), left out for a while. */
  get faulty(): readonly string[] {
    const now = this.now();
    return [...this.caught].filter(([, until]) => until > now).map(([id]) => id);
  }

  /** A player's total as the committee counted it (0 if none). */
  countedOf(player: string): number {
    return this.counted.get(player) ?? 0;
  }

  /** Who leads, as its committee showed it (its newest mandate), and the ones before it (oldest first, `CHAIN` at most). */
  get mandate(): Mandate | undefined {
    return this.chain[this.chain.length - 1];
  }
  get mandates(): readonly Mandate[] {
    return this.chain;
  }

  /** Each time the mandate this player knows changes (a new leader, or the same with a new committee). */
  onMandate(fn: (m: Mandate) => void): () => void {
    this.mandateFns.add(fn);
    return () => this.mandateFns.delete(fn);
  }

  /**
   * Adds to this player's total (a hit, a point): it only grows, and the committee counts it once,
   * signed, whoever leads (sent to every member; the step sees it in `ctx.added`).
   */
  add(amount: number): void {
    if (!(Number.isFinite(amount) && amount > 0)) return;
    this.mine += amount;
    this.mineAt = this.now();
    this.sendTotal(this.mineAt);
  }

  /**
   * At the leader: a player's total that came another way (up a tree), already checked: counted in
   * the next tick. With its signature (`proof`), the members that ask for it get it.
   */
  offer(player: string, total: number, proof?: { v: number; s: string }): void {
    if (!this.acts(player)) return;
    if (proof) this.keepProof(player, proof.v, proof.s);
    if (!idOf(player) || totalOf(total) === null || total <= this.countedOf(player)) return;
    this.stir();
    if (total > (this.offered.get(player) ?? 0)) this.offered.set(player, total);
    if (this.offered.size > MAX_COUNTED) this.offered.delete(this.offered.keys().next().value!);
  }

  /** Each tick this player runs: the state, its number, and whether two members have agreed on it. */
  onState(fn: (state: S, n: number, confirmed: boolean) => void): () => void {
    this.fns.add(fn);
    return () => this.fns.delete(fn);
  }

  /** Does something to the thing: sent to every member, run once in the next tick of whoever leads. */
  act(action: { name: string; data: A; seen?: number }, also?: (a: Action<A>, signature?: string) => void): string {
    return this.acts(this.o.me) ? this.make(action, false, also).id : '';
  }

  /**
   * Does something whose outcome matters (picks up a chest): as `act`, and `outcome` says how it
   * went once the tick it ran in is confirmed: `confirmed`, `conflict` (the step refused it,
   * `ctx.refuse`) or `undone` (it never ran: it runs within a few seconds of being made or never).
   * Show it at once, and keep it only once confirmed. Eight wait at most: one more is undone at once.
   * A player outside the committee hears it from the state the leader sends it (`heard`).
   */
  attempt(action: { name: string; data: A; seen?: number }, also?: (a: Action<A>, signature?: string) => void): { id: string; outcome: Promise<Outcome> } {
    if (this.trying.size >= MAX_TRYING || !this.acts(this.o.me)) return { id: '', outcome: Promise.resolve('undone') };
    const a = this.make(action, true, also);
    return { id: a.id, outcome: new Promise<Outcome>((done) => this.trying.set(a.id, { at: a.at!, done })) };
  }

  private acts(player: string): boolean {
    return this.o.acts?.(player) !== false;
  }

  private make(action: { name: string; data: A; seen?: number }, attempt: boolean, also?: (a: Action<A>, signature?: string) => void): Action<A> {
    const id = `${this.o.me.slice(0, 16)}:${this.session}:${++this.seq}`;
    let a: Action<A> = { id, by: this.o.me, name: action.name, data: action.data, tick: this.n, at: this.now(), ...(action.seen !== undefined ? { seen: action.seen } : {}), ...(attempt ? { attempt: true as const } : {}) };
    let s: string | undefined;
    if (this.o.sign) {
      // As the others get it (JSON), so what is signed is what every one of them runs.
      a = this.actionOf(JSON.parse(JSON.stringify(a)) as Record<string, unknown>) ?? a;
      s = this.o.sign({ t: this.actsAs, by: a.by, i: a.id, d: { a } });
    }
    this.evidence.sure(a, s);
    // Kept here too only by a member (it may lead next): one outside has no use for it.
    if (this.list.includes(this.o.me)) this.take(a);
    else if (!this.leaderId && this.early.length < MAX_POOL_EACH) this.early.push({ a, ...(s !== undefined ? { s } : {}) });
    for (const m of this.targets()) if (m !== this.o.me) this.send(m, { k: 'a', a, ...(s !== undefined ? { s } : {}) });
    also?.(a, s);
    return a;
  }
  /** The message that passes an action on, with its signature. */
  private passOn(a: Action<A>): Record<string, unknown> {
    const s = this.evidence.signatureOf(a);
    return { k: 'a', a, ...(s !== undefined ? { s } : {}) };
  }

  /**
   * The attempts of each player run lately, as `[id, tick, refused]` (1: refused), for the leader
   * to send each player outside the committee its own with the state (`heard`); `since`: the first
   * tick whose attempts it has, all of them.
   */
  triedBy(player: string, max = 64): { tried: readonly (readonly [string, number, 0 | 1])[]; since: number } {
    const all = this.triedOf(player);
    if (all.length <= max) return { tried: all, since: this.triedFrom };
    // Cut short (the newest): complete only from the tick after the newest left out.
    return { tried: all.slice(-max), since: Math.max(this.triedFrom, all[all.length - max - 1]![1] + 1) };
  }

  private triedOf(player: string): readonly (readonly [string, number, 0 | 1])[] {
    if (!this.tried.size) return [];
    let ix = this.triedIndex;
    if (!ix || ix.size !== this.tried.size || ix.n !== this.n) {
      ix = this.triedIndex = { size: this.tried.size, n: this.n, by: new Map() };
      for (const x of this.tried.values()) {
        const l = ix.by.get(x.by);
        if (l) l.push([x.id, x.n, x.r]);
        else ix.by.set(x.by, [[x.id, x.n, x.r]]);
      }
    }
    return ix.by.get(player) ?? [];
  }

  /** Every attempt run lately, newest first, `max` at most, as `[player, id, tick, refused]` (down a crowd's trees), and from which tick it has them all. */
  triedAll(max = 64): { tried: readonly (readonly [string, string, number, 0 | 1])[]; since: number } {
    const out: [string, string, number, 0 | 1][] = [];
    const all = [...this.tried.values()];
    let i = all.length - 1;
    for (; i >= 0 && out.length < max; i--) out.push([all[i]!.by, all[i]!.id, all[i]!.n, all[i]!.r]);
    // Cut short: complete only from the tick after the newest left out.
    return { tried: out, since: i >= 0 ? Math.max(this.triedFrom, all[i]!.n + 1) : this.triedFrom };
  }

  /**
   * How this player's attempts went, from a state its leader sent (a player outside the committee):
   * its attempts run lately (`triedBy`) and from which tick it has them all, the last confirmed
   * tick and when tick 0 was. One run in a confirmed tick is `confirmed` or `conflict`; one not run
   * once every tick it could run in is confirmed (and in the list) is `undone`.
   */
  heard(tried: readonly (readonly [string, number, 0 | 1])[], since: number, confirmed: number, origin: number): void {
    if (!this.trying.size || !Number.isFinite(origin) || !Number.isFinite(since)) return;
    const mine = new Map<string, { n: number; r: 0 | 1 }>();
    for (const x of tried.slice(0, MAX_TRIED)) mine.set(x[0], { n: x[1], r: x[2] });
    this.settle((id) => mine.get(id), since, confirmed, origin);
  }

  /** This player's attempts whose outcome is known: told, and forgotten. */
  private settle(of: (id: string) => { n: number; r: 0 | 1 } | undefined, since: number, confirmed: number, origin: number): void {
    // Every tick due by then is confirmed: an attempt not run in one of them never runs (if the
    // list has every tick it could have run in: from a second before it was made).
    const until = origin + confirmed * this.tickMs(), from = origin + since * this.tickMs();
    for (const [id, t] of [...this.trying]) {
      const x = of(id);
      const o: Outcome | null = x ? (x.n <= confirmed ? (x.r ? 'conflict' : 'confirmed') : null) : until > t.at + TRY_MS && from <= t.at - 1000 ? 'undone' : null;
      if (!o) continue;
      this.trying.delete(id);
      t.done(o);
    }
  }

  /** The attempts run in tick `n` kept (for twice `TRY_MS`, `MAX_TRIED` at most), and those older let go. */
  private keepTried(tried: Ran<S>['tried'], n: number): void {
    for (const [by, id, r] of tried) this.tried.set(`${by}|${id}`, { by, id, n, r });
    const keep = Math.ceil((2 * TRY_MS) / this.tickMs());
    if (n - keep > this.triedFrom) this.triedFrom = n - keep;
    for (const [k, x] of this.tried) {
      if (x.n >= n - keep && this.tried.size <= MAX_TRIED) break;
      this.tried.delete(k);
      if (x.n >= this.triedFrom) this.triedFrom = x.n + 1;
    }
  }

  /** Whether an attempt may run in tick `n`: due within `TRY_MS` of when it was made, and not long before. */
  private inTime(a: Action<A>, n: number): boolean {
    if (!a.attempt) return true;
    const t = this.t0 + n * this.tickMs();
    return a.at !== undefined && t <= a.at + TRY_MS && a.at <= t + 1000;
  }

  /**
   * An action of player `by` that came another way (up a tree, signed by `by`): waiting for the next
   * tick, at the leader passed to the members too (one that takes over has it), and at another
   * member (the substitute, root of the other tree) passed to the leader. Run once.
   */
  relay(raw: unknown, by: string, signature?: string): void {
    const a = isObj(raw) ? this.actionOf(raw) : null;
    if (!a || a.by !== by || !this.acts(by) || this.tooOld(a)) return;
    this.evidence.sure(a, signature);
    this.evidenceCame(a);
    if (this.pool.has(`${a.by}|${a.id}`) || this.ranAlready(a)) return;
    this.take(a);
    if (this.isLeader) {
      for (const m of this.list) if (m !== this.o.me) this.send(m, this.passOn(a));
    } else if (this.leaderId && this.list.includes(this.o.me)) this.send(this.leaderId, this.passOn(a));
  }

  /** Whether an action passed on by another was made long before this thing's first tick (kept from another time, to be run again). */
  private tooOld(a: Action<A>): boolean {
    return a.at !== undefined && a.at < this.t0 - OLD_ACTION_MS;
  }

  /** An action this member had no evidence of, if this shows it was its player's. */
  private evidenceCame(a: Action<A>): void {
    const key = `${a.by}|${a.id}`, x = this.unproven.get(key);
    if (x && this.evidence.knows(x.a)) this.unproven.delete(key);
  }

  /** Takes an action once its signature is checked (off the page's thread if it can), as of when it came. */
  private takeChecked(a: Action<A>, s: string | undefined, from: string, all = false): void {
    if (from !== a.by && this.tooOld(a)) return;
    const at = this.now();
    this.evidence.check(a, s, (ok) => {
      if (!ok || this.left) return;
      this.evidenceCame(a);
      this.take(a, from, all, at);
    });
  }

  /**
   * At the leader: hands the lead to `player` (the one that touches the ball, say). It joins the
   * committee first if it is not in it; once it has the latest tick, it stands for the next term with
   * the votes of this one and every member at once, while this one pauses (a tick or two). Never two
   * at once: if it does not take over within a lease, this one goes on. False when this one does
   * not lead, a hand-over is under way, or the last was less than a second ago.
   */
  handTo(player: string): boolean {
    const now = this.now();
    if (!this.isLeader || player === this.o.me || !idOf(player) || this.handing || now - this.handedAt < 1000 || this.o.audit) return false;
    if (!this.list.includes(player)) {
      this.list = [this.o.me, player, ...this.list.slice(1)].slice(0, Math.max(this.k(), 2));
      this.signRoster();
      this.send(player, this.snapshot(this.term));
    }
    this.handing = { to: player, term: Math.max(this.term, this.standTerm) + 1, at: now, n: this.n, told: false };
    this.handedAt = now;
    return true;
  }

  /** A message of the committees: true when it was one. */
  receive(from: string, raw: unknown): boolean {
    if (!isObj(raw) || raw.t !== COMMITTEE_TAG) return false;
    if (raw.i !== this.o.id) return true;
    if (this.left) return true;
    const now = this.now();
    const t = termOf(raw.term);
    if (this.list.includes(from)) {
      if (this.saidAt.size > 64) this.saidAt.clear();
      this.saidAt.set(from, now);
    }
    if (!this.runsIt.has(from)) {
      // It runs it after all (its page opened it later): it may keep it from now on.
      if (this.benched.get(from)! > now + BENCH_MS) this.benched.delete(from);
      if (this.runsIt.size >= 256) this.runsIt.clear();
      this.runsIt.add(from);
    }
    switch (raw.k) {
      case 'w':
        // Asked by one that sees no leader yet whether this player runs the thing: it does, and who leads it.
        if (this.o.audit) return true;
        if (this.leaderId) this.send(from, { ...this.whoLeads(true), n: this.n });
        else this.notYet(from, now);
        return true;
      case 'i':
        this.namesIn(raw.m, now);
        if (!this.term && this.answered.size < MAX_NAMED) this.answered.add(from);
        // Not its vote: it knows of better ones. With too few left to be chosen, this one stands again when its turn comes among them.
        if (this.election && !this.term && t === this.election.term && this.list.includes(from) && this.refused.add(from).size > this.list.length - this.votesNeeded()) {
          this.unstand();
          this.unstoodAt = now;
        }
        return true;
      case 'l':
        // One of the committee goes (it says so): the others go on at once, without it.
        if (!this.list.includes(from)) return true;
        this.benched.set(from, now + BENCH_MS);
        this.list = this.list.filter((m) => m !== from);
        if (this.isLeader) this.signRoster();
        else if (from === this.leaderId) this.heardAt = this.stirredAt = -Infinity;
        return true;
      case 'a':
        // Those left of a committee that went on apart: what was done there meanwhile (each runs once).
        if (Array.isArray(raw.as)) {
          for (const x of raw.as.slice(0, MAX_TICK_ACTS)) {
            const a = Array.isArray(x) && isObj(x[0]) ? this.actionOf(x[0]) : null;
            if (a && this.acts(a.by) && this.pool.size < MAX_POOL) this.takeChecked(a, sigOf((x as unknown[])[1]), from, true);
          }
        } else if (isObj(raw.a)) {
          const a = this.actionOf(raw.a);
          if (!a || !this.acts(a.by)) return true;
          // From its actor (not passed on): to the leader too, or to the committee as this one knows it,
          // in case the actor did not know it.
          const key = `${a.by}|${a.id}`, sig = sigOf(raw.s);
          // Passed on by another, or to the leader (it must be able to show it): its signature first.
          if (a.by !== from || this.isLeader) return this.takeChecked(a, sig, from), true;
          this.evidence.straight(a, sig);
          this.evidenceCame(a);
          if (!this.pool.has(key) && !this.ranAlready(a))
            for (const m of this.leaderId ? [this.leaderId] : this.list) if (m !== this.o.me && m !== from) this.send(m, this.passOn(a));
          this.take(a, from);
          // The one that leads next must be able to show it too: checked meanwhile, if it costs the page nothing.
          if (this.o.verifyLater && this.substitute === this.o.me) this.evidence.check(a, sig, () => {});
        }
        return true;
      case 't': {
        // A player's total, signed: kept to be counted by whoever leads (passed on as an action is).
        const v = totalOf(raw.v);
        if (v !== null) this.totalIn(from, v, raw.s, from);
        return true;
      }
      case 'u': {
        // A player's total passed on by a member: checked again (the member may lie), then kept.
        const p = idOf(raw.p), v = totalOf(raw.v);
        if (p && v !== null) this.totalIn(p, v, raw.s, from);
        return true;
      }
      case 'b': {
        // A tick from a leader.
        const n = intOf(raw.n);
        const list = this.listOf(raw.m);
        if (t === null || n === null || !list || list[0] !== from) return true;
        // A leader found lying: not followed in that term (the members elect another).
        if (this.deposed && this.deposed.leader === from && t <= this.deposed.term) return true;
        if (t < this.term) return this.send(from, { k: 'x', term: this.term, l: this.leaderId, m: this.list, ...this.shown() }), true;
        // A higher term is followed with its mandate only (it comes with the whole state): asked for.
        if (t > this.term && this.o.verify && !this.chain.some((m) => m.term === t && m.l === from)) return this.ask(from, now), true;
        // Two of the same term (two committees that started apart, or a newcomer alone before it saw
        // the one there is): their leaders settle it, and nobody follows them in turns.
        if (t === this.term && this.leaderId !== from) {
          if (this.led(now)) return this.meets(from, t, undefined, now), true;
          if (this.o.verify && !this.chain.some((m) => m.term === t && m.l === from)) return this.ask(from, now), true;
        }
        if (t > this.term || this.leaderId !== from) this.follow(from, t, list);
        this.listIs(list);
        this.heardAt = now;
        this.gap(from, now, raw.u === 1);
        this.rosterIn(raw.r, from, t);
        // The ticks the leader did not send (from `w` on) changed nothing: the state before this tick is as it is here.
        const w = intOf(raw.w);
        if (w !== null && n !== null && w <= this.n + 1 && n > this.n + 1) this.n = n - 1;
        const c = intOf(raw.c);
        if (c !== null && c > this.confirmedN && c <= this.n) this.confirm(c);
        // A tick of this leader came out otherwise here: nothing more of it is run until the others say what they got.
        if (this.doubt?.term === t) return true;
        // Waiting to have read what the thing slept with: the leader's ticks wait too (in order).
        if (this.held) {
          if (this.held.raws.length < 64) this.held.raws.push([from, raw]);
          return true;
        }
        if (n <= this.n) return true;
        if (n > this.n + 1) return this.ask(from, now), true;
        const tick = this.tickOf(raw, n);
        if (!tick) return true;
        // The tick it wakes at: run as the leader did, from what this member read itself.
        let mine = tick;
        if (tick.wk !== undefined && !this.awake) {
          const k = this.sleptIs;
          if (k === undefined || (!this.reread && !this.sameKept(tick.wk))) {
            // Not read yet, or the leader read something else (kept or gone meanwhile?): read, once more at most.
            if (k !== undefined) {
              this.reread = true;
              this.reading = undefined;
              this.readFrom++;
              this.sleptIs = undefined;
              this.readAt = -Infinity;
            }
            this.readSlept();
            this.held = { raws: [[from, raw]], until: now + WAKE_WAIT_MS };
            return true;
          }
          if (!this.sameKept(tick.wk)) {
            // Kept by another committee since this one started: which came first is not known here, so the leader's state is taken.
            if (k && k.at >= this.t0 - KEPT_BEFORE_MS) {
              this.decided = true;
              return this.ask(from, now, true), true;
            }
            // Nothing is kept, or it was before this one started, so its leader read it too: run from
            // that. The leader's tick comes out otherwise, and most of the committee say so.
            mine = { ...tick, wk: k ? [k.v, k.at] : 0 };
            // (An older one than this member read, or none yet: an honest leader that read it a moment sooner says the same.)
            if (k && (tick.wk === 0 || tick.wk[0] < k.v)) this.staleAt = n;
          }
        }
        const next = this.run(this.st, mine);
        const got = this.hashOf(next);
        if (got !== tick.h) {
          if ((raw.g ?? 0) !== this.configSum(n)) this.staleAt = n;
          this.wrong++;
          // The others told what they got: if most of the committee got this, the leader lied (it
          // goes); if not within a moment, this one is the odd one and asks for the whole state.
          const before = this.mix(hashState(this.st), (this.totalsHash + this.runsHash) >>> 0);
          this.doubt = { term: t, n, at: now };
          for (const m of list) if (m !== this.o.me && m !== from) this.send(m, { k: 'd', term: t, n, p: before, h: got, l: tick.h, ...(this.o.engine ? { e: this.o.engine } : {}) });
          this.dispute(`${t}|${n}|${before}|${got}|${tick.h}`, this.o.me, now, this.o.engine);
          return true;
        }
        this.holds = true;
        this.advance(next, tick, true);
        this.told = tick.near;
        if (!this.o.audit) this.send(from, { k: 'k', term: t, n, h: tick.h });
        // The leader's tick replaces what was predicted; what is still ahead of it is predicted again from it.
        if (this.pv) this.repredict();
        return true;
      }
      case 'p': {
        // A member asks for the signatures of totals this leader counted and of actions it ran: those it has.
        // (To anyone that asks, a few times a second: what is signed is no secret, and one asking may be a member this leader does not count yet.)
        if (now - (this.provedTo.get(from) ?? -Infinity) < PROOFS_EVERY_MS) return true;
        this.provedTo.set(from, now);
        if (this.provedTo.size > 64) this.provedTo.delete(this.provedTo.keys().next().value!);
        this.prove(from, raw.q, raw.a, true);
        return true;
      }
      case 'o': {
        // Signatures (from the leader, or a member that had them): each kept once checked.
        if (Array.isArray(raw.q))
          for (const x of raw.q.slice(0, MAX_PROOFS)) {
            const p = Array.isArray(x) ? idOf(x[0]) : null, v = Array.isArray(x) ? totalOf(x[1]) : null;
            if (p && v !== null) this.totalIn(p, v, x[2], from, true);
          }
        if (Array.isArray(raw.a))
          for (const x of raw.a.slice(0, MAX_PROOFS)) {
            const a = Array.isArray(x) && isObj(x[0]) ? this.actionOf(x[0]) : null;
            if (!a || !this.unproven.has(`${a.by}|${a.id}`)) continue;
            this.evidence.check(a, sigOf((x as unknown[])[1]), (ok) => {
              if (ok) this.evidenceCame(a);
              // (Shown by its leader, and not its player's signature, or of something else than what it ran.)
              const open = this.unproven.get(`${a.by}|${a.id}`);
              if (open && from === this.leaderId) open.none = true;
            });
          }
        // What its leader says it has no signature of, though it ran or counted it.
        if (from === this.leaderId && Array.isArray(raw.no))
          for (const x of raw.no.slice(0, MAX_PROOFS)) {
            const p = Array.isArray(x) ? idOf(x[0]) : null, what = Array.isArray(x) ? (x as unknown[])[1] : undefined;
            const open = p === null ? undefined : typeof what === 'number' ? this.openTot.get(p) : this.unproven.get(`${p}|${String(what)}`);
            if (open?.asked !== undefined) open.none = true;
          }
        return true;
      }
      case 'd': {
        // A member could not have the signature of a total its leader counted, or of an action it ran: this one asks too.
        const total = Array.isArray(raw.tq), done = Array.isArray(raw.aq);
        if (total || done) {
          const of = (total ? raw.tq : raw.aq) as unknown[];
          const p = idOf(of[0]), x = total ? totalOf(of[1]) : idOf(of[1]);
          if (t === null || t !== this.term || !p || x === null || !this.list.includes(from) || from === this.leaderId || !this.o.verify) return true;
          // Had here: shown to the one that asked (the leader's answer may have been lost).
          if (this.prove(from, total ? [[p, x]] : [], total ? [] : [[p, x]])) return true;
          this.dispute(total ? `${t}|t|${p}|${x}` : `${t}|a|${p}|${x}`, from, now);
          const open = total ? this.openTot.get(p) : this.unproven.get(`${p}|${x}`);
          if (open) open.at = -Infinity;
          return true;
        }
        // A member has something its leader never runs (sent to it again): this one says so itself if it has it too.
        if (Array.isArray(raw.lo)) {
          const kind = raw.lo[0] === 't' ? 't' : 'a', p = idOf(raw.lo[1]), x = kind === 't' ? '' : idOf(raw.lo[2]);
          if (t !== null && t === this.term && p && x !== null && this.list.includes(from) && from !== this.leaderId) this.dispute(`${t}|l|${kind}|${p}|${x}`, from, now);
          return true;
        }
        // The places its leader gives are not where this member sees them.
        if (raw.np === 1) {
          if (t !== null && t === this.term && this.list.includes(from) && from !== this.leaderId) this.placesSaid.set(from, now);
          return true;
        }
        // A member got another hash than the leader for one of its ticks, from the same state: what it got.
        const n = intOf(raw.n);
        if (t === null || n === null || t !== this.term || !this.list.includes(from) || from === this.leaderId) return true;
        if (typeof raw.p !== 'number' || typeof raw.h !== 'number' || typeof raw.l !== 'number') return true;
        this.dispute(`${t}|${n}|${raw.p}|${raw.h}|${raw.l}`, from, now, typeof raw.e === 'string' && raw.e.length <= 16 ? raw.e : undefined);
        return true;
      }
      case 'k': {
        // A member ran this tick and got the same: confirmed.
        const n = intOf(raw.n);
        if (!this.isLeader || t !== this.term || n === null || !this.list.includes(from)) return true;
        const mine = this.ran.get(n);
        if (!mine || raw.h !== mine.h) return true;
        this.ackedAt = now;
        if (n > (this.ackedN.get(from) ?? -1)) this.ackedN.set(from, n);
        this.ackAt.set(from, now);
        let set = this.acks.get(n);
        if (!set) this.acks.set(n, (set = new Set()));
        set.add(from);
        // Confirmed once most of the committee has it (with the leader): whoever is elected next has it too.
        if (n > this.confirmedN && set.size >= Math.max(1, this.needed() - 1)) this.confirm(n);
        if (n > this.agreedN) this.agreedN = n;
        return true;
      }
      case 'm':
        // A leader that gave way to this one asks for its mandate: once a second at most for each.
        if (this.isLeader && now - (this.askedBy.get(from) ?? -Infinity) >= 1000) {
          this.askedBy.set(from, now);
          if (this.askedBy.size > 64) this.askedBy.delete(this.askedBy.keys().next().value!);
          this.send(from, { k: 'x', term: this.term, l: this.o.me, m: this.list, n: this.n, md: this.chain });
        }
        // (It gave way to the one that asks, which gave way to it: said, so that one of the two goes on.)
        else if (this.leaderId === from && this.gaveTo === from) this.send(from, { k: 'x', term: this.term, l: from, m: [from], g: this.words[this.words.length - 1]?.h });
        return true;
      case 'r':
        // Another committee's mandate, met by a member or by a player that follows one of the two: this
        // leader judges it (checking its signatures a few times a second at most, whoever sends them).
        if (this.isLeader && Array.isArray(raw.md) && (this.list.includes(from) || now - this.rivalAt >= RIVAL_MS / 4)) {
          if (!this.list.includes(from)) this.rivalAt = now;
          this.met(raw.md);
        }
        return true;
      case 'g':
        // A member that fell behind (or got another hash): the whole state.
        if (this.isLeader && (this.list.includes(from) || this.auditing().includes(from))) this.send(from, this.snapshot(this.term));
        return true;
      case 's': {
        const n = intOf(raw.n), z = typeof raw.z === 'number' && Number.isFinite(raw.z) ? raw.z : null;
        const list = this.listOf(raw.m);
        if (t === null || n === null || z === null || !list || list[0] !== from || t < this.term) return true;
        if (this.deposed && this.deposed.leader === from && t <= this.deposed.term) return true;
        // A higher term with a mandate this member can check, or not at all.
        if (t > this.term && (!this.proven(raw.md, t, from) || this.keeps(raw.md, now))) return true;
        // Its counted totals, checked with the rest by the hash (a big one came in pieces).
        const counted = this.countedIn(raw.q);
        const runs = this.runsIn(raw.w);
        if (!counted || !runs) return true;
        let th = 0, rh = 0;
        for (const [id, v] of counted) th = (th + part(id, v)) >>> 0;
        for (const [id, r] of runs) rh = (rh + ranPart(id, r)) >>> 0;
        if (typeof raw.h !== 'number' || this.mix(hashState(raw.s), (th + rh) >>> 0) !== raw.h) return true;
        // Two of the same term: as with ticks.
        if (t === this.term && this.leaderId !== from && !this.meets(from, t, raw.md, now)) return true;
        if (t > this.term || this.leaderId !== from) this.follow(from, t, list, raw.md);
        this.listIs(list);
        this.heardAt = now;
        // (Its leader's state as of now: what is late is counted from here.)
        if (this.gapOf === from) this.tickAt = now;
        this.chainIn(raw.md, from);
        this.rosterIn(raw.r, from, t);
        // (The very state it had at that tick: nothing is taken on the leader's word.)
        if (n !== this.n || this.ran.get(n)?.h !== raw.h) this.runFrom = n;
        // Which actions ran, as the leader's state says: those it ran here and the leader did not wait again.
        this.runs.clear();
        for (const [id, r] of runs) this.runs.set(id, r);
        this.runsHash = rh;
        // The attempts run lately, so their actors still hear how they went.
        this.tried.clear();
        this.triedFrom = Math.min(n, intOf(raw.tf) ?? n);
        if (Array.isArray(raw.tr))
          for (const x of raw.tr.slice(0, MAX_TRIED)) {
            const by = Array.isArray(x) ? idOf(x[0]) : null, id = Array.isArray(x) ? idOf(x[1]) : null, tn = Array.isArray(x) ? intOf(x[2]) : null;
            if (by && id && tn !== null && tn <= n && (x[3] === 0 || x[3] === 1)) this.tried.set(`${by}|${id}`, { by, id, n: tn, r: x[3] });
          }
        this.giveBack(-1);
        for (const [key, a] of [...this.pool]) if (this.ranAlready(a)) this.unpool(key);
        this.st = plain(raw.s as S);
        this.n = n;
        this.t0 = z;
        // (What players did is in it, kept or not: whoever keeps it should see it as done now.)
        this.acted = n;
        // Whether it woke was decided before: nothing more to read. If not, this member reads what it
        // slept with too, and has what players did meanwhile.
        if (raw.wd === 1) this.decided = true;
        else if (this.decided) {
          // (It had it awake, and goes on to a committee that has not read it yet: it is read again, as it is kept now.)
          this.decided = false;
          this.sleptIs = undefined;
          this.reading = undefined;
          this.readFrom++;
          this.readAt = -Infinity;
        }
        this.baseTill = intOf(raw.bt) ?? -1;
        this.orphan = undefined;
        this.since = [];
        if (!this.awake) {
          if (Array.isArray(raw.sa)) for (const x of raw.sa.slice(0, MAX_SINCE)) {
            const a = isObj(x) ? this.actionOf(x) : null;
            if (a) this.since.push(a);
          }
          this.readSlept();
        }
        this.counted.clear();
        for (const [id, v] of counted) this.counted.set(id, v);
        this.totalsHash = th;
        for (const [id, v] of [...this.offered]) if (v <= this.countedOf(id)) this.offered.delete(id);
        this.ran.clear();
        this.ranFrom = n;
        this.undoLog = [];
        this.pv = undefined;
        // What its own ticks gave, not yet confirmed, may not be what the leader's did: the others give it.
        this.gifts = [];
        this.confirmedN = Math.min(this.confirmedN, n);
        const c = intOf(raw.c);
        this.confirm(Math.min(n, c ?? n));
        this.agreedN = this.confirmedN;
        this.holds = true;
        this.gaveTo = undefined;
        this.payBack(from);
        // What still waits here goes to the leader (it may never have had it).
        for (const a of this.pool.values()) this.send(from, this.passOn(a));
        this.mineSentAt = -Infinity;
        for (const fn of [...this.fns]) fn(this.st, this.n, this.n <= this.confirmedN);
        this.showView();
        return true;
      }
      case 'v': {
        // A member asks to lead the next term: granted once a term, when this one no longer hears
        // its leader, and only to a member at least as far along (one behind is sent the ticks it
        // lacks, and asks again): a tick most of the committee has is never lost.
        const n = intOf(raw.n);
        if (t === null || n === null || t <= this.term || this.o.audit) return true;
        // Before the first leader, in a crowd each knows of others: the best of those that run it is chosen, as far as the voters know.
        if (!this.term && !this.leaderId) {
          this.namesIn([from], now);
          if (!this.election) this.listIs(this.choose());
          if (!this.itsTurn(from, now)) return this.notYet(from, now, t), true;
        }
        // Outside it, its keepers all gone: this one too would take it over.
        else if (!this.list.includes(this.o.me)) this.takeOver(now);
        // Not one of the committee any more: told who is. (Before the first leader there is none: whoever's turn it is may lead it.)
        if (!this.list.includes(from) && (this.term || this.leaderId)) return this.send(from, this.whoLeads()), true;
        // Found lying: never voted for while left out.
        if ((this.caught.get(from) ?? -Infinity) > now) return true;
        this.standTerm = Math.max(this.standTerm, t);
        // The lead handed to the one asking (the leader said so): it may stand while the leader is there.
        const handed = !!this.handing && this.handing.to === from && t >= this.handing.term && now - this.handing.at < this.lease();
        // A leader that holds its lease (its members answer) votes for nobody: a member with a bad link to it cannot unseat it.
        if (this.isLeader && !handed) return true;
        // (Its own leader may stand again, above another committee's term: `climb`.)
        // (Those that take over from what they were shown vote for any of them: each was shown about the same.)
        // (One just chosen that has none of its state yet votes for any that asks.)
        const at = this.orphan || !this.holds ? 0 : this.n;
        const leaderAlive = !handed && this.leaderId !== null && this.leaderId !== this.o.me && this.leaderId !== from && !this.leaderGone(now);
        // Still hearing its leader (it went a moment ago, this one hears it last): the vote is kept for
        // when it stops hearing it, so the one that asked does not wait for its next turn.
        if (leaderAlive && n >= at && !this.voted.has(t)) this.lateVote = { from, term: t, at: now };
        // Already voted in that term for another (an election long gone, maybe): told so with the
        // highest term this one knows, so the one that asked stands again above it at once.
        if (!leaderAlive && n >= at && (this.voted.get(t) ?? from) !== from) return this.send(from, { k: 'y', term: t, no: this.standTerm }), true;
        // (Behind this one: the ticks it lacks, though this one still hears the leader: it asks again with them.)
        if (n < at && !this.voted.has(t)) {
          const z: Record<string, unknown>[] = [];
          let w = n + 1;
          if (w > this.ranFrom) for (const tk of [...this.ran.values()].sort((a, b) => a.n - b.n)) {
            if (tk.n < w) continue;
            // (Those between that it does not have changed nothing: the leader was quiet, and never sent them.)
            z.push({ n: tk.n, ...(tk.n > w ? { w } : {}), a: tk.acts, p: tk.near, ...(tk.tot.length ? { q: tk.tot } : {}), ...(tk.wk !== undefined ? { wk: tk.wk } : {}), h: tk.h });
            w = tk.n + 1;
          }
          if (z.length) this.send(from, { k: 'y', term: t, z });
          return true;
        }
        if (leaderAlive || n < at || (this.voted.get(t) ?? from) !== from) return true;
        this.voted.set(t, from);
        this.send(from, { k: 'y', term: t, ...(this.o.sign ? { s: this.o.sign(voteOf(this.o.id, t, from)) } : {}) });
        return true;
      }
      case 'y': {
        // A vote, signed: it goes in this leader's mandate.
        if (!this.election || t !== this.election.term || !this.list.includes(from)) return true;
        // Not a vote: that member is further along; the ticks this one lacks, run here, and the vote asked again.
        if (Array.isArray(raw.z)) {
          if (this.catchUp(raw.z)) this.send(from, { k: 'v', term: t, n: this.n });
          return true;
        }
        // Not a vote: that member voted in this term already, and knows a higher one: this one stands again above it.
        const no = intOf(raw.no);
        if (no !== null) {
          if (no >= t) {
            this.standTerm = Math.max(this.standTerm, no);
            this.election = null;
            this.toldNo = { term: no, at: now };
          }
          return true;
        }
        const sig = typeof raw.s === 'string' && raw.s.length <= 256 ? raw.s : '';
        if (this.o.verify && !this.o.verify(from, voteOf(this.o.id, t, this.o.me), sig)) return true;
        this.election.votes.set(from, sig);
        if (this.election.votes.size >= this.votesNeeded()) this.lead(this.election.term, now);
        return true;
      }
      case 'h': {
        // The leader hands the lead to a member: that one stands now, and every member votes for it.
        const to = idOf(raw.to);
        if (t === null || !to || from !== this.leaderId || t <= this.term || !this.list.includes(to)) return true;
        this.handing = { to, term: t, at: now, n: this.n, told: true };
        if (to === this.o.me) {
          const term = Math.max(t, this.standTerm + 1);
          this.standTerm = term;
          this.election = { term, votes: new Map([[this.o.me, this.o.sign ? this.o.sign(voteOf(this.o.id, term, this.o.me)) : '']]), at: now };
          this.voted.set(term, this.o.me);
          if (this.election.votes.size >= this.votesNeeded()) this.lead(term, now);
          else for (const m of this.list) if (m !== this.o.me) this.send(m, { k: 'v', term, n: this.n });
        }
        return true;
      }
      case 'x': {
        // A higher term elsewhere (this leader is stale), or the committee changed without this one.
        const list = this.listOf(raw.m);
        if (t === null || t < this.term || (t === this.term && !list)) return true;
        const l = idOf(raw.l);
        // Each gave way to the other at the same moment: the one with the lower id goes on, a term above.
        if (t === this.term && l === this.o.me && from === this.leaderId && this.gaveTo === from) {
          if (this.o.me > from) return true;
          this.handover = this.gaveTo = undefined;
          if (this.gaveWayTo(raw.g, from, t, l)) this.word(raw.g as Handover);
          // (The other is there: it is no leader that went, to be left out a while.)
          this.leaderId = null;
          this.listIs([this.o.me]);
          this.standTerm = Math.max(this.standTerm, this.term) + 1;
          this.election = { term: this.standTerm, votes: new Map([[this.o.me, this.o.sign ? this.o.sign(voteOf(this.o.id, this.standTerm, this.o.me)) : '']]), at: now };
          this.voted.set(this.standTerm, this.o.me);
          this.lead(this.standTerm, now);
          return true;
        }
        // The leader found lying, of that term: not followed.
        if (this.deposed && (l === this.deposed.leader || from === this.deposed.leader) && t <= this.deposed.term) return true;
        // A higher term with a mandate this member can check (or its own leader's signed word that it
        // gave way to that one); without, the one named as leader is asked for its mandate.
        const led = this.leaderId;
        const gave = this.gaveWayTo(raw.g, from, t, l);
        if (t > this.term && !gave && this.proven(raw.md, t, l) && this.keeps(raw.md, now)) return true;
        if (t > this.term && !gave && !this.proven(raw.md, t, l)) {
          if (l && l !== this.o.me && now - this.mAskAt >= 1000) {
            this.mAskAt = now;
            this.send(l, { k: 'm' });
          }
          return true;
        }
        // Of the same term: its own leader's word that it gave way to that one; or another committee's, which its leader settles.
        const same = t === this.term && l !== null && l !== this.leaderId && l !== this.o.me;
        if (t > this.term || (same && (gave || this.meets(l, t, raw.md, now)))) this.yieldTo(t, l, list, now, t === this.term && this.isLeader, raw.md);
        // (Outside the committee, this is how it hears that its leader is there.)
        else if (l !== null && l === from && l === this.leaderId && !this.keeping) this.heardAt = now;
        // (Of the leader it follows: another's committee, of the same term, is not this one's, and a leader that goes on keeps its own.)
        // (Told by another, it may be a moment old: only when it goes to that leader now, and never that this one is a member, which its leader's state will say.)
        if (list && l === this.leaderId && !this.isLeader) {
          if (l === from) this.listIs(list);
          else if (l !== led) this.listIs(list.filter((m) => m !== this.o.me));
        }
        // From the leader itself: its mandate (a leader that was deposed, a candidate, learn who leads now).
        // (Or, to a leader that just gave way to that one, from a member of both that knows it.)
        // (Of the leader it follows only: another committee's mandate is not this one's.)
        if (gave) this.word(raw.g as Handover);
        // Another leader's word that it gave way: this one may be about to go to it, and goes on from there.
        else if (isObj(raw.g) && this.heardWord(raw.g, from, now)) this.word(raw.g as unknown as Handover);
        if (l !== null && l === this.leaderId && t === this.term) {
          const md = Array.isArray(raw.md) ? (raw.md[raw.md.length - 1] as Mandate) : undefined;
          if (l === from || this.handover?.l === l || (gave && md && checkMandate(undefined, md, this.o.verify))) this.chainIn(raw.md, l);
          // Told by the one that gave way, without that one's mandate: asked for, for those that follow this player.
          else if (gave && l !== this.o.me) this.send(l, { k: 'm' });
          // The one it went to had given way to another by then (three committees that met at once).
          const on = gave ? this.words.find((x) => x.h.from === l && x.h.term >= t && x.h.l !== this.o.me)?.h : undefined;
          if (on) {
            this.yieldTo(on.to, on.l, null, now);
            this.listIs([on.l]);
            this.send(on.l, { k: 'm' });
          }
        }
        return true;
      }
    }
    return true;
  }

  /**
   * What a player outside the committee heard of it (with the thing's state, from its leader): where
   * its actions go. A higher term, or the committee of the same term as it is now.
   */
  observe(term: number, members: readonly string[]): void {
    if (term < this.term || !members.length) return;
    if (this.term > 0 && this.list.includes(this.o.me)) {
      const now = this.now(), same = term === this.term && (members[0] === this.leaderId || this.leaderId === null);
      // Just chosen, its leader's state not here yet (their link opens): it hears that its leader goes on
      // (or that it gave way to another meanwhile: that one).
      if (!this.holds) {
        if (same) return void (this.heardAt = now);
      } else if (this.isLeader || now - this.heardAt <= this.lease() || (same ? members.includes(this.o.me) : term === this.term)) return;
      // Nothing came to it straight for a while, and the committee goes on, without it or under
      // another leader: it missed being told. Were it to take itself for a member still, it would
      // show what it predicts until it can predict no more, and stop.
      this.holds = false;
      this.election = null;
      this.pv = undefined;
      this.term = term;
      this.leaderId = members[0]!;
      this.list = [...members].slice(0, 16);
      this.heardAt = now;
      return;
    }
    // The same term: the committee as it is now (one went, another came), seen from outside it.
    if (term === this.term) {
      this.heardAt = this.now();
      this.leaderId = members[0] ?? null;
      this.listIs([...members].slice(0, 16));
      return;
    }
    // (Standing for a term meanwhile, before it saw anybody lead: no more.)
    this.election = null;
    this.term = term;
    this.leaderId = members[0] ?? null;
    this.listIs([...members].slice(0, 16));
    // A newcomer shown as a member: it waits a lease for the leader's state before it may stand.
    this.heardAt = this.now();
  }

  /** Leads (ticks), confirms, or takes over a silent leader. A few times a second. */
  tick(): void {
    if (this.left) return;
    const now = this.now();
    // This member's attempts: how they went, from the ticks it ran.
    if (this.trying.size && this.list.includes(this.o.me)) this.settle((id) => this.tried.get(`${this.o.me}|${id}`), this.triedFrom, this.confirmedN, this.t0);
    // A tick of the leader that came out otherwise here, and most of the others did not say the same:
    // this one is the odd one (it missed something), and asks for the whole state.
    if (this.doubt && now - this.doubt.at > Math.max(3 * this.tickMs(), 300)) {
      this.doubt = undefined;
      if (this.leaderId && this.leaderId !== this.o.me) this.ask(this.leaderId, now, true);
    }
    if (this.o.verify && this.leaderId && this.leaderId !== this.o.me && (this.o.audit || this.list.includes(this.o.me))) this.checkLeader(now);
    if (this.dueGifts.length) this.giveOut(now);
    if (this.list.length >= this.k()) this.wholeAt = now;
    if (this.term !== this.termSeen) {
      this.termSeen = this.term;
      this.termAt = now;
    }
    // The leader's ticks held until this member read what the thing slept with, and it could not in time: its state is taken from the leader.
    if (this.held && now > this.held.until) {
      this.held = undefined;
      this.decided = true;
      if (this.leaderId && this.leaderId !== this.o.me) this.ask(this.leaderId, now, true);
    }
    // What it slept with, asked for and not read: asked again.
    if (this.reads && !this.awake) this.readSlept();
    if (this.mine > this.mineSent || (this.mine > 0 && now - this.mineSentAt >= TOTAL_AGAIN_MS && now - this.mineAt <= TOTAL_ACTIVE_MS)) this.sendTotal(now);
    // An auditor only follows.
    if (this.o.audit) return;
    if (this.askers.size && this.leaderId) this.tellAskers(now);
    if (this.o.near && this.leaderId && this.leaderId !== this.o.me && now - this.nearAt >= NEAR_EVERY_MS) this.nearCheck(now);
    // No leader yet: the committee as this screen works it out (each one comes to the same list).
    if (!this.term && !this.leaderId) {
      this.whoRunsIt(now);
      // (Those it asked to be chosen by, it waits for.)
      if (!this.election || now - this.election.at > this.lease()) this.listIs(this.choose());
    }
    if (this.early.length && this.leaderId) for (const x of this.early.splice(0)) for (const m of this.targets()) if (m !== this.o.me) this.send(m, { k: 'a', a: x.a, ...(x.s !== undefined ? { s: x.s } : {}) });
    if (this.isLeader) {
      // None of its members has answered anything since it leads (they went as it took them in, or
      // are still told by others that the last one leads): none ever had what it has. It goes on alone meanwhile.
      if (this.list.length > 1 && !this.list.some((m) => m !== this.o.me && (this.ackedN.has(m) || this.mandate?.v.some(([id]) => id === m)))) {
        this.ackedAt = now;
        this.confirm(this.n);
      }
      // Heard from no member for a lease: maybe cut off from them all. It stops (another may lead).
      if (this.list.length > 1 && this.needed() > 1 && now - this.ackedAt > this.lease()) {
        this.leaderId = null;
        this.heardAt = -Infinity;
        this.goneAt = now;
        return;
      }
      // Handing the lead over: once the player has the latest tick, every member is told, and this one
      // pauses; if it has not taken over within a lease, this one goes on.
      const h = this.handing;
      if (h) {
        if (now - h.at > this.lease()) this.handing = undefined;
        else if (h.told || (this.ackedN.get(h.to) ?? -1) >= h.n) {
          if (!h.told) {
            h.told = true;
            for (const m of this.list) if (m !== this.o.me) this.send(m, { k: 'h', term: h.term, to: h.to });
          }
          // Paused: what it shows runs on meanwhile, as on the members' screens.
          this.predict(now, true);
          return;
        } else h.n = Math.max(h.n, this.n - 1);
      }
      // Leading again (the other did not take over): its own ticks from here, not what it predicted.
      if (this.pv) this.pv = undefined;
      // Nobody ran it for long: on from now, its members told.
      if (this.list.length > 1 && this.stopped(now)) {
        this.t0 = now - this.n * this.tickMs();
        for (const m of [...this.list, ...this.auditing()]) if (m !== this.o.me) this.send(m, this.snapshot(this.term));
      }
      const target = Math.floor((now - this.t0) / this.tickMs());
      for (let i = 0; i < CATCH_UP && this.n < target; i++) this.lead1();
      return;
    }
    // The leader's ticks late: predicted here meanwhile (what to show; the leader's replace them).
    // A hand-over heard of and not taken within a lease is over (as at its leader).
    if (this.handing && now - this.handing.at > this.lease()) this.handing = undefined;
    // (A leader cut off from its members, which leads no more, too: it knows none meanwhile.)
    if ((this.leaderId || (this.term && this.holds)) && this.list.includes(this.o.me)) this.predict(now);
    const silent = this.leaderId === null || this.leaderGone(now);
    if (!silent) return void (this.goneAt = -Infinity);
    if (!Number.isFinite(this.goneAt)) this.goneAt = now;
    // A vote it held back while it still heard the leader: given now (if no other was given in that term).
    const late = this.lateVote;
    if (late) {
      this.lateVote = undefined;
      if (now - late.at < this.lease() && late.term > this.term && !this.voted.has(late.term) && this.list.includes(late.from)) {
        this.voted.set(late.term, late.from);
        this.standTerm = Math.max(this.standTerm, late.term);
        this.send(late.from, { k: 'y', term: late.term, ...(this.o.sign ? { s: this.o.sign(voteOf(this.o.id, late.term, late.from)) } : {}) });
        return;
      }
    }
    // No leader, or a silent one: the members in order try in turn (the substitute first, the next
    // member half a lease after it: a second substitute), each a lease after the one before when
    // there never was a leader.
    if (!this.list.includes(this.o.me)) return this.takeOver(now);
    // Most of it gone without a word, for long: those left go on without it.
    if (this.term && this.list.length > 1 && now - this.goneAt >= LOST_MS) {
      const here = this.list.filter((m) => m === this.o.me || (this.saidAt.get(m) ?? -Infinity) >= this.goneAt);
      if (here.length < this.votesNeeded()) this.list = here;
    }
    const order = this.list.filter((m) => m !== this.leaderId);
    const place = order.indexOf(this.o.me);
    // The first try goes at once when there never was a leader; after one, a lease after it went quiet.
    const first = !this.term && !this.leaderId;
    // The first committee waits for one that exists to be shown (`settleMs`), and for its members to be linked (two leases at most, then with those there are).
    if (first && now - this.born < (this.o.settleMs ?? 0)) return;
    if (first && this.list.length < this.k() && now - this.born < (this.o.waitMs ?? 2 * this.lease())) return;
    // Since the wait was over (each member a lease after the one before it from then, not from when
    // it came: after a long wait they would all stand at once), or since it went quiet or slow (a
    // talking slow leader is heard all the time).
    if (first) this.waited ??= now;
    else this.waited = undefined;
    const since = first ? now - this.waited! : now - this.goneAt;
    if (since < (first ? this.lease() : Math.max(this.standAfter(), this.lease() / 2)) * place) return;
    // Where who is here is not all known (`waitMs`), those it would start it with say first whom they know: a better one stands instead.
    if (first && this.o.waitMs !== undefined && since < this.lease() / 4 && this.wouldKeep(true).some((m) => this.askedIf.has(m) && !this.answered.has(m))) return;
    // One that stood and was not chosen (the votes split, or a member still heard the old leader)
    // tries again only after every other had its turn, and a little later still (its own share of a
    // quarter lease): two never keep standing at the same moments. One told another stood in the
    // same term (`no`) stands above it after its own share of half a lease: two that stood at once
    // would otherwise tell each other so for ever.
    if (this.election && now - this.election.at < this.lease() * Math.max(1, order.length) + (fnv1a(`${this.o.me}|${this.election.term}`) % 1000) / 4000 * this.lease()) return;
    // (The one the lead is handed to stands again at once: the others vote for it.)
    if (first && now - this.unstoodAt < this.lease() / 4) return;
    if (this.toldNo && this.handing?.to !== this.o.me && now - this.toldNo.at < (fnv1a(`${this.o.me}|${this.toldNo.term}`) % 1000) / 2000 * this.lease()) return;
    // A committee of two: the one left carries on by itself (a drop pauses nothing). Of three or more,
    // most must agree, so two sides of a split never both lead.
    // A term above any it stood or voted in: an election that failed (votes split) is not tried again in the same term.
    const term = Math.max(this.term, this.standTerm) + 1;
    this.standTerm = term;
    this.refused.clear();
    this.election = { term, votes: new Map([[this.o.me, this.o.sign ? this.o.sign(voteOf(this.o.id, term, this.o.me)) : '']]), at: now };
    this.voted.set(term, this.o.me);
    if (this.election.votes.size >= this.votesNeeded()) return this.lead(term, now);
    let reached = 1;
    for (const m of this.list) if (m !== this.o.me && this.send(m, { k: 'v', term, n: this.n })) reached++;
    // Not linked yet with enough of them to be chosen (they came at the same moment): again at the next turn, not after a whole wait.
    if (first && reached < this.votesNeeded()) this.unstand();
  }

  /** Before its first leader: stands no more in the term it stood for, which nobody can give it now (its own vote is free again). */
  private unstand(): void {
    if (!this.election) return;
    const { term } = this.election;
    this.election = null;
    this.standTerm = term - 1;
    this.voted.delete(term);
    this.refused.clear();
  }

  /** Before its first leader: those it would start it with, but itself (`more`: and the next best). */
  private wouldKeep(more: boolean): string[] {
    return this.choose(true).slice(0, this.k() + (more ? 4 : 0)).filter((m) => m !== this.o.me);
  }

  /**
   * Before its first leader: said to one that asks (who runs it, or for a vote this one does not
   * give it), with the best of those that run it; and told who leads as soon as this one knows
   * (`tellAskers`): in a crowd nobody else may tell it for seconds.
   */
  private notYet(to: string, now: number, term?: number): void {
    this.send(to, { k: 'i', ...(term === undefined ? {} : { term }), m: this.runners() });
    if (this.askers.size < MAX_NAMED) this.askers.set(to, now);
  }

  /** Those that asked before this one knew any leader: told now, with its mandate. */
  private tellAskers(now: number): void {
    const who = this.whoLeads(true);
    if (this.o.verify && !who.md) return;
    for (const [p, at] of this.askers) if (p !== this.leaderId && !this.list.includes(p) && now - at < NAMED_MS) this.send(p, who);
    this.askers.clear();
  }

  /** Before its first leader: the best of those this player knows that run it (they said something of it), itself among them. */
  private runners(): string[] {
    return this.choose(true).filter((m) => m === this.o.me || this.runsIt.has(m)).slice(0, this.k());
  }

  /** Before its first leader: those another player says run it, candidates here too for a while (as those its neighbours see are). */
  private namesIn(names: unknown, now: number): void {
    if (this.term || this.leaderId || !Array.isArray(names)) return;
    for (const x of names.slice(0, 16)) {
      const id = idOf(x);
      if (!id || id === this.o.me || this.o.may?.(id) === false || (this.named.size >= MAX_NAMED && !this.named.has(id))) continue;
      this.named.set(id, now + NAMED_MS);
    }
  }

  /**
   * Before its first leader: whether it is the turn of `player` to stand, as this one knows them: no
   * better one runs it, or those had theirs (a lease each) and nobody led.
   */
  private itsTurn(player: string, now: number): boolean {
    const all = this.choose(true), at = all.indexOf(player);
    if (at <= 0) return true;
    const place = all.slice(0, at).filter((m) => m === this.o.me || this.runsIt.has(m)).length;
    return !place || (this.waited !== undefined && now - this.waited >= (place - 0.5) * this.lease());
  }

  /**
   * Before its first leader: those that would start it (and the next in line) are asked whether they
   * run it. One that says nothing within a lease, or two if it is not linked yet, is left out for a
   * while: a page that has not opened the thing, one that hangs, a player that says nothing on
   * purpose. Without this it would never start for anybody. Nobody is asked where all goes well (a
   * leader is there before).
   */
  private whoRunsIt(now: number): void {
    // Where who is here is not all known, those it would start it with are asked at once whom they
    // know; and once one says that nobody leads it, the next best too.
    if (this.o.waitMs !== undefined) for (const m of this.wouldKeep(this.answered.size > 0)) if (!this.answered.has(m) && !this.askedIf.has(m) && this.send(m, { k: 'w' })) this.askedIf.set(m, now);
    if (now - this.born < this.lease() / 3 || now - this.askedIfAt < this.lease() / 3) return;
    this.askedIfAt = now;
    if (this.list.length >= this.k() || now - this.born >= (this.o.waitMs ?? 2 * this.lease())) this.waited ??= now;
    const out = (id: string) => {
      this.askedIf.delete(id);
      this.benched.set(id, now + MUTE_MS);
      this.waited = undefined;
    };
    let more = this.k() + 4;
    for (const id of this.choose(true)) {
      if (id === this.o.me) continue;
      if (more-- <= 0) break;
      const at = this.askedIf.get(id), says = this.runsIt.has(id);
      if (at === undefined) this.askedIf.set(id, now);
      // It says it runs it, and yet nobody leads long after its turn (each has a lease): it does not mean to.
      if (says && this.list.includes(id) && now - Math.max(at ?? now, this.waited ?? now) > (this.k() + 2) * this.lease()) out(id);
      if (says) continue;
      const sent = this.send(id, { k: 'w' });
      if (now - (at ?? now) > (sent ? 1 : 2) * this.lease()) out(id);
    }
  }

  /**
   * Outside a committee whose keepers all went (nothing heard of it since): those that may keep it
   * now take it over, from what they were last shown. If a keeper is still here, it is given the time
   * its own have to go on (`LOST_MS`) first.
   */
  private takeOver(now: number): void {
    const x = this.o.shown?.();
    if (!x) return;
    const quiet = now - Math.max(x.at, this.heardAt);
    if (quiet < 3 * this.lease()) return;
    const here = new Set([...this.o.candidates()].map((c) => c.id));
    if (quiet < LOST_MS + 4 * this.lease() && this.list.some((m) => here.has(m))) return;
    const list = this.choose().filter((m) => !this.list.includes(m));
    if (!list.includes(this.o.me)) return;
    // (One that kept it until a moment ago may have it newer, and what was counted in it.)
    if (x.z !== this.t0 || x.n > this.n) this.orphan = { s: x.s as S, n: x.n, z: x.z, awake: x.awake };
    this.listIs(list);
    this.leaderId = null;
    this.goneAt = now;
  }

  /** This player goes (another place, the game closed): its committee is told, and goes on at once without it. */
  leave(): void {
    if (this.left) return;
    this.giveOut(this.now(), true);
    if (this.list.includes(this.o.me)) for (const m of this.list) if (m !== this.o.me) this.send(m, { k: 'l' });
    this.left = true;
  }

  // ---- inside

  /**
   * Whether its leader has lost the lease: silent for longer than its usual gaps allow (`standAfter`),
   * or so slow that its ticks have been more than half a lease behind the clock for a whole lease (a
   * slow leader would slow everyone).
   */
  private leaderGone(now: number): boolean {
    if (this.deposed && this.deposed.term === this.term && this.deposed.leader === this.leaderId) return true;
    if (now - Math.max(this.heardAt, this.stirredAt) >= this.standAfter()) return true;
    // Just chosen, its state not here yet: how far the leader's ticks are is not known.
    if (!this.holds) return false;
    // It goes on as spawned long after this member read what the thing slept with: cut off from where
    // it is kept (or it says so): one that read it leads instead.
    if (!this.awake && this.sleptIs !== undefined && now - Math.max(this.sleptAt, this.termAt) > WAKE_WAIT_MS + 2 * this.lease()) return true;
    // How far behind the clock its last tick came (a quiet leader sends one only now and then; one that sends none is gone above).
    const at = Number.isFinite(this.tickAt) && this.gapOf === this.leaderId ? this.tickAt : now;
    const behind = (Math.floor((at - this.t0) / this.tickMs()) - this.n) * this.tickMs();
    if (behind <= this.lease() / 2) {
      this.behindSince = -Infinity;
      return false;
    }
    if (!Number.isFinite(this.behindSince)) this.behindSince = now;
    return now - this.behindSince >= this.lease();
  }

  /**
   * Whether nobody ran it for long (all its keepers' screens were off): its ticks go on from now. A
   * leader that ran all of those missing would be far behind the clock, and replaced for it, again
   * and again.
   */
  private stopped(now: number): boolean {
    return now - this.t0 - this.n * this.tickMs() > 2 * CATCH_UP * this.tickMs();
  }

  /** How late the leader's last tick came, by the clock it goes by: about the time a message from it takes. */
  private leaderLag(): number {
    return Number.isFinite(this.tickAt) && this.gapOf === this.leaderId ? Math.min(this.lease(), Math.max(0, this.tickAt - (this.t0 + this.n * this.tickMs()))) : 0;
  }

  /**
   * The leader's tick this late (since the last came here): predicted meanwhile. Two ticks at least,
   * past its usual gaps; and however slow it usually is, before those outside the committee, who run
   * the thing on by themselves for a second, have to stop.
   */
  private fillAfter(): number {
    return Math.min(this.fillMost(), Math.max(2 * this.tickMs(), this.gapMean + 3 * this.gapDev));
  }
  private fillMost(): number {
    return Math.max(this.lease() / 3, 3 * this.tickMs());
  }

  /** The leader silent this long: gone. Six ticks at least, a lease at most (and a lease until its ticks have been seen). */
  private standAfter(): number {
    if (this.gapOf !== this.leaderId || !Number.isFinite(this.tickAt) || this.quietHere()) return this.lease();
    const t = this.tickMs();
    return Math.min(this.lease(), Math.max(6 * t, this.fillAfter() + 2 * t, this.gapMean + 8 * this.gapDev));
  }

  /** A quiet leader sends a tick at least this often (half a lease: its members still renew its lease). */
  private quietMs(): number {
    return this.lease() / 2;
  }

  /** The leader is quiet and nothing waits here for it to run (no action, no total): its ticks come only now and then. */
  private quietHere(): boolean {
    if (!this.leaderQuiet || this.pool.size) return false;
    for (const [id, v] of this.offered) if (v > this.countedOf(id)) return false;
    return true;
  }

  /** Something comes for a quiet leader to run: from now on it owes a tick. */
  private stir(): void {
    if (this.quietHere()) this.stirredAt = this.now();
  }

  /** At the leader: a substitute that has not answered for this long is the substitute no more. */
  private demoteAfter(): number {
    return Math.max(5 * this.tickMs(), this.lease() / 3);
  }

  /**
   * A tick from the leader: the gaps between its ticks, smoothed (mean and deviation, as TCP's
   * retransmission timer). Not those around a quiet run (`quiet`: it said its ticks change nothing,
   * and sends one only now and then).
   */
  private gap(from: string, now: number, quiet = false): void {
    if (from !== this.leaderId) return;
    const wasQuiet = this.leaderQuiet;
    this.leaderQuiet = quiet;
    if (this.gapOf !== from) {
      this.gapOf = from;
      this.gapMean = this.tickMs();
      this.gapDev = this.tickMs() / 2;
      this.tickAt = now;
      return;
    }
    const g = Math.min(now - this.tickAt, 4 * this.lease());
    this.tickAt = now;
    if (quiet || wasQuiet) return;
    const err = g - this.gapMean;
    this.gapMean += err / 8;
    this.gapDev += (Math.abs(err) - this.gapDev) / 4;
  }

  /** The ticks due by the clock past the leader's last one here (`'late'`: only while its ticks are late; `paused`: a leader handing the lead over), predicted from what this member has. */
  private predict(now: number, paused = false): void {
    if (this.o.audit) return;
    const due = Math.floor((now - this.t0) / this.tickMs());
    const always = (this.o.predict !== 'late' || paused) && Number.isFinite(due);
    // (Always: also while a new leader's first tick is on its way.)
    if (!always && (this.gapOf !== this.leaderId || !Number.isFinite(this.tickAt) || !this.late)) return;
    // Never past the ticks due by the clock: a new leader that carries on from them is never ahead of it.
    const late = this.n + Math.floor((now - this.tickAt) / this.tickMs());
    const head = Math.min(this.n + this.ahead, always ? due : late, Number.isFinite(due) ? due : Infinity);
    if (head <= this.viewAt) return;
    this.pv ??= { base: this.n, ticks: [], tot: new Map(), runs: new Map(), used: new Set() };
    this.extend(head);
    this.showView();
  }

  /**
   * A tick of the leader came: what was predicted past it is predicted again from it, or dropped
   * once it caught up. Nothing goes back: if a prediction showed an action or a total that came here
   * before it reached the leader (the tick did not take it yet), the next tick is predicted with it.
   */
  private repredict(): void {
    const old = this.pv;
    let head = this.viewAt;
    this.pv = undefined;
    if (old && head <= this.n && this.waiting(old)) head = this.n + 1;
    if (head > this.n) {
      this.pv = { base: this.n, ticks: [], tot: new Map(), runs: new Map(), used: new Set() };
      this.extend(head);
    }
    this.showView();
  }

  /** Whether a prediction took an action or a total that no tick of the leader has taken yet. */
  private waiting(pv: { used: ReadonlySet<string>; tot: ReadonlyMap<string, number> }): boolean {
    for (const k of pv.used) if (this.pool.has(k)) return true;
    for (const [id, v] of pv.tot) if (v > this.countedOf(id)) return true;
    return false;
  }

  /** Predicted ticks up to `head`, each with the actions and totals waiting here that the ones before it did not take. */
  private extend(head: number): void {
    const pv = this.pv!;
    while (pv.base + pv.ticks.length < head) {
      const n = pv.base + pv.ticks.length + 1;
      const prev = pv.ticks[pv.ticks.length - 1]?.ran;
      const partial = this.nextTick(n, pv);
      const ran = this.run(prev?.s ?? this.st, partial, { tot: pv.tot, runs: pv.runs, th: prev?.th ?? this.totalsHash, rh: prev?.rh ?? this.runsHash });
      for (const a of partial.acts) pv.used.add(`${a.by}|${a.id}`);
      for (const [id, v] of ran.tot) pv.tot.set(id, v);
      for (const [id, r] of ran.runs) pv.runs.set(id, r);
      pv.ticks.push({ tick: { ...partial, h: this.hashOf(ran) }, ran });
    }
  }

  private showView(): void {
    for (const fn of [...this.viewFns]) fn(this.view, this.viewAt, this.predicted);
  }

  /**
   * At the leader: the members (itself too) that may keep it no more (the game's `may`, its
   * `keep`), seen so two ticks in a row: a player at the edge going in and out for a moment moves nobody.
   */
  private gone(): Set<string> {
    const out = new Set<string>();
    const may = this.o.may;
    if (!may) return out;
    for (const m of this.list) {
      if (may(m)) {
        this.away.delete(m);
        continue;
      }
      const c = (this.away.get(m) ?? 0) + 1;
      this.away.set(m, c);
      if (c >= 2) out.add(m);
    }
    for (const m of this.away.keys()) if (!this.list.includes(m)) this.away.delete(m);
    return out;
  }

  /** How many members it has. */
  private k(): number {
    const s = this.o.size;
    return Math.max(1, Math.min(16, Math.floor(typeof s === 'function' ? s() : (s ?? 3))));
  }

  private tickMs(): number {
    return this.o.tickMs ?? 100;
  }
  private lease(): number {
    return this.o.leaseMs ?? 1500;
  }
  /** Votes a term needs: most of the committee (a committee of two: the one left). */
  private needed(): number {
    return neededOf(this.list.length);
  }

  /**
   * Votes a leader needs: most of the committee as its leader last signed it, while enough of it is
   * there (so whoever follows it from outside can check it was chosen); else most of those left.
   */
  private votesNeeded(): number {
    const all = this.roster && this.roster.term === this.term ? neededOf(this.roster.m.length) : this.needed();
    return this.list.length >= all ? Math.max(all, this.needed()) : this.needed();
  }

  /** This player's total, signed, to the committee (to itself too: it may lead). */
  private sendTotal(now: number): void {
    if (this.mine <= 0) return;
    this.mineSent = this.mine;
    this.mineSentAt = now;
    const s = this.o.sign?.(this.totalSigned(this.mine));
    if (s !== undefined) this.keepProof(this.o.me, this.mine, s);
    this.offer(this.o.me, this.mine);
    for (const m of this.targets()) if (m !== this.o.me) this.send(m, { k: 't', v: this.mine, ...(s !== undefined ? { s } : {}) });
  }

  private totalSigned(v: number): unknown {
    return { t: 'm2p.cm.t', i: this.o.id, a: v };
  }

  /**
   * Another committee's mandate for this thing, met through others (players that follow the other
   * one: two committees that started apart, each seeing only some of those that may keep it). At
   * this leader, if it is the better one (a higher term, or the same with a lower id) and holds
   * (most of its committee signed it): this one gives way to it, as to a leader met directly, and
   * its followers follow that one (with what it signs). True when it did.
   */
  met(mandates: readonly unknown[]): boolean {
    if (!Array.isArray(mandates) || !mandates.length || mandates.length > CHAIN) return false;
    // A member (the substitute, root of the other tree) passes it to its leader, which judges it.
    if (!this.isLeader) {
      const now = this.now();
      if (this.leaderId && this.leaderId !== this.o.me && this.list.includes(this.o.me) && now - this.rivalAt >= RIVAL_MS) {
        this.rivalAt = now;
        this.send(this.leaderId, { k: 'r', md: mandates.slice(-1) });
      }
      return false;
    }
    const head = mandates[mandates.length - 1];
    if (!shapeOf(head) || head.i !== this.o.id || head.l === this.o.me) return false;
    if (this.o.may && !this.o.may(head.l)) return false;
    if (!checkMandate(undefined, head, this.o.verify)) return false;
    // The better of the two goes on: this one, above the other's term, so that everybody follows it.
    if (!this.better(head)) {
      if (head.term >= this.term) this.climb(head.term);
      return false;
    }
    if (head.term < this.term) return false;
    const members = [head.l, ...(head.r?.m ?? head.m).filter((m) => m !== head.l)].slice(0, 16);
    this.yieldTo(head.term, head.l, members, this.now(), true, [head]);
    this.list = members;
    this.chainIn(mandates, head.l);
    return true;
  }

  /** Follows a better leader (a higher term, or the same with a lower id); a leader gives way to it. */
  private yieldTo(t: number, l: string | null, list: string[] | null, now: number, apart = false, md?: unknown): void {
    const was = this.isLeader || this.agreedN < this.n;
    // A leader that meets a better one gives way: it signs that it follows it, and tells its own
    // members, so none of them stands again.
    if (this.isLeader && l && l !== this.o.me) this.giveWay(l, t, list, md);
    this.term = t;
    this.leaderId = l;
    this.heardAt = now;
    this.election = null;
    this.handing = undefined;
    // A leader that gave way asks that one for its mandate (those following this one follow it with what this one signed).
    if (this.handover?.l === l && l) this.send(l, { k: 'm' });
    if (!was || !l || l === this.o.me) return;
    this.payBack(l);
    // It ran ticks no other member agreed on (a leader cut off, or one alone): their actions to the
    // new leader (its own state says they ran; the new leader's may not: it drops those it ran).
    // Another committee's leader saw none of them: every tick it still keeps.
    for (const [tn, tk] of this.ran) if (apart || tn > this.agreedN) for (const a of tk.acts) this.send(l, this.passOn(a));
    for (const a of this.pool.values()) this.send(l, this.passOn(a));
  }

  /** Cut from the rest of its committee for long, and following it again: all that was done here meanwhile, in order. */
  private payBack(l: string): void {
    const all = this.apart ?? [];
    this.apart = undefined;
    for (let i = 0; i < all.length; i += MAX_TICK_ACTS) this.send(l, { k: 'a', as: all.slice(i, i + MAX_TICK_ACTS).map((a) => [a, this.evidence.signatureOf(a)]) });
  }

  private giveWay(l: string, t: number, list: string[] | null, md?: unknown): void {
    this.gaveTo = l;
    const h = { from: this.o.me, term: this.term, to: t, l };
    const handover = (this.handover = { ...h, s: this.o.sign ? this.o.sign(handoverOf(this.o.id, h)) : '' });
    this.word(handover);
    const head = Array.isArray(md) ? (md[md.length - 1] as unknown) : undefined;
    // (Its members, whoever watches it, and the players here that follow it: a member until a moment ago is one of them.)
    const told = new Set([...this.list, ...this.auditing()]);
    for (const c of this.o.candidates()) if (!c.far) told.add(c.id);
    for (const m of told) if (m !== this.o.me && m !== l) this.send(m, { k: 'x', term: t, l, ...(list ? { m: list } : {}), g: handover, ...(shapeOf(head) && head.l === l && head.term === t ? { md: [head] } : {}) });
    for (const fn of [...this.wayFns]) fn(handover);
  }

  /** A leader's word that it gave way, kept a while: shown with the mandate of whom it gave way to. */
  private word(h: Handover): void {
    const now = this.now();
    this.words = [...this.words.filter((x) => now - x.at < WORDS_MS && !(x.h.from === h.from && x.h.term === h.term && x.h.l === h.l && x.h.to === h.to)), { h, at: now }].slice(-MAX_HANDOVERS);
  }

  /** Each time this leader gives way to another committee's (they met): what it signed, for those following it to follow that one. */
  onGiveWay(fn: (h: Handover) => void): () => void {
    this.wayFns.add(fn);
    return () => this.wayFns.delete(fn);
  }

  /** As leader: its newest mandate and its tick, to show with what it tells others ('x'). */
  private shown(): Record<string, unknown> {
    return this.isLeader ? { n: this.n, ...(this.mandate ? { md: [this.mandate] } : {}) } : {};
  }

  /**
   * Whether another committee's leader, as its mandate shows, goes on rather than this one's (two
   * started apart, or cut from each other): the one that read what the thing slept with, if the
   * other did not yet; else the one of the older thing; else the one most of the committee stayed
   * in; else the larger, else the higher term, else the lower id. A higher term alone says only how
   * many elections it had.
   */
  private better(h: Mandate): boolean {
    if ((h.r?.w !== 0) !== this.awake) return h.r?.w !== 0;
    const o = h.r?.o;
    if (o !== undefined && Math.abs(o - this.t0) > 1000) return o < this.t0;
    if ((h.r?.f === undefined) !== (this.leftAt === undefined)) return h.r?.f === undefined;
    const size = (h.r?.m ?? h.m).length;
    if (size !== this.list.length) return size > this.list.length;
    return h.term > this.term || (h.term === this.term && h.l < (this.leaderId ?? this.o.me));
  }

  /**
   * Another committee's mandate, of a higher term: this one keeps to its own while its leader is
   * there and is the better one (`better`). Its leader is told, and stands above that term.
   */
  private keeps(md: unknown, now: number): boolean {
    const head = Array.isArray(md) ? (md[md.length - 1] as Mandate) : undefined;
    let prev = this.mandate;
    if (!head || !shapeOf(head) || !prev || !this.leaderId || head.l === this.leaderId || (!this.isLeader && this.leaderGone(now))) return false;
    // One that follows from its own (the next leader of this committee) is no other committee's.
    let follows = true;
    for (const m of md as Mandate[]) {
      if (!shapeOf(m) || m.term <= prev.term) continue;
      if (!(follows = checkMandate(prev, m, this.o.verify))) break;
      prev = m;
    }
    if (follows || this.better(head)) return false;
    this.met([head]);
    return true;
  }

  /** At the leader: stands again, above another committee's term, its members voting for it at once. */
  private climb(above: number): void {
    const now = this.now();
    if (!this.isLeader || this.handing || (this.election && now - this.election.at < this.lease())) return;
    const term = Math.max(above, this.term, this.standTerm) + 1;
    this.standTerm = term;
    this.election = { term, votes: new Map([[this.o.me, this.o.sign ? this.o.sign(voteOf(this.o.id, term, this.o.me)) : '']]), at: now };
    this.voted.set(term, this.o.me);
    if (this.election.votes.size >= this.votesNeeded()) return this.lead(term, now);
    for (const m of this.list) if (m !== this.o.me) this.send(m, { k: 'v', term, n: this.n });
  }

  /** Whether the leader this player knows is there: itself, one its member still hears, or, from outside, one heard of lately. */
  private led(now: number): boolean {
    if (this.leaderId === null) return false;
    if (this.isLeader) return true;
    return this.keeping ? !this.leaderGone(now) : now - this.heardAt <= 2 * this.lease();
  }

  /**
   * Another committee of this same term, led by `l` (two that started apart, each before it saw the
   * other): whether this player follows it now. Only the two leaders settle it, by the same rule on
   * what each signed (`better`: were each to judge by what it sees of the other's ticks, both could
   * give way, or neither), so the one that goes on is told to the other, with its mandate. Whoever
   * follows one of them stays with it, tells both, and goes on to the other with its leader's word
   * (`giveWay`); with no leader, it follows the other once its mandate holds.
   */
  private meets(l: string, t: number, md: unknown, now: number): boolean {
    const led = this.led(now);
    const proven = (md !== undefined || !this.o.verify) && this.proven(md, t, l);
    if (proven && !led) return true;
    const head = Array.isArray(md) ? (md[md.length - 1] as Mandate) : undefined;
    if (proven && this.isLeader && head && shapeOf(head) && this.better(head)) return true;
    const key = `${l}|${proven}`;
    if (now - (this.metAt.get(key) ?? -Infinity) < MEET_EVERY_MS) return false;
    if (this.metAt.size > 64) this.metAt.clear();
    this.metAt.set(key, now);
    // Its mandate is not known, or not right as shown: asked for.
    if (!proven) this.send(l, { k: 'm' });
    if (!led) return false;
    const mine = this.mandate;
    this.send(l, { k: 'x', term: this.term, l: this.leaderId, m: this.list, ...(mine && mine.l === this.leaderId ? { md: [mine] } : {}) });
    if (!this.isLeader && proven && head) this.send(this.leaderId!, { k: 'x', term: t, l, m: head.r?.m ?? head.m, md: [head] });
    return false;
  }

  /** The hash of a state with the totals' hash. */
  private mix(h: number, th: number): number {
    return (h ^ Math.imul(th, 0x9e3779b1)) >>> 0;
  }
  private hashOf(r: Ran<S>): number {
    return this.mix(hashState(r.s), (r.th + r.rh) >>> 0);
  }

  /** Who leads, as this player knows it, with the mandates that show it (whoever asks may have no link with that leader; `last`: the last alone, all that a player that knows none needs). */
  private whoLeads(last = false): Record<string, unknown> {
    const all = this.mandate?.l === this.leaderId ? this.chain : this.o.proof?.(), md = last ? all?.slice(-1) : all;
    return { k: 'x', term: this.term, l: this.leaderId, m: this.list, ...(this.leaderId && md?.[md.length - 1]?.l === this.leaderId ? { md } : {}) };
  }

  /** The whole state, to a member that joins or fell behind: the game's, the counted totals, the mandates, and their hash. */
  private snapshot(term: number): Record<string, unknown> {
    return { k: 's', term, n: this.n, s: this.st, q: [...this.counted], w: [...this.runs].map(([id, r]) => [id, ...r]), ...(this.tried.size ? { tr: [...this.tried.values()].map((x) => [x.by, x.id, x.n, x.r]) } : {}), tf: this.triedFrom, h: this.mix(hashState(this.st), (this.totalsHash + this.runsHash) >>> 0), z: this.t0, m: this.list, c: this.confirmedN, md: this.chain, ...(this.roster ? { r: this.roster } : {}), ...(this.baseTill > this.n ? { bt: this.baseTill } : {}), ...(this.awake ? { wd: 1 } : this.since.length ? { sa: this.since } : {}) };
  }

  private runsIn(v: unknown): Map<string, Ran32> | null {
    if (v === undefined) return new Map();
    if (!Array.isArray(v) || v.length > MAX_ACTORS) return null;
    const out = new Map<string, Ran32>();
    for (const x of v) {
      if (!Array.isArray(x)) return null;
      const id = idOf(x[0]), a = intOf(x[1]), b = intOf(x[2]), c = intOf(x[3]);
      if (!id || a === null || b === null || c === null || c > 0xffffffff) return null;
      out.set(id, [a, b, c]);
    }
    return out;
  }

  /** Whether an action ran already (the state says so). */
  private ranAlready(a: Action<A>): boolean {
    const k = actionKey(a.id);
    return !k || hasRun(this.runs.get(a.by), k[0], k[1]);
  }

  private countedIn(v: unknown): Map<string, number> | null {
    if (v === undefined) return new Map();
    if (!Array.isArray(v) || v.length > MAX_COUNTED) return null;
    const out = new Map<string, number>();
    for (const x of v) {
      if (!Array.isArray(x)) return null;
      const id = idOf(x[0]), n = totalOf(x[1]);
      if (!id || n === null) return null;
      out.set(id, n);
    }
    return out;
  }

  /**
   * Whether a higher term `t`, led by `l`, comes with a mandate this member can check: a chain from
   * the mandate it knows, each voted by most of the committee before it; or, for one that knows
   * none or too old a one, one voted by most of its committee, most of which are players this one
   * knows (members or candidates: not names made up). Without `verify` (no keys), any.
   */
  private proven(md: unknown, t: number, l: string | null): boolean {
    if (!this.o.verify) return true;
    if (!l || !Array.isArray(md) || !md.length || md.length > CHAIN) return false;
    const head = md[md.length - 1];
    if (!shapeOf(head) || head.i !== this.o.id || head.term !== t || head.l !== l) return false;
    const followed = this.o.proof?.()?.at(-1);
    for (let prev of [this.mandate, followed]) {
      if (!prev) continue;
      let linked = true;
      for (const m of md) {
        if (!shapeOf(m) || m.term <= prev.term) continue;
        if (!checkMandate(prev, m, this.o.verify)) {
          linked = false;
          break;
        }
        prev = m;
      }
      if (linked && prev === head) return true;
    }
    if (!checkMandate(undefined, head, this.o.verify)) return false;
    // The committee it already follows from outside: in a crowd, a player may see few of its members and be taken into it.
    if (followed?.l === l && followed.term === t) return true;
    const known = new Set([this.o.me, ...this.list]);
    for (const c of this.o.candidates()) known.add(c.id);
    return head.m.filter((id) => known.has(id)).length >= neededOf(head.m.length);
  }

  /** Its own leader's signed word that it gave way to `l`'s committee, of term `t` (two that met). */
  private gaveWayTo(g: unknown, from: string, t: number, l: string | null): boolean {
    if (!isObj(g) || !l || from !== this.leaderId) return false;
    const h = g as unknown as Handover;
    if (h.from !== from || h.to !== t || h.l !== l || intOf(h.term) !== this.term || typeof h.s !== 'string') return false;
    return !this.o.verify || this.o.verify(from, handoverOf(this.o.id, h), h.s);
  }

  /** Whether `g` is what `from` signed when it gave way (a player here, not every time it says so: it is checked). */
  private heardWord(g: Record<string, unknown>, from: string, now: number): boolean {
    const h = g as unknown as Handover;
    if (h.from !== from || !idOf(h.l) || intOf(h.term) === null || intOf(h.to) === null || typeof h.s !== 'string') return false;
    const key = `g|${from}`;
    if (now - (this.metAt.get(key) ?? -Infinity) < MEET_EVERY_MS || !(this.list.includes(from) || [...this.o.candidates()].some((c) => c.id === from))) return false;
    if (this.metAt.size > 64) this.metAt.clear();
    this.metAt.set(key, now);
    return !this.o.verify || this.o.verify(from, handoverOf(this.o.id, h), h.s);
  }

  /** The mandates its leader sent: kept (the newest it shows), told to the game if new. */
  private chainIn(v: unknown, from: string): void {
    if (!Array.isArray(v) || !v.length || v.length > CHAIN) return;
    let head = v[v.length - 1] as Mandate;
    if (!shapeOf(head) || head.l !== from || head.i !== this.o.id) return;
    const mine = this.mandate;
    const gave = this.handover && this.handover.to === head.term && this.handover.l === head.l;
    if (mine && !gave && (head.term < mine.term || (head.term === mine.term && head.l === mine.l && (head.r?.n ?? -1) <= (mine.r?.n ?? -1)))) return;
    if (gave) this.handover = undefined;
    // With what those that gave way signed (those following them follow that one).
    const at = this.now(), g = joinHandovers(head.g, this.words.filter((x) => at - x.at < WORDS_MS).map((x) => x.h));
    head = { ...head, g };
    if (!g.length) delete (head as { g?: unknown }).g;
    this.chain = [...(v as unknown[]).slice(0, -1).filter(shapeOf), head] as Mandate[];
    for (const fn of [...this.mandateFns]) fn(head);
  }

  /** The committee as its leader signed it (with a tick, or the whole state): kept, and in the mandate it shows. */
  private rosterIn(v: unknown, from: string, term: number): void {
    if (!isObj(v)) return;
    const r = v as unknown as Roster;
    if (intOf(r.term) !== term || r.l !== from || !this.listOf(r.m) || intOf(r.n) === null || typeof r.s !== 'string' || (r.x !== undefined && r.x !== 0 && r.x !== 1) || (r.w !== undefined && r.w !== 0) || (r.e !== undefined && (typeof r.e !== 'string' || r.e.length > 16)) || [r.o, r.f].some((v) => v !== undefined && !(typeof v === 'number' && Number.isFinite(v)))) return;
    if (this.roster && this.roster.term === term && this.roster.n >= r.n) return;
    this.roster = { term, l: from, m: [...r.m], n: r.n, ...(r.x === 1 ? { x: 1 as const } : {}), ...(r.o !== undefined ? { o: r.o } : {}), ...(r.f !== undefined ? { f: r.f } : {}), ...(r.w === 0 ? { w: 0 as const } : {}), ...(r.e !== undefined ? { e: r.e } : {}), s: r.s };
    this.leftAt = r.f;
    const head = this.mandate;
    if (head && head.term === term && head.l === from) {
      this.chain = [...this.chain.slice(0, -1), { ...head, r: this.roster }];
      for (const fn of [...this.mandateFns]) fn(this.mandate!);
    }
  }

  /** As leader: the committee now, signed, in its mandate (sent with the next tick). */
  private signRoster(): void {
    // Its number only grows within a term (two changes in one tick are two).
    const r = { term: this.term, l: this.o.me, m: [...this.list], n: Math.max(this.n, this.roster && this.roster.term === this.term ? this.roster.n + 1 : 0), ...(this.treeX === 1 ? { x: 1 as const } : {}), o: this.t0, ...(this.leftAt !== undefined ? { f: this.leftAt } : {}), ...(this.awake ? {} : { w: 0 as const }), ...(this.o.engine ? { e: this.o.engine } : {}) };
    this.roster = { ...r, s: this.o.sign ? this.o.sign(rosterOf(this.o.id, r)) : '' };
    const head = this.mandate;
    if (head && head.term === this.term && head.l === this.o.me) {
      this.chain = [...this.chain.slice(0, -1), { ...head, r: this.roster }];
      for (const fn of [...this.mandateFns]) fn(this.mandate!);
    }
  }

  private send(peer: string, body: Record<string, unknown>): boolean {
    return this.o.links.send(peer, { ...body, t: COMMITTEE_TAG, i: this.o.id }, { reliable: true });
  }

  /** The committee as heard: a player that was not in it, and is now, has none of its state yet. */
  private listIs(list: string[]): void {
    if (!this.list.includes(this.o.me)) this.holds = false;
    this.list = list;
  }

  /** The members by rendezvous hashing over the candidates, weighted by what each can carry. */
  private choose(all = false): string[] {
    const k = all ? Infinity : this.k();
    const scored: [string, number, number][] = [];
    const now = this.now();
    this.weights.clear();
    for (const c of this.candidates(now)) {
      if (this.weights.size < MAX_POOL) this.weights.set(c.id, Math.max(1e-6, c.weight ?? 1));
      if ((this.benched.get(c.id) ?? -Infinity) > now || (this.caught.get(c.id) ?? -Infinity) > now) continue;
      const u = (fnv1a(`${this.o.id}|${c.id}`) + 0.5) / 4294967296;
      scored.push([c.id, typeof c.rank === 'number' && Number.isFinite(c.rank) ? c.rank : Infinity, -Math.log(u) / Math.max(1e-6, c.weight ?? 1)]);
    }
    // The best ranked first (when ranks are given), then by the weighted hash.
    scored.sort((a, b) => a[1] - b[1] || a[2] - b[2] || (a[0] < b[0] ? -1 : 1));
    return [...new Set(scored.map(([id]) => id))].slice(0, k);
  }

  /** Who may keep it, as this player knows them: before its first leader, those others told it of too. */
  private candidates(now: number): { id: string; weight?: number; rank?: number }[] {
    const out = [...this.o.candidates()];
    if (this.term || this.leaderId || !this.named.size) return out;
    const here = new Set(out.map((c) => c.id));
    for (const [id, until] of this.named) if (until <= now) this.named.delete(id);
    else if (!here.has(id)) out.push({ id });
    return out;
  }

  /** At the leader: those that audit it (not members). */
  private auditing(): string[] {
    if (!this.o.auditors) return [];
    const out: string[] = [];
    for (const id of this.o.auditors()) if (id !== this.o.me && !this.list.includes(id) && out.length < 16) out.push(id);
    return out;
  }

  /** Where an action goes: the committee as agreed, or as this player works it out. */
  private targets(): string[] {
    return this.list.length ? this.list : this.choose();
  }

  private follow(leader: string, term: number, list: string[], md?: unknown): void {
    // A leader that meets another committee's gives way (signed); one that handed the lead within its own does not need to.
    if (this.isLeader && leader !== this.o.me && this.handing?.to !== leader) this.giveWay(leader, term, list, md);
    this.handing = undefined;
    this.behindSince = -Infinity;
    if (term !== this.term) {
      this.doubt = undefined;
      this.openTot.clear();
      this.leftOut.clear();
    }
    this.term = term;
    this.leaderId = leader;
    this.election = null;
    if (!list.includes(this.o.me)) this.list = list;
  }

  /**
   * Won a term: leads from its own last tick (every tick it has was agreed with the old leader), and
   * from what it predicted past it while the old one was late: most of the committee had nothing
   * further confirmed, or would not have elected it, so those who watched it see nothing jump back.
   */
  private lead(term: number, now: number): void {
    this.gaveTo = undefined;
    this.ledAt = now;
    this.goneAt = -Infinity;
    this.nearer = { of: '', rounds: 0 };
    this.quietRun = 0;
    // What the leader before made up is undone (what it predicted since is from there: it runs again).
    if (this.undoForged()) this.pv = undefined;
    const votes = this.election?.votes ?? new Map([[this.o.me, this.o.sign ? this.o.sign(voteOf(this.o.id, term, this.o.me)) : '']]);
    const electorate = this.list.includes(this.o.me) ? [...this.list] : [this.o.me, ...this.list].slice(0, 16);
    // The committee before, if enough of it voted for it (else most of it went: this is a new one, of those left).
    const last = this.roster && this.roster.term < term ? this.roster : undefined;
    const anew = !!last && last.m.filter((m) => votes.has(m)).length < neededOf(last.m.length);
    const before = anew ? undefined : last;
    // What no other member agreed on goes to the others if they meet again: noted before the ticks it predicted become its own (they may be more than it keeps).
    if (anew) this.apart ??= [...this.ran.values()].filter((tk) => tk.n > this.agreedN).flatMap((tk) => tk.acts);
    const pv = this.pv;
    this.pv = undefined;
    if (pv && pv.base === this.n) {
      // Shown as they were (the last of them), not again one by one.
      this.adopting = true;
      for (const { tick, ran } of pv.ticks) {
        // (Only with actions it can show to be their players'.)
        if (!tick.acts.every((a) => this.evidence.now(a))) break;
        this.advance(ran, tick, false);
      }
      this.adopting = false;
    }
    // What waits here came straight from its players: it runs once their signatures are checked.
    for (const [key, a] of [...this.pool]) if (!this.evidence.checked(a)) this.evidence.check(a, this.evidence.signatureOf(a), (ok) => void (!ok && this.unpool(key)));
    // Its keepers all went: on from what this player was last shown (what they had counted is not known).
    // (The same for one just chosen, left alone before it had any of its state.)
    const x = this.term && !this.holds && !this.orphan ? this.o.shown?.() : undefined;
    const orphan = this.orphan ?? (x && (x.z !== this.t0 || x.n > this.n) ? { s: x.s as S, n: x.n, z: x.z, awake: x.awake } : undefined);
    this.orphan = undefined;
    if (orphan) {
      this.st = plain(orphan.s);
      this.n = this.confirmedN = this.agreedN = this.acted = orphan.n;
      this.t0 = orphan.z;
      this.counted.clear();
      this.runs.clear();
      this.totalsHash = this.runsHash = 0;
      this.ran.clear();
      this.ranFrom = orphan.n;
      if (orphan.awake) this.decided = true;
    }
    const old = this.leaderId;
    const handed = this.handing?.to === this.o.me;
    // The leader it replaces went quiet: not chosen again for a while (one that is back is, later).
    if (old && old !== this.o.me && !handed) this.benched.set(old, now + BENCH_MS);
    // A substitute that becomes leader keeps its tree (the one that goes on while the other mends).
    if (before) this.treeX = before.m[1] === this.o.me ? ((1 - (before.x ?? 0)) as 0 | 1) : (before.x ?? 0);
    this.term = term;
    this.leaderId = this.o.me;
    this.holds = true;
    this.election = null;
    this.handing = undefined;
    // Nobody ran it before (this player may have known of it long before anyone could keep it): its ticks go on from now.
    if (this.n === 0 || this.stopped(now)) this.t0 = now - this.n * this.tickMs();
    if (orphan) this.baseTill = Math.ceil((now - this.t0 + BASELINE_MS) / this.tickMs());
    this.ackedN.clear();
    this.ackedAt = now;
    // Its mandate: the votes that made it leader, from the committee before.
    // (With what it ran that no other member agreed on: it may have been cut from them by then.)
    if (anew || orphan) this.leftAt ??= now;
    this.chain = [...(anew ? [] : this.chain), { i: this.o.id, term, l: this.o.me, m: electorate, v: [...votes].map(([id, s]) => [id, s] as const), ...(before ? { p: before } : {}) }].slice(-CHAIN);
    // The committee again: those still there in order, this one first.
    const fresh = this.choose().filter((m) => m !== this.o.me);
    const keep = this.list.filter((m) => m !== this.o.me && fresh.includes(m));
    const was = this.list;
    this.list = [this.o.me, ...keep, ...fresh.filter((m) => !keep.includes(m))].slice(0, this.k());
    for (const m of this.list) this.ackAt.set(m, now);
    this.orderSub(now);
    this.signRoster();
    this.rosterSent = this.roster!.n;
    for (const m of [...this.list, ...this.auditing()]) if (m !== this.o.me) this.send(m, this.snapshot(term));
    for (const m of was) if (m !== this.o.me && !this.list.includes(m)) this.send(m, { k: 'x', term, l: this.o.me, m: this.list, ...this.shown() });
    // Its members have the state as of now (the snapshot): its ticks go on from here.
    this.sentN = this.n;
    this.sentAt = now;
    this.changed = this.n;
    // Nobody read yet what the thing slept with (it starts from spawn, or the leader that was
    // reading it went): read, and what players do waits meanwhile.
    if (!this.awake && this.waking === undefined) {
      this.waking = now + WAKE_WAIT_MS;
      this.readSlept();
    }
  }

  /**
   * What the thing slept with, read (`slept`): asked again until it is, later each time. Whoever
   * leads puts it in its next tick; a member holding the leader's ticks for it runs them now.
   */
  private readSlept(): void {
    const now = this.now();
    if (!this.o.slept || this.awake || this.sleptIs !== undefined || now < this.readAt || (this.reading && now - this.reading.at < READ_LOST_MS)) return;
    const mine = (this.reading = { at: now }), from = this.readFrom;
    this.readAt = now + Math.min(READ_AGAIN_MAX_MS, READ_AGAIN_MS * 2 ** Math.min(10, this.reads++));
    const done = (x: { v: number; at: number; s: unknown; c?: unknown } | undefined) => {
      // (The first that comes counts, though it was asked again meanwhile: a hub that always takes long would never be heard.)
      if (this.readFrom !== from || this.sleptIs !== undefined || this.awake) return;
      this.reading = undefined;
      const c = isObj(x?.c) ? x.c : {};
      this.sleptIs = x && intOf(x.v) !== null && typeof x.at === 'number' && Number.isFinite(x.at) ? { v: x.v, at: x.at, s: x.s, tot: this.countedIn(c.q) ?? new Map(), runs: this.runsIn(c.w) ?? new Map() } : null;
      this.sleptAt = this.now();
      const h = this.held;
      this.held = undefined;
      if (h) for (const [from, raw] of h.raws) this.receive(from, raw);
    };
    this.o.slept().then(done, () => {
      if (this.reading === mine) this.reading = undefined;
    });
  }

  /** Whether `wk` (what a leader read) is what this one read. */
  private sameKept(wk: NonNullable<Tick<A>['wk']> | 0): boolean {
    const k = this.sleptIs;
    return wk === 0 ? k === null : !!k && k.v === wk[0] && k.at === wk[1];
  }

  /** The thing as it wakes at tick `n` from what this one read (`wk` says which), or undefined: not that, or no longer valid. */
  private wokenAt(wk: readonly [number, number], n: number): S | undefined {
    const k = this.sleptIs;
    if (!k || !this.sameKept(wk)) return undefined;
    const ms = Math.max(0, this.t0 + n * this.tickMs() - k.at);
    try {
      const s = plain(k.s as S);
      return this.o.wake ? plain(this.o.wake(s, ms)) : s;
    } catch {
      return undefined;
    }
  }

  /**
   * The next tick's actions and totals: each player's waiting actions in its own order, taken in
   * turn (one that sends many takes nobody else's place), then put in the order they were made
   * (each one's `at`, taken back `REWIND_MS` at most from when it came here: being near the leader
   * gives no edge within a tick; with `fair`, none within that long); and the totals offered past
   * those counted. Predicted ticks leave out what the ones before them took.
   */
  private nextTick(n: number, pv?: { used: ReadonlySet<string>; tot: ReadonlyMap<string, number> }, wakes = false): Pick<Tick<A>, 'n' | 'acts' | 'near' | 'tot'> {
    const asSpawned = !this.awake && !wakes;
    // Reading what it slept with: what players do waits a moment (it is not lost).
    if (asSpawned && this.isLeader && this.waking !== undefined && this.now() < this.waking) return { n, acts: [], near: this.nearNow(), tot: [] };
    const by = new Map<string, Action<A>[]>();
    const late: string[] = [];
    const due = this.t0 + n * this.tickMs(), fair = this.o.fair ?? 0;
    const when = new Map<Action<A>, number>();
    for (const [key, a] of this.pool) {
      if (pv?.used.has(key)) continue;
      // A leader runs only what it can show to be its player's.
      if (this.isLeader && !this.evidence.checked(a)) continue;
      // An attempt too late to run now never runs (one made far ahead of this tick waits).
      if (!this.inTime(a, n)) {
        if (a.at !== undefined && due > a.at + TRY_MS) late.push(key);
        continue;
      }
      // An attempt wants a sure answer: none while what it slept with is not known.
      if (a.attempt && asSpawned) continue;
      const [came, rewind] = this.came.get(key) ?? [due, REWIND_MS];
      const t = Math.min(came, Math.max(came - rewind, a.at ?? came));
      // With `fair`: only once that long has passed since it was made (others made before it may still come).
      if (fair > 0 && due < t + fair) continue;
      when.set(a, t);
      const l = by.get(a.by);
      if (l) l.push(a);
      else by.set(a.by, [a]);
    }
    for (const key of late) this.unpool(key);
    const seq = (a: Action<A>) => actionKey(a.id)?.[1] ?? 0;
    const queues = [...by].sort(([x], [y]) => (x < y ? -1 : 1)).map(([, l]) => l.sort((a, b) => seq(a) - seq(b) || (a.id < b.id ? -1 : 1)));
    const acts: Action<A>[] = [];
    for (let i = 0; acts.length < MAX_TICK_ACTS && queues.some((q) => i < q.length); i++) for (const q of queues) if (i < q.length && acts.length < MAX_TICK_ACTS) acts.push(q[i]!);
    // In the order they were made; one player's own stay in its order.
    const rank = new Map(acts.map((a) => [a, when.get(a)!] as const));
    for (const q of queues) {
      let t = -Infinity;
      for (const a of q) if (rank.has(a)) rank.set(a, (t = Math.max(t, rank.get(a)!)));
    }
    acts.sort((a, b) => rank.get(a)! - rank.get(b)! || (a.by < b.by ? -1 : a.by > b.by ? 1 : seq(a) - seq(b)));
    const near = this.nearNow();
    const tot: [string, number][] = [];
    for (const [id, v] of this.offered) {
      if (tot.length >= MAX_TOTALS) break;
      if (v > (pv?.tot.get(id) ?? this.countedOf(id))) tot.push([id, v]);
    }
    return { n, acts, near, tot };
  }

  /**
   * At the leader: its substitute, right after it in the list: the same one as long as it answers,
   * one on another network before one on the leader's, a computer before a phone. False when it stays.
   */
  private orderSub(now: number, gone: ReadonlySet<string> = new Set()): boolean {
    if (this.list.length < 3 || this.handing) return false;
    const fine = (m: string) => !gone.has(m) && now - (this.ackAt.get(m) ?? now) <= this.demoteAfter();
    const w = (m: string) => this.weights.get(m) ?? 1;
    // On another network than this leader's first, then a computer before a phone, then the nearest.
    const apart = (m: string) => !this.o.sameNetwork?.(m);
    const cur = this.list[1]!;
    let best = cur;
    for (const m of this.list.slice(2))
      if (fine(m) && (!fine(best) || (apart(m) && !apart(best)) || (apart(m) === apart(best) && (w(m) > w(best) || (w(m) === w(best) && this.muchNearer(m, best)))))) best = m;
    if (best === cur) return false;
    this.list = [this.list[0]!, best, ...this.list.slice(1).filter((m) => m !== best)];
    return true;
  }

  /** Whether `a` is much nearer the players near the thing than `b` (`latency`): by 20 ms and a fifth at least. */
  private muchNearer(a: string, b: string): boolean {
    const x = this.o.latency?.(a), y = this.o.latency?.(b) ?? Infinity;
    return x !== undefined && Number.isFinite(x) && (!Number.isFinite(y) || x < y - Math.max(20, y / 5));
  }

  /**
   * At the leader, once a second: the lead goes to its substitute, handed over, once it is the
   * better one for a few rounds running, past this leader's first 10 s: much nearer the others (and
   * it carries as much), or a computer where this one is a phone (and not much farther).
   */
  private nearerLead(now: number): void {
    const sub = this.substitute;
    const w = (m: string) => this.weights.get(m) ?? 1;
    const better = (s: string) => (w(s) > w(this.o.me) ? !this.muchNearer(this.o.me, s) : w(s) === w(this.o.me) && this.muchNearer(s, this.o.me));
    if (!sub || this.leadWanted() || this.handing || now - (this.ackAt.get(sub) ?? -Infinity) > this.demoteAfter() || !better(sub)) {
      this.nearer = { of: '', rounds: 0 };
      return;
    }
    this.nearer = { of: sub, rounds: this.nearer.of === sub ? this.nearer.rounds + 1 : 1 };
    if (this.nearer.rounds >= NEARER_ROUNDS && now - this.ledAt >= LEAD_AT_LEAST_MS) this.handTo(sub);
  }

  /** One tick as leader: the actions waiting, oldest first, run and sent to the members. */
  private lead1(): void {
    const n = this.n + 1;
    // Whether the thing wakes, decided in this tick once this leader read what it slept with: from
    // that (what players did meanwhile runs on it), or as it is if nothing was kept.
    const wk: Tick<A>['wk'] = this.awake || this.sleptIs === undefined ? undefined : this.sleptIs ? [this.sleptIs.v, this.sleptIs.at] : 0;
    const partial = { ...this.nextTick(n, undefined, wk !== undefined), ...(wk !== undefined ? { wk } : {}) };
    const next = this.run(this.st, partial);
    const tick = { ...partial, h: this.hashOf(next) };
    this.advance(next, tick, false);
    if (this.list.length <= 1) this.confirm(n);
    // One that may keep it no more (it died, or went elsewhere: this leader, its substitute or any
    // member) is out at once, not at the next round. This leader hands the lead to its substitute
    // (which has every tick and is the root of the other tree: nobody waits); a substitute gone
    // quiet or gone elsewhere is the substitute no more; a member is replaced now.
    const gone = this.gone();
    if (gone.has(this.o.me) && !this.handing) {
      const now = this.now();
      const to = this.list.slice(1).find((m) => !gone.has(m) && now - (this.ackAt.get(m) ?? now) <= this.demoteAfter());
      if (to) this.handTo(to);
    } else if (this.o.lead && !this.handing && this.now() - this.handedAt >= 1000) {
      // The thing says who should lead it (the player with the ball): handed to it, if it may keep it.
      const want = this.leadWanted();
      if (want && want !== this.o.me && !gone.has(want) && this.o.may?.(want) !== false && [...this.o.candidates()].some((c) => c.id === want && !c.far)) this.handTo(want);
    }
    // (Awake from this tick on: signed too, for another committee that meets this one.)
    if (this.orderSub(this.now(), gone) || partial.wk !== undefined) this.signRoster();
    const r = this.roster && this.roster.n !== this.rosterSent ? this.roster : undefined;
    if (r) this.rosterSent = r.n;
    // A tick that changed nothing (no action, no total, the same state): after a few, the members
    // are told the leader is quiet (`u`) and sent one only now and then, with the first of those
    // between that changed nothing (`w`).
    const quiet = !partial.acts.length && !this.pool.size && !partial.tot.length && !r && !this.handing && partial.wk === undefined && tick.h === this.ran.get(n - 1)?.h;
    this.quietRun = quiet ? this.quietRun + 1 : 0;
    if (!quiet) this.changed = n;
    const now = this.now();
    if (this.quietRun <= QUIET_AFTER || now - this.sentAt >= this.quietMs()) {
      const b = { k: 'b', term: this.term, n, a: partial.acts, p: partial.near, ...(partial.tot.length ? { q: partial.tot } : {}), ...(partial.wk !== undefined ? { wk: partial.wk } : {}), ...(this.configSum(n) ? { g: this.configSum(n) } : {}), h: tick.h, m: this.list, c: this.confirmedN, ...(r ? { r } : {}), ...(this.sentN >= 0 && this.sentN < n - 1 ? { w: this.sentN + 1 } : {}), ...(this.quietRun >= QUIET_AFTER ? { u: 1 } : {}) };
      for (const m of this.list) if (m !== this.o.me) this.send(m, b);
      for (const m of this.auditing()) this.send(m, b);
      this.sentN = n;
      this.sentAt = now;
    }
    // The committee follows who is near: one more round of choosing each second (and at once when
    // a member may keep it no more). The other candidates hear who keeps it (where their actions
    // go; they never start one of their own).
    if (n % Math.max(1, Math.round(1000 / this.tickMs())) === 0 || this.list.some((m) => m !== this.o.me && gone.has(m))) {
      // A member silent for two leases (it confirmed nothing since it joined, or for that long) is
      // taken out and not chosen again for a while, or until it is gone from the candidates and
      // back (it came back): one gone without a word must not count as one.
      const now = this.now();
      for (const m of this.list) {
        if (m === this.o.me) continue;
        if (!this.ackAt.has(m)) this.ackAt.set(m, now);
        if (now - this.ackAt.get(m)! > 2 * this.lease()) this.benched.set(m, now + (this.runsIt.has(m) ? BENCH_MS : MUTE_MS));
      }
      const candidates = [...this.o.candidates()];
      const here = new Set(candidates.map((c) => c.id));
      for (const [m, until] of this.benched) if (until <= now || !here.has(m)) this.benched.delete(m);
      for (const m of this.ackAt.keys()) if (!this.list.includes(m)) this.ackAt.delete(m);
      for (const c of candidates) if (!c.far && !this.list.includes(c.id)) this.send(c.id, { k: 'x', term: this.term, l: this.o.me, m: this.list, ...this.shown() });
      // The one the lead is being handed to stays in it meanwhile.
      const to = this.handing?.to;
      // Those on this leader's network last: one outage there takes only it, and its substitute goes on.
      const chosen = this.choose(!!this.o.sameNetwork).filter((m) => m !== this.o.me && m !== to);
      const near = this.o.sameNetwork ? chosen.filter((m) => this.o.sameNetwork!(m)) : [];
      const fresh = (near.length ? [...chosen.filter((m) => !near.includes(m)), ...near] : chosen).slice(0, this.k());
      const pick = [...(to ? [to] : []), ...fresh].slice(0, Math.max(this.k(), to ? 2 : 1) - 1);
      // Those staying keep their places (the substitute stays the substitute); those joining go after them.
      const stay = this.list.slice(1).filter((m) => m !== to && pick.includes(m));
      let want = [this.o.me, ...(to ? [to] : []), ...stay, ...pick.filter((m) => m !== to && !stay.includes(m))];
      // One that answers gives its place to a better one only a member at a time, and once the last
      // that joined answered: were they all changed at once for players that do not answer (another
      // committee's, say), nobody would be left to follow this leader.
      const good = (m: string) => here.has(m) && !gone.has(m) && this.ackedN.has(m) && now - (this.ackAt.get(m) ?? now) <= this.lease();
      const out = this.list.slice(1).filter((m) => m !== to && !want.includes(m) && good(m));
      const most = this.list.slice(1).some((m) => !this.ackedN.has(m)) ? 0 : 1;
      if (out.length > most) {
        const back = out.slice(0, out.length - most);
        const fresh = want.filter((m) => !this.list.includes(m));
        want = [...want.filter((m) => this.list.includes(m)), ...back, ...fresh].slice(0, Math.max(this.k(), 1));
      }
      const joining = want.filter((m) => !this.list.includes(m));
      for (const m of joining) {
        this.ackAt.set(m, now);
        this.ackedN.delete(m);
      }
      const was = this.list;
      this.list = want;
      this.orderSub(now);
      this.nearerLead(now);
      if (this.list.join() !== was.join()) {
        const leaving = was.filter((m) => !this.list.includes(m));
        // (Alone until now, nobody could have answered it: their time to answer starts here.)
        if (was.length <= 1) this.ackedAt = now;
        // Signed, and sent to every member with the next tick (those staying must know it: one of them may lead next).
        this.signRoster();
        for (const m of joining) this.send(m, this.snapshot(this.term));
        // Those taken out are told (one that still took itself for a member would stand when the ticks stop).
        for (const m of leaving) this.send(m, { k: 'x', term: this.term, l: this.o.me, m: this.list, ...this.shown() });
      }
    }
  }

  /**
   * Runs one tick on a state (not taken yet): each player's newest total first, then the step with
   * what each added. A predicted one runs on what the predicted ones before it counted and ran (`over`).
   */
  private run(state: S, tick: Pick<Tick<A>, 'n' | 'acts' | 'near' | 'tot' | 'wk'>, over?: { tot: ReadonlyMap<string, number>; runs: ReadonlyMap<string, Ran32>; th: number; rh: number }): Ran<S> {
    // The tick it wakes at runs on what it slept with, woken, and what had run and been counted by
    // then: on it, all that players did since this committee started (it went on as spawned).
    const s0 = tick.wk ? this.wokenAt(tick.wk, tick.n) : undefined;
    const b: Ran<S>['b'] = s0 !== undefined ? { s: s0, tot: this.sleptIs!.tot, runs: this.sleptIs!.runs } : undefined;
    if (b) state = b.s;
    const counted = b ? b.tot : this.counted, ran = b ? b.runs : this.runs;
    const tot = new Map<string, number>();
    const added = new Map<string, number>();
    const countedOf = (id: string) => over?.tot.get(id) ?? counted.get(id);
    let th = over ? over.th : b ? [...b.tot].reduce((h, [id, v]) => (h + part(id, v)) >>> 0, 0) : this.totalsHash;
    for (const [id, v] of b ? [...this.counted, ...tick.tot] : tick.tot) {
      const before = countedOf(id);
      const was = tot.get(id) ?? before ?? 0;
      if (v <= was || (before === undefined && !tot.has(id) && counted.size + tot.size >= MAX_COUNTED)) continue;
      tot.set(id, v);
      // (Its keepers all went, with what they had counted: what each player says first was counted already.)
      if (before === undefined && was === 0 && tick.n <= this.baseTill) {
        th = (th + part(id, v)) >>> 0;
        continue;
      }
      added.set(id, (added.get(id) ?? 0) + v - was);
      th = (th - part(id, was) + part(id, v)) >>> 0;
    }
    // Which actions ran: each marked in the state (a tick never runs one that ran: it is dropped from it).
    const runs = new Map<string, Ran32>();
    let rh = over ? over.rh : b ? [...b.runs].reduce((h, [id, r]) => (h + ranPart(id, r)) >>> 0, 0) : this.runsHash;
    const acts: Action<A>[] = [];
    for (const a of b ? [...this.since, ...tick.acts] : tick.acts) {
      const k = actionKey(a.id);
      const was = runs.get(a.by) ?? over?.runs.get(a.by) ?? ran.get(a.by);
      if (!k || hasRun(was, k[0], k[1]) || (!was && ran.size + runs.size >= MAX_ACTORS) || !this.inTime(a, tick.n)) continue;
      const now = markRun(was, k[0], k[1]);
      runs.set(a.by, now);
      rh = (rh - ranPart(a.by, was) + ranPart(a.by, now)) >>> 0;
      acts.push(a);
    }
    const refused = new Set<Action<unknown>>();
    const s = this.stepped(state, acts, tick.near, tick.n, added, refused);
    const tried: Ran<S>['tried'] = [];
    for (const a of acts) if (a.attempt) tried.push([a.by, a.id, refused.has(a as Action<unknown>) ? 1 : 0]);
    return { s, tot, added, th, runs, rh, tried, ...(b !== undefined ? { b } : {}) };
  }

  /**
   * The game's step, and what to do if it fails (it throws, or gives what is not plain JSON): the
   * same on every member, as the step is. One player's action that breaks it must not stop the thing
   * for everybody: it runs without the actions of the players it fails with, or, if it still fails,
   * the tick changes nothing.
   */
  private stepped(state: S, acts: readonly Action<A>[], near: readonly Position[], n: number, added: ReadonlyMap<string, number>, refused: Set<Action<unknown>>): S {
    const go = (some: readonly Action<A>[]): S => {
      const no = new Set<Action<unknown>>();
      const s = plain(this.o.spec.step(state, some, near, this.ctx(n, added, no)));
      for (const a of no) refused.add(a);
      return s;
    };
    try {
      return go(acts);
    } catch (e) {
      this.o.onError?.('step', e);
    }
    const bad = new Set<string>();
    if (acts.length)
      for (const by of new Set(acts.map((a) => a.by)))
        try {
          this.o.spec.step(state, acts.filter((a) => a.by === by), near, this.ctx(n, added));
        } catch {
          bad.add(by);
        }
    for (const some of bad.size ? [acts.filter((a) => !bad.has(a.by)), []] : [[]])
      try {
        const s = go(some);
        for (const a of acts) if (!some.includes(a)) refused.add(a as Action<unknown>);
        return s;
      } catch {
        // (Told above.)
      }
    for (const a of acts) refused.add(a as Action<unknown>);
    return state;
  }

  /** Who the thing says should lead it (`lead`). */
  private leadWanted(): string | null | undefined {
    return this.o.lead && this.asked('lead', () => this.o.lead!(this.st), undefined);
  }

  /** What one of the game's own functions says, or `or` if it throws. */
  private asked<T>(what: string, fn: () => T, or: T): T {
    try {
      return fn();
    } catch (e) {
      this.o.onError?.(what, e);
      return or;
    }
  }

  /** The public positions the game gives, as the members get them. */
  private nearNow(): Position[] {
    return this.asked('near', () => (this.o.near ? [...plain([...this.o.near()], 'near')] : []), []);
  }

  private advance(r: Ran<S>, tick: Tick<A>, member: boolean): void {
    const next = r.s;
    const now = this.now();
    // What it changes, to undo it if it turns out the leader made it up.
    if (this.evidence.on) this.undoLog.push({ n: tick.n, at: now, s: this.st, th: this.totalsHash, rh: this.runsHash, acted: this.acted, tot: [...r.tot.keys()].map((id) => [id, this.counted.get(id)]), runs: [...r.runs.keys()].map((id) => [id, this.runs.get(id)]), wk: tick.wk !== undefined });
    while (this.undoLog.length > MAX_UNDO || (this.undoLog.length && this.undoLog[0]!.at < now - UNDO_MS)) this.undoLog.shift();
    if (r.b) {
      // Woken in this tick: what ran and was counted is what had by then (and this tick); what it gave as spawned never was.
      this.gifts = [];
      this.counted.clear();
      this.runs.clear();
      for (const [id, v] of r.b.tot) this.counted.set(id, v);
      for (const [id, x] of r.b.runs) this.runs.set(id, x);
    }
    // (What it gives goes from the woken state, never from waking itself.)
    if (this.apart) for (const a of tick.acts) if (this.apart.length < MAX_SINCE) this.apart.push(a);
    if (this.o.gives) for (const g of this.asked('gives', () => [...this.o.gives!(r.b ? r.b.s : this.st, next, tick.n)], [])) if (this.gifts.length < MAX_GIFTS) this.gifts.push({ g, n: tick.n });
    this.st = next;
    this.n = tick.n;
    if (r.runs.size || r.tot.size) this.acted = tick.n;
    if (tick.wk !== undefined) {
      this.decided = true;
      this.waking = undefined;
      this.since = [];
    } else if (!this.awake) for (const a of tick.acts) if (this.since.length < MAX_SINCE) this.since.push(a);
    for (const [id, v] of r.tot) {
      // (Put last: the newest players are the last, on every member.)
      this.counted.delete(id);
      this.counted.set(id, v);
      if (v >= (this.offered.get(id) ?? 0)) this.offered.delete(id);
    }
    // A member keeps what it has no evidence of: actions that did not come from their players (yet), totals without their signature.
    if (member && this.evidence.on) {
      for (const a of tick.acts) if (!this.evidence.knows(a) && this.unproven.size < MAX_POOL) this.unproven.set(`${a.by}|${a.id}`, { a, n: tick.n, term: this.term, at: now });
      for (const [id, v] of tick.tot) if (id !== this.o.me && (this.proofs.get(id)?.v ?? 0) < v) this.openTot.set(id, { ...this.openTot.get(id), at: this.openTot.get(id)?.at ?? now, v });
    }
    this.totalsHash = r.th;
    for (const [id, x] of r.runs) {
      this.runs.delete(id);
      this.runs.set(id, x);
    }
    this.runsHash = r.rh;
    if (r.tried.length || this.tried.size) this.keepTried(r.tried, tick.n);
    this.ran.set(tick.n, tick);
    if (this.ran.size > KEEP) {
      this.ranFrom = Math.min(...this.ran.keys());
      this.ran.delete(this.ranFrom);
    }
    for (const a of tick.acts) this.unpool(`${a.by}|${a.id}`);
    for (const [n] of this.acks) if (n < tick.n - KEEP) this.acks.delete(n);
    // A member's tick matched the leader's hash: that tick is in two places, most of a committee of
    // three or fewer (larger ones go by what the leader says is confirmed).
    if (member) {
      this.agreedN = Math.max(this.agreedN, tick.n);
      if (this.needed() <= 2) this.confirm(tick.n);
    }
    for (const fn of [...this.fns]) fn(next, tick.n, tick.n <= this.confirmedN);
    if (!this.pv && !this.adopting) this.showView();
  }

  /** Ticks of the last leader this one missed, from a member that has them: run in order, each checked by its hash. True if any was. */
  private catchUp(z: unknown[]): boolean {
    let took = false;
    for (const x of z.slice(0, KEEP)) {
      if (!isObj(x)) return took;
      const n = intOf(x.n);
      if (n === null || n <= this.n) continue;
      const w = intOf(x.w);
      // (Those between changed nothing. Its own tick stays where it is until this one proves right.)
      const tick = n === this.n + 1 || (w !== null && w <= this.n + 1) ? this.tickOf(x, n) : null;
      if (!tick) return took;
      const next = this.run(this.st, tick);
      if (this.hashOf(next) !== tick.h) return took;
      this.advance(next, tick, true);
      took = true;
    }
    if (took && this.pv) this.repredict();
    return took;
  }

  private confirm(n: number): void {
    if (n <= this.confirmedN) return;
    this.confirmedN = n;
    // What the ticks now confirmed gave: told (once it is known what the thing slept with: what it gives as spawned may never have been).
    if (!this.awake || !this.gifts.length || this.gifts[0]!.n > n) return;
    const due = this.gifts.filter((x) => x.n <= n);
    this.gifts = this.gifts.filter((x) => x.n > n);
    const now = this.now();
    for (const { g, n: at } of due) this.dueGifts.push({ g, n: at, at: now });
    this.giveOut(now);
  }

  /**
   * Tells what confirmed ticks gave (the committee signs it, for the hub to keep) once what gave it is
   * known to be real: the actions of its tick are their players', and the totals counted by then
   * too, or `GIFT_WAIT_MS` passed and no member found one that was not. At the leader, at once.
   */
  private giveOut(now: number, all = false): void {
    if (!this.dueGifts.length) return;
    const wait: typeof this.dueGifts = [];
    const open = new Set([...this.unproven.values()].map((x) => x.n));
    for (const x of this.dueGifts) {
      const sure = this.isLeader || !this.evidence.on || (!open.has(x.n) && (this.openTot.size === 0 || now - x.at >= GIFT_WAIT_MS || all));
      if (!sure) wait.push(x);
      else for (const fn of [...this.giftFns]) fn(x.g, x.n);
    }
    this.dueGifts = all ? [] : wait.length > MAX_GIFTS ? wait.slice(-MAX_GIFTS) : wait;
  }

  /**
   * Actions of the ticks it ran past `after` that `lost` says the new leader did not run: waiting
   * again (the leader drops any it already ran), so none is lost.
   */
  private giveBack(after: number): void {
    for (const [tn, tk] of this.ran) {
      if (tn <= after) continue;
      // (Not one only that leader vouched for: it may have made it up.)
      for (const a of tk.acts) if (this.evidence.knows(a)) this.take(a);
    }
  }

  private take(a: Action<A>, from?: string, all = false, at = this.now()): void {
    const key = `${a.by}|${a.id}`;
    if (this.pool.has(key) || this.ranAlready(a)) return;
    this.stir();
    // One player's at most: its oldest go first.
    if (!all && (this.poolBy.get(a.by) ?? 0) >= MAX_POOL_EACH)
      for (const [k, x] of this.pool)
        if (x.by === a.by) {
          this.unpool(k);
          break;
        }
    this.pool.set(key, a);
    // When it came here, less how long before that it may say it was made: by its own way here, if it came straight from its actor.
    const rtt = from !== undefined && from === a.by && from !== this.o.me ? this.o.rttOf?.(from) : undefined;
    this.came.set(key, [at, rtt !== undefined && Number.isFinite(rtt) && rtt >= 0 ? Math.min(REWIND_MS, rtt / 2 + REWIND_SLACK_MS) : REWIND_MS]);
    this.poolBy.set(a.by, (this.poolBy.get(a.by) ?? 0) + 1);
    if (this.pool.size > MAX_POOL) this.unpool(this.pool.keys().next().value!);
  }

  private unpool(key: string): void {
    const a = this.pool.get(key);
    if (!a) return;
    this.pool.delete(key);
    this.came.delete(key);
    const n = (this.poolBy.get(a.by) ?? 1) - 1;
    if (n > 0) this.poolBy.set(a.by, n);
    else this.poolBy.delete(a.by);
  }

  /** The newest signed total of a player, kept (checked by whoever passes it on). */
  private keepProof(p: string, v: number, s: string): void {
    if ((this.proofs.get(p)?.v ?? 0) >= v) return;
    if ((this.openTot.get(p)?.v ?? Infinity) <= v) this.openTot.delete(p);
    this.proofs.delete(p);
    this.proofs.set(p, { v, s });
    if (this.proofs.size > MAX_COUNTED) this.proofs.delete(this.proofs.keys().next().value!);
  }

  /** A player's total, from it or passed on: once its signature is checked, kept to be counted (passed on too if it came from the player). */
  private totalIn(p: string, v: number, s: unknown, from: string, shown = false): void {
    if (!this.acts(p)) return;
    const open = this.openTot.get(p);
    const fresh = () => v > this.countedOf(p) && v > (this.offered.get(p) ?? 0);
    if (!fresh() && !(open && v >= open.v)) return;
    const sig = sigOf(s);
    this.checkTotal(p, v, sig, (ok) => {
      if (!ok && shown && open && from === this.leaderId) open.none = true;
      if (!ok || this.left) return;
      if (sig !== undefined) this.keepProof(p, v, sig);
      if (!fresh()) return;
      this.offer(p, v);
      if (from === p && !this.isLeader) for (const m of this.leaderId ? [this.leaderId] : this.list) if (m !== this.o.me && m !== from) this.o.links.send(m, { t: COMMITTEE_TAG, i: this.o.id, k: 'u', p, v, s }, { reliable: true });
    });
  }

  /** Whether `s` is `p`'s signature of its total `v`, the committee's way or its trees' (`totalsAs`); off the page's thread if it can. */
  private checkTotal(p: string, v: number, s: string | undefined, then: (ok: boolean) => void): void {
    const { verify, verifyLater, totalsAs } = this.o;
    if (!verify) return then(true);
    if (s === undefined) return then(false);
    const ways = [this.totalSigned(v), ...(totalsAs !== undefined ? [{ t: totalsAs, a: v }] : [])];
    if (!verifyLater) return then(ways.some((w) => verify(p, w, s)));
    const next = (i: number): void => {
      if (i >= ways.length) return then(false);
      verifyLater(p, ways[i], s).then((ok) => (ok ? then(true) : next(i + 1)), () => next(i + 1));
    };
    next(0);
  }

  /** Shows a player the signatures it asks for, those this one has, and says (`say`) which it has not. False if it had none of them. */
  private prove(to: string, totals: unknown, actions: unknown, say = false): boolean {
    const q: [string, number, string][] = [], a: [Action<A>, string][] = [], no: [string, number | string][] = [];
    if (Array.isArray(totals))
      for (const x of totals.slice(0, MAX_PROOFS)) {
        const p = Array.isArray(x) ? idOf(x[0]) : null, v = Array.isArray(x) ? totalOf(x[1]) : null, proof = p ? this.proofs.get(p) : undefined;
        if (p && v !== null && proof && proof.v >= v) q.push([p, proof.v, proof.s]);
        else if (p && v !== null) no.push([p, v]);
      }
    if (Array.isArray(actions))
      for (const x of actions.slice(0, MAX_PROOFS)) {
        const p = Array.isArray(x) ? idOf(x[0]) : null, id = Array.isArray(x) ? idOf(x[1]) : null, had = p && id ? this.evidence.show(p, id) : undefined;
        if (had) a.push([had.a, had.s]);
        else if (p && id) no.push([p, id]);
      }
    if (!q.length && !a.length && !(say && no.length)) return false;
    this.send(to, { k: 'o', ...(q.length ? { q } : {}), ...(a.length ? { a } : {}), ...(say && no.length ? { no } : {}) });
    return true;
  }

  /**
   * A member's look at its leader. What its ticks ran that this member has no evidence of: after
   * `PROOF_WAIT_MS` (it may still come from its player), it asks the leader for the signature: of
   * every such action, and of a few totals every `SAMPLE_MS` (in a crowd only the trees' roots get
   * them all). One it cannot show within a lease, though it goes on, it made up: the others are
   * told, each asks too, and most of the committee not getting it deposes the leader. And what this
   * member has that the leader never runs: `leftOutCheck`.
   */
  private checkLeader(now: number): void {
    // (A leader with a slow line is given the time its answer takes.)
    const wait = this.lease() + 2 * this.leaderLag();
    const lied = (asked: number) => now - asked > wait && this.heardAt > asked + wait / 2;
    const later = (x: { asked?: number; again?: true }) => x.asked !== undefined && !x.again && now - x.asked > wait / 2;
    for (const [key, x] of this.unproven) {
      if (x.asked === undefined) continue;
      if (x.term !== this.term) {
        // (Of a leader before this one, which may not have it either: nobody is accused of it.)
        if (now - x.asked > 2 * this.lease()) this.noProof(x.n, () => this.unproven.delete(key));
      } else if (lied(x.asked)) {
        this.noProof(x.n, () => this.unproven.delete(key));
        this.accuse({ aq: [x.a.by, x.a.id] }, `${x.term}|a|${x.a.by}|${x.a.id}`, now, x.none);
        if (this.deposed?.term === this.term) return;
      }
    }
    for (const [p, x] of this.openTot)
      if (x.asked !== undefined && lied(x.asked)) {
        this.openTot.delete(p);
        this.accuse({ tq: [p, x.v] }, `${this.term}|t|${p}|${x.v}`, now, x.none);
        if (this.deposed?.term === this.term) return;
      }
    if (now - this.proofsAskedAt >= ASK_PROOFS_MS) {
      const a: [string, string][] = [], q: [string, number][] = [];
      for (const x of this.unproven.values()) {
        if (a.length >= MAX_PROOFS || !(x.asked === undefined ? now - x.at >= PROOF_WAIT_MS : later(x))) continue;
        if (x.asked === undefined) x.asked = now;
        else x.again = true;
        a.push([x.a.by, x.a.id]);
      }
      // Of the totals a few each time, from any of them (those another member could not have, at once).
      const all = [...this.openTot], sample = now - this.sampledAt >= SAMPLE_MS;
      if (sample) this.sampledAt = now;
      let few = sample ? SAMPLE_TOTALS : 0;
      const from = all.length ? fnv1a(`${this.o.me}|${now}`) % all.length : 0;
      for (let i = 0; i < all.length && q.length < MAX_PROOFS; i++) {
        const [p, x] = all[(from + i) % all.length]!;
        if (x.asked !== undefined) {
          if (!later(x)) continue;
          x.again = true;
        } else {
          if (x.at !== -Infinity && (now - x.at < PROOF_WAIT_MS || few-- <= 0)) continue;
          x.asked = now;
        }
        q.push([p, x.v]);
      }
      if (a.length || q.length) {
        this.proofsAskedAt = now;
        this.send(this.leaderId!, { k: 'p', ...(q.length ? { q } : {}), ...(a.length ? { a } : {}) });
      }
    }
    if (!this.o.audit && now - this.leftOutAt >= 500) {
      this.leftOutAt = now;
      this.leftOutCheck(now);
    }
  }

  /** No evidence of something tick `n` ran: what that tick gave is not signed here. */
  private noProof(n: number, forget: () => void): void {
    forget();
    this.dueGifts = this.dueGifts.filter((x) => x.n !== n);
  }

  /** Says to the other members what its leader could not show, or left out; an auditor counts it. */
  private accuse(what: Record<string, unknown>, key: string, now: number, none?: true): void {
    if (this.o.audit) return void this.wrong++;
    for (const m of this.list) if (m !== this.o.me && m !== this.leaderId) this.send(m, { k: 'd', term: this.term, ...what });
    this.dispute(key, this.o.me, now, none && NONE);
  }

  /**
   * What this member has, signed, that its leader goes on without running: sent to it again (it may
   * have been lost), then said to the others. Most of them having it too, the leader leaves that
   * player out on purpose. (Not an attempt, which runs in a few seconds or never, nor what no
   * leader would run.)
   */
  private leftOutCheck(now: number): void {
    const l = this.leaderId!, seen = new Set<string>(), slack = (this.o.fair ?? 0) + 2 * this.leaderLag();
    if (!this.awake || now - this.heardAt > this.lease()) return;
    let again = 8;
    const look = (key: string, was: number | undefined, resend: () => void, sure: () => boolean, what: unknown[]) => {
      seen.add(key);
      const x = this.leftOut.get(key);
      if (!x || x.was !== was) return void this.leftOut.set(key, { at: now, sent: false, ...(was !== undefined ? { was } : {}) });
      if (!x.sent) {
        if (now - x.at >= LEFT_OUT_AGAIN_MS + slack && again-- > 0) {
          x.sent = true;
          resend();
        }
      } else if (now - x.at >= LEFT_OUT_MS + slack && sure()) {
        x.at = now;
        this.accuse({ lo: what }, `${this.term}|l|${what.join('|')}${what.length < 3 ? '|' : ''}`, now);
      }
    };
    for (const [key, a] of [...this.pool]) {
      if (this.ranAlready(a)) this.unpool(key);
      else if (!a.attempt && !this.tooOld(a) && seen.size < 256) look(`a|${key}`, undefined, () => this.send(l, this.passOn(a)), () => this.evidence.now(a), ['a', a.by, a.id]);
    }
    if (this.counted.size < MAX_COUNTED)
      for (const [p, v] of this.offered) {
        const was = this.countedOf(p), proof = this.proofs.get(p);
        if (v > was && proof && proof.v > was && seen.size < 512) look(`t|${p}`, was, () => this.o.links.send(l, { t: COMMITTEE_TAG, i: this.o.id, k: 'u', p, v: proof.v, s: proof.s }, { reliable: true }), () => true, ['t', p]);
      }
    for (const key of this.leftOut.keys()) if (!seen.has(key)) this.leftOut.delete(key);
    if (this.deposed?.term === this.term) this.leftOut.clear();
  }

  /**
   * The places in its leader's last tick against those this member sees: false if more than half of
   * the players it sees are not where the leader says anybody is, or more than half of those the
   * leader gives are nowhere it saw anybody in the last seconds (messages take their time, and
   * players move). Said to the others while it goes on; most of the committee saying so at once,
   * the leader is replaced.
   */
  private nearCheck(now: number): void {
    this.nearAt = now;
    const seen = this.nearNow(), told = this.told;
    this.nearSeen.push(seen);
    if (this.nearSeen.length > 5) this.nearSeen.shift();
    if (this.list.length < 3 || !told || !this.awake || this.late || now - this.nearFaultAt < NEAR_FAULT_MS) return void (this.falseFrom = undefined);
    const all = [...seen, ...told], span = (k: 'x' | 'y') => (all.length ? Math.max(...all.map((p) => p[k])) - Math.min(...all.map((p) => p[k])) : 0);
    const far = (p: Position, of: readonly Position[]) => of.reduce((d, q) => Math.min(d, Math.hypot(p.x - q.x, p.y - q.y)), Infinity);
    const first = this.nearSeen[0]!, moved = seen.reduce((d, p) => (first.length ? Math.max(d, far(p, first)) : d), 0);
    const slack = (this.o.nearSlack ?? 1) + Math.hypot(span('x'), span('y')) / 4 + moved, lately = this.nearSeen.flat();
    const missing = seen.filter((p) => far(p, told) > slack).length, extra = told.filter((p) => far(p, lately) > slack).length;
    if (2 * missing <= seen.length && 2 * extra <= told.length) return void (this.falseFrom = undefined);
    this.falseFrom ??= now;
    if (now - this.falseFrom < NEAR_FALSE_MS) return;
    this.placesSaid.set(this.o.me, now);
    for (const m of this.list) if (m !== this.o.me && m !== this.leaderId) this.send(m, { k: 'd', term: this.term, np: 1 });
    let n = 0;
    for (const [m, at] of this.placesSaid) if (now - at > NEAR_SAID_MS) this.placesSaid.delete(m);
    else if (this.list.includes(m) && m !== this.leaderId) n++;
    if (n < this.needed()) return;
    this.nearFaultAt = now;
    this.depose('places', this.n, now);
  }

  /** Whether only a leader found lying vouched for an action: the one it could not show, or another nobody has evidence of. */
  private madeUpAction(a: Action<A>, f: { term: number; key?: string }): boolean {
    const key = `${a.by}|${a.id}`;
    return key === f.key || this.unproven.get(key)?.term === f.term;
  }
  private madeUp(tk: Tick<A> | undefined, f: { term: number; key?: string; p?: string; v?: number }): boolean {
    return !!tk && (tk.acts.some((a) => this.madeUpAction(a, f)) || tk.tot.some(([p, v]) => p === f.p && v >= (f.v ?? Infinity)));
  }

  /**
   * At a new leader: what the one before made up (an action or a total nobody signed) taken back:
   * the ticks since it, run again without it and without anything else only that leader vouched for.
   * True if it was still here to undo.
   */
  private undoForged(): boolean {
    const f = this.forged;
    this.forged = undefined;
    if (!f) return false;
    const i = this.undoLog.findIndex((x) => this.madeUp(this.ran.get(x.n), f));
    if (i < 0) return false;
    const back = this.undoLog.slice(i), ticks = back.map((x) => this.ran.get(x.n));
    // (Not across the tick it woke at, nor past what is still kept.)
    if (back.some((x) => x.wk) || ticks.some((tk) => !tk)) return false;
    for (const x of [...back].reverse()) {
      this.st = x.s;
      this.totalsHash = x.th;
      this.runsHash = x.rh;
      this.acted = x.acted;
      for (const [id, v] of x.tot) if (v === undefined) this.counted.delete(id);
      else this.counted.set(id, v);
      for (const [id, r] of x.runs) if (r === undefined) this.runs.delete(id);
      else this.runs.set(id, r);
    }
    const from = back[0]!.n;
    this.undoLog = this.undoLog.slice(0, i);
    this.gifts = this.gifts.filter((x) => x.n < from);
    this.dueGifts = this.dueGifts.filter((x) => x.n < from);
    for (const [k, x] of this.tried) if (x.n >= from) this.tried.delete(k);
    this.adopting = true;
    for (const tk of ticks as Tick<A>[]) {
      const real = { ...tk, acts: tk.acts.filter((a) => !this.madeUpAction(a, f)), tot: tk.tot.filter(([p, v]) => p !== f.p || v < (f.v ?? Infinity)) };
      const ran = this.run(this.st, real);
      this.n = tk.n - 1;
      this.advance(ran, { ...real, h: this.hashOf(ran) }, false);
    }
    this.adopting = false;
    this.unproven.clear();
    // What a player really did meanwhile and was dropped, taken for run already (made up under a later number of its own).
    for (const a of this.evidence.since(back[0]!.at - PROOF_WAIT_MS)) this.take(a);
    return true;
  }

  /**
   * One more member got this (`term|tick|before|theirs|leader's`), or could not have the signature
   * of a total the leader counted (`term|t|player|total`) or of an action it ran (`term|a|player|id`),
   * or has something it never runs (`term|l|…`). Most of the committee, this one among them, saying
   * the same: the leader lied.
   */
  private dispute(key: string, who: string, now: number, engine?: string): void {
    let set = this.disputes.get(key);
    if (!set) {
      if (this.disputes.size >= 64) this.disputes.delete(this.disputes.keys().next().value!);
      this.disputes.set(key, (set = new Map()));
    }
    set.set(who, engine);
    const parts = key.split('|');
    const kind = parts[1]!, seen: Fault = kind === 't' ? 'total' : kind === 'a' ? 'action' : kind === 'l' ? 'left out' : 'hash';
    const t = Number(parts[0]), n = seen === 'hash' ? Number(kind) : this.n;
    const liar = this.leaderId;
    if (t !== this.term || !liar || liar === this.o.me || !set.has(this.o.me) || set.size < this.needed()) return;
    // Fewer members than it wants, for a moment (some went): one word against another. The next to come says who is right, if any does.
    if (set.size < neededOf(this.k()) && this.list.length < this.k() && now - this.wholeAt < ALONE_MS) return;
    // Another state from the same tick: it read an older copy of what the thing slept with, or its
    // engine is another than that of all who got it (a step with `Math.sin`, say); else it lied, or the step is not the same everywhere.
    const its = this.roster?.l === liar ? this.roster.e : undefined;
    const what: Fault = seen === 'total' || seen === 'action' ? (set.get(this.o.me) === NONE ? seen : 'silent') : seen !== 'hash' ? seen : this.staleAt === n ? 'stale' : its !== undefined && [...set.values()].every((e) => e !== undefined && e !== its) ? 'engine' : 'hash';
    this.depose(what, n, now, parts);
  }

  /** Not followed in this term, left out for a while, and gone: the members stand at once. */
  private depose(what: Fault, n: number, now: number, parts: readonly string[] = []): void {
    const t = this.term, liar = this.leaderId!;
    this.deposed = { term: t, leader: liar };
    this.falseFrom = this.told = undefined;
    this.placesSaid.clear();
    if (what === 'action') this.forged = { term: t, key: `${parts[2]}|${parts[3]}` };
    if (what === 'total') this.forged = { term: t, p: parts[2]!, v: Number(parts[3]) };
    if (this.forged) {
      // (What its ticks gave since then is not signed here.)
      const from = Math.min(...this.undoLog.filter((x) => this.madeUp(this.ran.get(x.n), this.forged!)).map((x) => x.n));
      this.gifts = this.gifts.filter((x) => x.n < from);
      this.dueGifts = this.dueGifts.filter((x) => x.n < from);
    }
    this.caught.set(liar, now + (what === 'stale' ? STALE_MS : what === 'places' ? NEAR_FAULT_MS : FAULT_MS));
    if (this.caught.size > 64) this.caught.delete(this.caught.keys().next().value!);
    this.doubt = undefined;
    this.heardAt = -Infinity;
    this.goneAt = now;
    this.o.onFault?.(liar, t, n, what);
  }

  private ask(leader: string, now: number, diverged = false): void {
    if (now - this.askedAt < 300 && !diverged) return;
    this.askedAt = now;
    this.send(leader, { k: 'g' });
  }

  private actionOf(v: Record<string, unknown>): Action<A> | null {
    const id = idOf(v.id), by = idOf(v.by), name = typeof v.name === 'string' && v.name.length <= 64 ? v.name : null, tick = intOf(v.tick);
    if (!id || !by || name === null || tick === null) return null;
    const at = typeof v.at === 'number' && Number.isFinite(v.at) ? v.at : undefined;
    return { id, by, name, data: v.data as A, tick, ...(at !== undefined ? { at } : {}), ...(v.attempt === true ? { attempt: true as const } : {}), ...(intOf(v.seen) !== null ? { seen: v.seen as number } : {}) };
  }

  private tickOf(raw: Record<string, unknown>, n: number): Tick<A> | null {
    if (!Array.isArray(raw.a) || raw.a.length > 256 || !Array.isArray(raw.p) || raw.p.length > 1024 || typeof raw.h !== 'number') return null;
    const tot: [string, number][] = [];
    if (raw.q !== undefined) {
      if (!Array.isArray(raw.q) || raw.q.length > MAX_TOTALS) return null;
      for (const x of raw.q) {
        const id = Array.isArray(x) ? idOf(x[0]) : null, v = Array.isArray(x) ? totalOf(x[1]) : null;
        if (!id || v === null) return null;
        tot.push([id, v]);
      }
    }
    const acts: Action<A>[] = [];
    for (const x of raw.a) {
      const a = isObj(x) ? this.actionOf(x) : null;
      if (!a) return null;
      acts.push(a);
    }
    const near = raw.p.filter((p): p is Position => isObj(p) && typeof p.x === 'number' && typeof p.y === 'number');
    const wk = raw.wk === 0 ? 0 : Array.isArray(raw.wk) && raw.wk.length === 2 && intOf(raw.wk[0]) !== null && typeof raw.wk[1] === 'number' && Number.isFinite(raw.wk[1]) ? ([raw.wk[0] as number, raw.wk[1]] as const) : undefined;
    return { n, acts, near, tot, h: raw.h, ...(wk !== undefined ? { wk } : {}) };
  }

  private listOf(v: unknown): string[] | null {
    if (!Array.isArray(v) || v.length === 0 || v.length > 16) return null;
    const ids = v.map(idOf);
    return ids.every((x): x is string => !!x) ? (ids as string[]) : null;
  }

  private ctx(tick: number, added: ReadonlyMap<string, number>, refused?: Set<Action<unknown>>): SharedContext {
    let rng: Rng | undefined;
    const match = this.o.match ?? 'world';
    return {
      tick,
      added,
      refuse: (a) => void (a?.attempt && refused?.add(a)),
      dt: this.tickMs() / 1000,
      owner: `shared/${this.o.id}`,
      random: () => (rng ??= new Rng(fnv1a(`${match}|shared/${this.o.id}|${tick}`))).float(),
      config: this.configAt(tick),
    };
  }

  /** The settings of a tick, by its time. */
  private configAt(tick: number): Readonly<Record<string, unknown>> {
    const c = this.o.config;
    return typeof c === 'function' ? c(this.t0 + tick * this.tickMs()) : c ?? NO_CONFIG;
  }

  /** What tells the settings of a tick from others (0: none). */
  private configSum(tick: number): number {
    const of = this.configAt(tick);
    if (this.configOf?.of !== of) this.configOf = { of, sum: Object.keys(of).length ? hashState(of) : 0 };
    return this.configOf.sum;
  }
}
