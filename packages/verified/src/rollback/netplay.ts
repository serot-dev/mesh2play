// Mesh2Play — developed by Serot.Dev — MIT License
import { hashState } from '@mesh2play/core';
import { RollbackSession, type RollbackSim, type RollbackStats } from './rollback';
import type { SendOptions } from '@mesh2play/weave';

/** What Netplay needs from the connections (PeerLinks fits). */
export interface NetplayLinks {
  broadcast(msg: unknown, opts?: SendOptions): number;
  onMessage(fn: (from: string, msg: unknown) => void): () => void;
}

/** Options for `Netplay`. */
export interface NetplayOptions<I> {
  links: NetplayLinks;
  /** This player's id (its key when using a hub). */
  me: string;
  /** Every player in the match, including `me`. */
  players: string[];
  /** Your deterministic game: snapshot / restore / step(inputs). */
  sim: RollbackSim<unknown, I>;
  /** Input when nothing is pressed. */
  emptyInput: I;
  /**
   * Checks an input that came from the network (e.g. `(v) => typeof v === 'number' && v >= 0 && v < 16`).
   * One that fails is ignored, as if it had not arrived. Without it, whatever a buggy or hostile peer
   * sent went straight into your `step` on every screen.
   */
  isInput?: (v: unknown) => v is I;
  /** Ticks of input delay (default 2: fewer rollbacks, ~33 ms at 60 Hz). */
  inputDelay?: number;
  /**
   * What to assume for a player whose input has not arrived yet (default: the same as their last
   * one). For movement, `() => emptyInput` ("they stopped") avoids a character running past the
   * point where its player let go and jumping back when the real input arrives; holding the last
   * input is better for steady actions (racing, a held button), and in between, repeat it for a few
   * ticks and then assume a stop: `(_p, last, ahead) => (ahead <= 6 ? last : emptyInput)`. `ahead`
   * is how many ticks after the player's last real input this one is. Only what is drawn while
   * waiting changes: a wrong guess is corrected when the real input arrives, so screens still end equal.
   */
  predict?: (player: string, last: I, ahead: number) => I;
  /** How many recent inputs ride in every fast packet, to survive packet loss (default 4). */
  redundancy?: number;
  /** Match id, so two matches over the same links never mix (default 'match'). */
  match?: string;
  /**
   * Frames (calls to `tick`) without hearing from a player before the others drop it
   * (default 180: 3 s at 60 Hz; 0 = never). Without it, one crashed player froze the match
   * for everyone, for good. A dropped player stands still (`emptyInput`) on every screen
   * from the same tick on; `onDrop` tells the game.
   */
  dropAfter?: number;
  /** Called on every remaining screen when a player is dropped, with the tick it left at. */
  onDrop?: (player: string, tick: number) => void;
  /**
   * The input a dropped player has from the tick it left on, on every screen (default
   * `emptyInput`: it stands still). Give it one of its own, which `isInput` refuses from the
   * network, and the game can tell who left: a race can stop waiting for a runner who is gone.
   */
  leftInput?: I;
  /**
   * Called once when it was **this** player who dropped out: the match went on without it. It
   * lost its connection (a tunnel) and dropped everyone else on its own, or its screen slept (a
   * locked phone, a hidden tab) and the others tell it they dropped it. Show "you were
   * disconnected" and rejoin (a new `Netplay`); this one stops sending.
   */
  onLeftBehind?: () => void;
  /** Clock in ms, to notice a screen that slept between two ticks (default `performance.now`). */
  now?: () => number;
  /**
   * Ticks a screen may run ahead of a peer's last input, guessing it, before it waits (default
   * 12, 0.2 s at 60 Hz). Longer rides out bigger network hiccups without a pause, for the price of
   * longer corrections. 0: nothing is guessed, each tick waits for everybody's inputs (strategy with
   * thousands of units: ticks of 100 ms, an `inputDelay` that covers the network, and no snapshots).
   */
  maxPrediction?: number;
  /**
   * Every this many ticks (default 60; 0 = never), peers compare a hash of the settled state.
   * They must match: if not, the simulation is not deterministic (`Math.random`, the clock,
   * floats that differ between machines, iteration order…) and the screens have drifted apart.
   */
  checkEvery?: number;
  /**
   * Called when a peer's settled state differs from ours at `tick`. The screens fix themselves:
   * the largest group of equal states is right, and the others take its state and roll forward.
   */
  onDesync?: (tick: number, player: string) => void;
  /** Called on a screen that drifted, once it has taken the others' state at `tick`. */
  onResync?: (tick: number) => void;
}

interface InputPacket<I> {
  t: 'm2p.np';
  m: string;
  i?: [number, I][];
  /** Vote to drop a silent player, with the last tick of its inputs the voter has. */
  drop?: string;
  last?: number;
  /** Asks player `of` to send its inputs again from tick `need` (they were lost). */
  need?: number;
  of?: string;
  /** Hash `h` of the settled state before tick `sync`. */
  sync?: number;
  h?: number;
  /** Resync: asks `of` for its state before tick `fix`; the answer carries it in `state`. */
  fix?: number;
  state?: unknown;
  /** "You are out of this match": to a dropped player who still sends. */
  gone?: string;
  /** The sender's screen has just slept (it is the one who fell behind, not us). */
  z?: 1;
  /** The sender's current tick (time sync). */
  k?: number;
  /** How many ticks the sender is ahead of each player, as it measures it (time sync). */
  a?: Record<string, number>;
  /** "I am leaving the match": the others drop the sender at once. */
  bye?: 1;
}

/** Whether a state from the network has this hash. */
function hashes(state: unknown, h: number): boolean {
  try {
    return hashState(state) === h;
  } catch {
    return false;
  }
}

/**
 * Online play that feels like local play. Write your game as a deterministic
 * `step(inputs)` function, call `tick(myInput)` 60 times a second, render
 * `sim` — Netplay sends inputs to the other players, predicts theirs, and
 * rolls back and re-simulates when a prediction was wrong (GGPO style).
 * Nobody waits for the network and every screen converges to the same state.
 *
 * @example
 * ```ts
 * const play = new Netplay({ links, me, players: [me, rival].sort(), sim: game, emptyInput: { dx: 0, dy: 0, fire: false } });
 * loop(() => { play.tick(readGamepad()); draw(game.state); });
 * ```
 */
export class Netplay<I> {
  readonly session: RollbackSession<unknown, I>;
  private readonly recent: [number, I][] = [];
  private readonly off: () => void;
  private readonly match: string;
  private frames = 0;
  private readonly heard = new Map<string, number>(); // player → frame we last heard from it
  private readonly mine = new Map<number, I>(); // my recent inputs, to send again if they were lost
  private readonly votes = new Map<string, Map<string, number>>(); // silent player → voter → its last tick
  private nextCheck = 0;
  private readonly rounds = new Map<number, Map<string, number>>(); // tick → player → hash of its settled state
  private readonly states = new Map<number, unknown>(); // my settled states at the last check ticks
  private fixing = -1; // the tick whose state I asked for
  private fixingFrom: string[] = []; // who has it: the one I asked first, then the next ones
  private fixingHash = 0; // and what it must hash to
  private readonly answered = new Set<string>(); // `${peer}|${tick}` state requests already answered
  private readonly resentAt = new Map<string, number>(); // peer → frame I last resent my inputs for it
  /** Players dropped from this match, with the tick they left at. */
  readonly dropped = new Map<string, number>();
  /** Players who told us we are out of the match. */
  private readonly droppedBy = new Set<string>();
  /** Frame I last told each dropped player it is out. */
  private readonly toldGone = new Map<string, number>();
  /** Until this frame, our packets say our screen has just slept (`z`). */
  private sleptUntil = 0;
  private lastTickAt: number | null = null;
  private readonly now: () => number;
  /** Each peer's latest tick as it said it (`k`). */
  private readonly theirTick = new Map<string, number>();
  /** How far ahead of us each peer measures itself (`a`). */
  private readonly theirLead = new Map<string, number>();
  /** Players whose link is known to be down (`suspect`), or who said goodbye, and since which frame: dropped sooner. */
  private readonly quick = new Map<string, number>();
  /** Players who said goodbye: what still arrives from them (late fast packets) is ignored. */
  private readonly byes = new Set<string>();
  /** Others' votes to drop a player this screen still hears: kept until it falls silent here too. */
  private readonly early = new Map<string, Map<string, number>>();

  constructor(private readonly o: NetplayOptions<I>) {
    this.match = o.match ?? 'match';
    this.now = o.now ?? (() => (globalThis.performance ?? Date).now());
    this.session = new RollbackSession(o.sim, {
      players: [...o.players].sort(),
      local: o.me,
      emptyInput: o.emptyInput,
      inputDelay: o.inputDelay ?? 2,
      ...(o.maxPrediction !== undefined ? { maxPrediction: o.maxPrediction } : {}),
      ...(o.predict ? { predict: o.predict } : {}),
      // Inputs are kept long enough to roll forward from a resync (a few desync checks back).
      history: Math.max(48, 4 * (o.checkEvery ?? 60)),
      snapshotEvery: o.checkEvery ?? 60,
    });
    // (The first `inputDelay` ticks are empty for everybody: RollbackSession records them itself.)
    this.off = o.links.onMessage((from, msg) => {
      const p = msg as InputPacket<I>;
      if (p?.t !== 'm2p.np' || p.m !== this.match || from === o.me || !o.players.includes(from)) return;
      if (this.dropped.has(from)) {
        // Everyone else dropped here, and one of them is still playing: we are the ones who left.
        // With two players each one drops the other, and both would think they were left behind
        // and stop: the lower id goes on, the other rejoins. A player whose screen slept says so
        // (`z`): then it is the one who left, whatever its id.
        const alone = o.players.every((q) => q === o.me || this.dropped.has(q));
        const twoAndLower = o.players.length === 2 && o.me < from;
        if (!this.leftBehind && alone && !twoAndLower && !p.z) {
          this.leftBehind = true;
          o.onLeftBehind?.();
        } else if (!this.leftBehind && (this.toldGone.get(from) ?? -Infinity) <= this.frames - 30) {
          // It still plays on its own, frozen where it left: a screen that slept (a locked phone, a
          // hidden tab) went on hearing us and never dropped us. Tell it, twice a second at most.
          this.toldGone.set(from, this.frames);
          o.links.broadcast({ t: 'm2p.np', m: this.match, gone: from }, { reliable: true });
        }
        return;
      }
      if (this.byes.has(from)) return;
      if (p.bye === 1) {
        // Leaving on purpose (the menu, a closed page): after its last input, by the reliable lane.
        // Nobody waits seconds for a silence that is certain: the vote starts now.
        this.byes.add(from);
        this.quick.set(from, this.frames);
        this.heard.set(from, -Infinity);
        return this.vote(o.me, from, 0);
      }
      this.heard.set(from, this.frames);
      // Still heard half a second after it was suspected (not what was already on its way): it is fine.
      if ((this.quick.get(from) ?? Infinity) < this.frames - 30) this.quick.delete(from);
      if (Number.isSafeInteger(p.k)) this.theirTick.set(from, p.k!);
      if (p.a && typeof p.a === 'object' && Number.isFinite(p.a[o.me])) this.theirLead.set(from, Math.max(-600, Math.min(600, p.a[o.me]!)));
      if (p.gone === o.me) return this.goneFrom(from);
      if (typeof p.drop === 'string' && Number.isSafeInteger(p.last)) return this.vote(from, p.drop, p.last!);
      if (p.of === o.me && Number.isSafeInteger(p.need)) return this.resend(from, p.need!);
      if (Number.isSafeInteger(p.sync) && typeof p.h === 'number') return this.compare(from, p.sync!, p.h);
      if (Number.isSafeInteger(p.fix) && typeof p.of === 'string') return this.fix(from, p);
      if (!Array.isArray(p.i)) return;
      const now = this.session.tick;
      for (const entry of p.i.slice(0, 64)) {
        // A peer cannot make us store inputs far in the future or rewrite ancient history.
        if (Array.isArray(entry) && Number.isSafeInteger(entry[0]) && entry[0] >= now - 120 && entry[0] <= now + 120 && (!o.isInput || o.isInput(entry[1]))) {
          this.session.addRemoteInput(from, entry[0], entry[1]);
        }
      }
    });
  }

  /** Current simulation tick. */
  get currentTick(): number {
    return this.session.tick;
  }

  get stats(): RollbackStats {
    return this.session.stats;
  }

  /**
   * Feeds this frame's local input, sends it, and advances one tick.
   * @returns false if it had to wait for a slow peer (the frame is skipped).
   */
  tick(input: I): boolean {
    if (this.leftBehind) return false; // the match went on without us: rejoin with a new Netplay
    this.frames++;
    // More than a second since the last tick: this screen slept (a locked phone, a hidden tab).
    // For a while our packets say so, so the others know it was us who fell behind.
    const t = this.now();
    if (this.lastTickAt !== null && t - this.lastTickAt > 1000) this.sleptUntil = this.frames + 120;
    this.lastTickAt = t;
    const z = this.frames < this.sleptUntil ? { z: 1 as const } : {};
    if ((this.o.dropAfter ?? 180) > 0) {
      for (const p of this.o.players) {
        if (p === this.o.me || this.dropped.has(p) || this.votes.get(p)?.has(this.o.me)) continue;
        if (this.frames - (this.heard.get(p) ?? 0) > this.silence(p)) this.vote(this.o.me, p, 0);
      }
    }
    const sent = this.session.addLocalInput(input);
    this.mine.set(sent.tick, sent.input);
    this.mine.delete(sent.tick - 240);
    this.recent.push([sent.tick, sent.input]);
    if (this.recent.length > (this.o.redundancy ?? 4)) this.recent.shift();
    const k = this.session.tick;
    const fast: InputPacket<I> = { t: 'm2p.np', m: this.match, i: [...this.recent], k, ...z };
    this.o.links.broadcast(fast, { reliable: false, urgent: true, key: `m2p.np:${this.match}` }); // low latency, redundant against loss
    // Every 20 ticks, how far ahead of each player this screen is, for their time sync.
    const a = this.frames % 20 === 0 ? { a: Object.fromEntries([...this.theirTick].map(([p, t]) => [p, k - t])) } : {};
    this.o.links.broadcast({ t: 'm2p.np', m: this.match, i: [[sent.tick, sent.input]], k, ...a, ...z }, { reliable: true }); // guaranteed delivery
    const moved = this.session.advance();
    this.check();
    // Stalled on someone's inputs: they were lost (a reconnect drops what was in flight), and
    // the fast packets only repeat the last few. Ask for them again, a few times a second.
    if (!moved && this.frames % 10 === 0) {
      for (const p of this.o.players) {
        const k = this.session.knownUntil(p);
        if (p !== this.o.me && !this.dropped.has(p) && k < this.session.tick) this.o.links.broadcast({ t: 'm2p.np', m: this.match, need: k + 1, of: p }, { reliable: true });
      }
    }
    return moved;
  }

  /**
   * How many ticks this screen runs ahead of the slowest player still in the match (time sync).
   * Each side measures the other's last tick as it arrives, network delay included; half the
   * difference of the two measures cancels the delay. A screen 2 or more ahead should run a tick
   * less now and then: otherwise it keeps reaching the end of what it may guess and waits, and
   * the game stutters.
   */
  get advantage(): number {
    let most = 0;
    const k = this.session.tick;
    for (const [p, t] of this.theirTick) {
      if (this.dropped.has(p)) continue;
      const theirs = this.theirLead.get(p);
      if (theirs === undefined) continue;
      most = Math.max(most, (k - t - theirs) / 2);
    }
    return most;
  }

  /**
   * The link with `player` is known to be down (the game saw it close): if it goes silent, it is
   * voted out after a second instead of `dropAfter`. Hearing from it again clears this.
   */
  suspect(player: string): void {
    if (player !== this.o.me && this.o.players.includes(player) && !this.quick.has(player)) this.quick.set(player, this.frames);
  }

  /**
   * Leaves the match on purpose (the menu, closing the page): tells the others, who drop this
   * player at once at the same tick, instead of waiting `dropAfter` for its silence. Then disposes.
   */
  leave(): void {
    if (!this.leftBehind) this.o.links.broadcast({ t: 'm2p.np', m: this.match, bye: 1 }, { reliable: true });
    this.dispose();
  }

  /** Frames of silence before a player is voted out: `dropAfter`, or a second for one known gone. */
  private silence(p: string): number {
    const after = this.o.dropAfter ?? 180;
    return this.quick.has(p) ? Math.min(60, after) : after;
  }

  /**
   * A player told us we are out of the match. We leave once every player still in it for us
   * (not dropped, heard lately) has said so: one player alone cannot push someone out.
   */
  private goneFrom(from: string): void {
    if (this.leftBehind) return;
    this.droppedBy.add(from);
    const after = this.o.dropAfter ?? 180;
    const live = this.o.players.filter((q) => q !== this.o.me && !this.dropped.has(q) && this.frames - (this.heard.get(q) ?? this.frames) <= after); // never heard yet: still in
    if (live.every((q) => this.droppedBy.has(q))) {
      this.leftBehind = true;
      this.o.onLeftBehind?.();
    }
  }

  /** Hashes the settled state every `checkEvery` ticks and shares it. */
  private check(): void {
    const every = this.o.checkEvery ?? 60;
    if (every <= 0) return;
    if (this.nextCheck === 0) this.nextCheck = every;
    while (this.nextCheck < this.session.tick && this.nextCheck <= this.session.confirmedTick + 1) {
      const t = this.nextCheck;
      this.nextCheck += every;
      const state = this.session.settledState(t);
      if (state === undefined) continue; // no longer kept: skip this one
      const h = hashState(state);
      this.states.set(t, state); // kept for a peer that drifted and asks for it
      for (const old of this.states.keys()) if (old < t - every * 2) this.states.delete(old);
      this.o.links.broadcast({ t: 'm2p.np', m: this.match, sync: t, h }, { reliable: true });
      this.compare(this.o.me, t, h);
    }
  }

  /**
   * Collects every player's hash for a tick. Once all are in, the largest group of equal hashes
   * is right (a tie goes to the group with the lowest player id); a screen outside it asks the
   * lowest id of that group for its state at that tick and rolls forward from it.
   */
  private compare(player: string, tick: number, h: number): void {
    const every = this.o.checkEvery ?? 60;
    // Around now only, and those left behind (a player that went never said its hash) forgotten:
    // a peer that filled this with other ticks stopped the checks for good.
    if (every <= 0 || tick % every !== 0 || Math.abs(tick - this.nextCheck) > every * 4) return;
    for (const old of this.rounds.keys()) if (old < this.nextCheck - every * 4) this.rounds.delete(old);
    const round = this.rounds.get(tick) ?? new Map<string, number>();
    round.set(player, h);
    this.rounds.set(tick, round);
    const active = this.o.players.filter((p) => !this.dropped.has(p));
    if (!active.every((p) => round.has(p))) return;
    this.rounds.delete(tick);
    const groups = new Map<number, string[]>();
    for (const p of [...active].sort()) groups.set(round.get(p)!, [...(groups.get(round.get(p)!) ?? []), p]);
    const best = [...groups.values()].sort((a, b) => b.length - a.length || (a[0]! < b[0]! ? -1 : 1))[0]!;
    const mine = round.get(this.o.me)!;
    for (const p of active) if (p !== this.o.me && round.get(p) !== mine) this.o.onDesync?.(tick, p);
    if (!best.includes(this.o.me)) {
      this.fixing = tick;
      this.fixingFrom = best;
      this.fixingHash = round.get(best[0]!)!;
      this.askState();
    }
  }

  /** Asks the next of those that have it for the state I need. */
  private askState(): void {
    if (this.fixingFrom.length) this.o.links.broadcast({ t: 'm2p.np', m: this.match, fix: this.fixing, of: this.fixingFrom[0]! }, { reliable: true });
  }

  /** A drifted peer asked for my state at `tick`; or the state I asked for arrived. */
  private fix(from: string, p: InputPacket<I>): void {
    if (p.of === this.o.me && p.state === undefined) {
      // Once per peer and tick: a peer asking again and again cannot make me send my state in a loop.
      const k = `${from}|${p.fix}`;
      const s = this.states.get(p.fix!);
      if (s === undefined || this.answered.has(k)) return;
      if (this.answered.size > 256) this.answered.clear();
      this.answered.add(k);
      this.o.links.broadcast({ t: 'm2p.np', m: this.match, fix: p.fix, of: from, state: s }, { reliable: true });
      return;
    }
    // Only the state I asked for, from the peer I asked: nobody else can hand me a state.
    if (p.of !== this.o.me || p.state === undefined || p.fix !== this.fixing || from !== this.fixingFrom[0]) return;
    // And only the one the largest group has: one that hands over another is passed by.
    if (!hashes(p.state, this.fixingHash)) {
      this.fixingFrom = this.fixingFrom.slice(1);
      return this.askState();
    }
    this.fixing = -1;
    if (this.session.resync(p.fix, structuredClone(p.state))) this.o.onResync?.(p.fix);
  }

  /** Sends my inputs again from `from` (as far back as I keep them), in packets of 64; at most every 10 frames per peer. */
  private resend(peer: string, from: number): void {
    if (this.frames - (this.resentAt.get(peer) ?? -Infinity) < 10) return;
    this.resentAt.set(peer, this.frames);
    const all = [...this.mine].filter(([t]) => t >= from).sort((x, y) => x[0] - y[0]);
    for (let i = 0; i < all.length; i += 64) this.o.links.broadcast({ t: 'm2p.np', m: this.match, i: all.slice(i, i + 64) }, { reliable: true });
  }

  /**
   * A vote to drop `player`, from `voter` (or from us). Everyone who hears a vote votes too, with
   * the last tick of the player's inputs it has. Once every player still in the match (not
   * dropped, not being voted out) has voted, the player leaves at the lowest of those ticks + 1:
   * the same tick on every screen, and every screen already has its inputs before that.
   */
  private vote(voter: string, player: string, last: number): void {
    if (!this.o.players.includes(player) || player === this.o.me || this.dropped.has(player)) return;
    // Only for a player that is silent here too: one peer alone cannot kick someone who plays.
    // Another's vote that comes first (it heard the goodbye or the silence sooner) is kept for then:
    // nobody sends it again, and without it the drop would wait forever.
    if (this.frames - (this.heard.get(player) ?? 0) < this.silence(player) / 2) {
      if (voter !== this.o.me) {
        const e = this.early.get(player) ?? new Map<string, number>();
        this.early.set(player, e.set(voter, last));
      }
      return;
    }
    const v = this.votes.get(player) ?? new Map<string, number>(this.early.get(player));
    this.early.delete(player);
    this.votes.set(player, v);
    if (!v.has(this.o.me)) {
      const mine = this.session.knownUntil(player);
      v.set(this.o.me, mine);
      this.o.links.broadcast({ t: 'm2p.np', m: this.match, drop: player, last: mine }, { reliable: true });
    }
    if (!v.has(voter)) v.set(voter, last);
    // Decide every pending drop whose voters are all in.
    for (const [p, pv] of this.votes) {
      const voters = this.o.players.filter((q) => q !== p && !this.dropped.has(q) && !this.votes.has(q));
      if (!voters.every((q) => pv.has(q))) continue;
      const at = Math.min(...voters.map((q) => pv.get(q)!)) + 1;
      this.votes.delete(p);
      this.dropped.set(p, at);
      this.session.retire(p, at, this.o.leftInput ?? this.o.emptyInput);
      this.o.onDrop?.(p, at);
    }
  }

  /** True once this player found out the match went on without it (`onLeftBehind`). */
  leftBehind = false;

  dispose(): void {
    this.off();
  }
}
