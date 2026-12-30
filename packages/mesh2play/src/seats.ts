// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Only players with a seat. Every player shows the others its seat, signed by the hub, when a link
 * opens and each time it is renewed; a message from anyone without a valid seat is ignored, so the
 * hub's limits and kicks hold even when a neighbour introduces someone. A kick (a revocation signed
 * by the hub) is passed on to everyone.
 */
import { verifyRevocation, verifySeat, type Revocation, type Seat } from '@mesh2play/hub';
import type { GameLinks } from './transport';

const SEAT = 'm2p.seat';
const WHO = 'm2p.who';
const REVOKE = 'm2p.revoke';
/** Out of the room: a link may stay open (two neighbours of the mesh), so it is said. */
const OUT = 'm2p.out';
/** Messages of a match a spectator may not send: states, actions on others or on an area, things leaving. */
const ACTS = new Set(['s', 'a', 'A', 'rm']);

/** A seated player as this screen knows it. */
export interface Seated {
  readonly account: string;
  readonly as: 'player' | 'spectator';
  readonly until: number;
  readonly at: number;
}

export interface SeatedLinksOptions {
  links: GameLinks;
  room: string;
  me: string;
  hubKey: string;
  /** This player's seat now (renewed every 20 s). */
  seat: () => Seat;
  /** The hub's time, ms (seats are checked against it). */
  now: () => number;
}

type Fn = (...a: never[]) => void;

/** A room's links that only carry messages to and from players with a valid seat. */
export class SeatedLinks {
  private readonly seated = new Map<string, Seated>();
  private readonly revoked = new Map<string, number>();
  private readonly asked = new Map<string, number>();
  /** Who came with a seat, and as what: kept once it leaves, as what it did last may still be on its way. */
  private readonly came = new Map<string, Seated['as']>();
  private readonly fns = {
    message: new Set<(from: string, msg: unknown) => void>(),
    join: new Set<(p: string) => void>(),
    leave: new Set<(p: string, why: 'left' | 'kicked') => void>(),
    revoked: new Set<(p: string) => void>(),
    out: new Set<(why: 'kicked' | 'elsewhere') => void>(),
  };
  private readonly offs: (() => void)[];

  constructor(private readonly o: SeatedLinksOptions) {
    this.offs = [
      o.links.onMessage((from, msg) => this.receive(from, msg)),
      o.links.onStatus((peer, status) => {
        if (status === 'open') this.show(peer);
        if (status === 'closed' && this.seated.delete(peer)) this.emit('leave', peer, 'left');
      }),
    ];
    for (const p of o.links.peers) this.show(p);
  }

  /** The players with a valid seat now, by key. */
  get players(): ReadonlyMap<string, Seated> {
    this.expire();
    return this.seated;
  }

  /** How a player is, or was, in the room: undefined for one that never showed a seat here, or was kicked. */
  as(player: string): Seated['as'] | undefined {
    return player === this.o.me ? this.o.seat().as : this.came.get(player);
  }

  /** To everyone seated (the match uses it). */
  broadcast(msg: unknown, options?: { reliable?: boolean; key?: string; urgent?: boolean }): number {
    let n = 0;
    for (const p of this.players.keys()) if (this.o.links.send(p, msg, options)) n++;
    return n;
  }

  /** To one seated player. */
  send(peer: string, msg: unknown, options?: { reliable?: boolean; key?: string; urgent?: boolean }): boolean {
    return this.players.has(peer) && this.o.links.send(peer, msg, options);
  }

  onMessage(fn: (from: string, msg: unknown) => void): () => void {
    this.fns.message.add(fn);
    return () => this.fns.message.delete(fn);
  }

  /**
   * A player shows a valid seat (`join`), goes or is kicked (`leave`); a kick of another player
   * arrived, whether or not it was still here (`revoked`); this player is out (`out`): kicked, or its
   * account entered on another device.
   */
  on(event: 'join' | 'revoked', fn: (player: string) => void): () => void;
  on(event: 'leave', fn: (player: string, why: 'left' | 'kicked') => void): () => void;
  on(event: 'out', fn: (why: 'kicked' | 'elsewhere') => void): () => void;
  on(event: 'join' | 'leave' | 'revoked' | 'out', fn: Fn): () => void {
    const set = this.fns[event] as Set<Fn>;
    set.add(fn);
    return () => set.delete(fn);
  }

  /** This player's seat was renewed: everyone gets the new one. */
  renewed(): void {
    for (const p of this.o.links.peers) this.show(p);
  }

  /** A kick from the hub (from the room view or the owner): applied here and passed on. */
  revoke(r: Revocation, pass = true): void {
    if (!verifyRevocation(this.o.hubKey, r, this.o.room)) return;
    if ((this.revoked.get(r.player) ?? -Infinity) >= r.before) return;
    this.revoked.set(r.player, r.before);
    this.came.delete(r.player);
    if (pass) this.o.links.broadcast({ t: REVOKE, r });
    if (r.player === this.o.me) {
      if (this.o.seat().at < r.before) this.emit('out', 'kicked');
      return;
    }
    const s = this.seated.get(r.player);
    if (s && s.at < r.before) {
      this.seated.delete(r.player);
      this.emit('leave', r.player, 'kicked');
    }
    this.emit('revoked', r.player);
  }

  /**
   * The players the hub said at `asked` are in the room: anyone seated here before then who is not
   * (it left, or its seat lapsed while its signal was gone) leaves at once. Someone who came in
   * after the hub answered is not in that answer and stays.
   */
  keep(accounts: ReadonlySet<string>, asked: number): void {
    for (const [p, s] of this.seated) {
      if (!accounts.has(s.account) && s.at < asked) this.drop(p);
    }
  }

  /** Tells everyone seated that this player is out of the room. */
  bye(): void {
    this.broadcast({ t: OUT }, { reliable: true });
  }

  close(): void {
    this.bye();
    for (const off of this.offs) off();
  }

  /** A player is out: its things go too. */
  private drop(player: string): void {
    if (!this.seated.delete(player)) return;
    this.emit('leave', player, 'left');
    this.emit('revoked', player);
  }

  private show(peer: string): void {
    this.o.links.send(peer, { t: SEAT, seat: this.o.seat() });
  }

  private receive(from: string, msg: unknown): void {
    if (from === this.o.me || !msg || typeof msg !== 'object') return;
    const m = msg as { t?: unknown; seat?: unknown; r?: unknown; o?: unknown };
    if (m.t === SEAT) return this.admit(from, m.seat);
    if (m.t === WHO) return this.show(from);
    if (m.t === REVOKE) return this.revoke(m.r as Revocation);
    if (m.t === OUT) return this.drop(from);
    const s = this.players.get(from);
    if (!s) {
      // Someone without a seat here yet (its seat may be on its way): ask, at most every 2 s.
      const t = this.o.now();
      if (t - (this.asked.get(from) ?? -Infinity) > 2000) {
        if (this.asked.size >= 256) this.asked.clear();
        this.asked.set(from, t);
        this.o.links.send(from, { t: WHO });
      }
      return;
    }
    if (s.as === 'spectator' && m.t === 'm2p.v' && ACTS.has(m.o as string)) return; // spectators watch
    for (const fn of this.fns.message) fn(from, msg);
  }

  private admit(from: string, seat: unknown): void {
    const now = this.o.now();
    if (!verifySeat(this.o.hubKey, seat, this.o.room, from, now)) return;
    if ((this.revoked.get(from) ?? -Infinity) >= seat.at) return;
    const known = this.seated.has(from);
    const prev = this.seated.get(from);
    if (prev && prev.at > seat.at) return; // an older seat arriving late
    // An account has one place, on the device where it entered last: this player's own, or another's.
    const mine = this.o.seat();
    if (seat.account === mine.account) return seat.at > mine.at ? this.emit('out', 'elsewhere') : undefined;
    for (const [p, s] of this.seated) {
      if (p === from || s.account !== seat.account) continue;
      if (s.at > seat.at) return;
      this.drop(p);
    }
    this.seated.set(from, { account: seat.account, as: seat.as, until: seat.until, at: seat.at });
    this.came.set(from, seat.as);
    if (!known) {
      this.show(from); // it may not know this player's seat yet
      this.emit('join', from);
    }
  }

  /** Seats not renewed in time (60 s of clock difference allowed) stop counting. */
  private expire(): void {
    const now = this.o.now();
    for (const [p, s] of this.seated) {
      if (s.until + 60_000 < now) {
        this.seated.delete(p);
        this.emit('leave', p, 'left');
      }
    }
  }

  private emit(event: 'join' | 'revoked', p: string): void;
  private emit(event: 'leave', p: string, why: 'left' | 'kicked'): void;
  private emit(event: 'out', why: 'kicked' | 'elsewhere'): void;
  private emit(event: 'join' | 'leave' | 'revoked' | 'out', ...a: unknown[]): void {
    for (const fn of [...(this.fns[event] as Set<Fn>)]) (fn as (...x: unknown[]) => void)(...a);
  }
}
