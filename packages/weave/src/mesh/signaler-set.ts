// Mesh2Play — developed by Serot.Dev — MIT License
import type { RtcSignal, Signaler } from '../transport/webrtc';

/**
 * Several signalling rooms as one signaller, for a player that is in more than one (its game room
 * and the game's mesh): each signal goes to the room where its addressee was last seen (in a
 * presence list or sending a signal), else to the `fallback` room (default: the first added). One
 * `PeerLinks` on top keeps a single link per player, however it was met.
 *
 * @example
 * ```ts
 * const signals = new SignalerSet({ fallback: 'mesh' });
 * signals.add('room', roomSignaler);
 * signals.add('mesh', meshSignaler);
 * signals.saw('room', await roomSignaler.start());
 * const links = new PeerLinks({ signaler: signals, me });
 * ```
 */
export class SignalerSet implements Signaler {
  private readonly rooms = new Map<string, Signaler>();
  private readonly where = new Map<string, string>();
  private readonly fns = new Set<(msg: unknown) => void>();
  private readonly offs = new Map<string, () => void>();

  /**
   * `fallback`: the room for players seen nowhere yet (default: the first room added). `prefer`: a
   * room that keeps a player once seen there (a player of the game room met on the mesh too is
   * still signalled in the game room).
   */
  constructor(private readonly o: { fallback?: string; prefer?: string } = {}) {}

  private see(peer: string, name: string): void {
    if (this.o.prefer !== undefined && name !== this.o.prefer && this.where.get(peer) === this.o.prefer) return;
    this.where.set(peer, name);
  }

  /** Adds a room (`name` is this set's own label for it; a room already under that name is replaced). */
  add(name: string, signaler: Signaler): void {
    this.remove(name);
    this.rooms.set(name, signaler);
    this.offs.set(
      name,
      signaler.onMessage((m) => {
        const from = (m as { from?: unknown } | null)?.from;
        if (typeof from === 'string') this.see(from, name);
        this.fns.forEach((fn) => fn(m));
      }),
    );
  }

  /** Stops using a room (left it): signals go to the others; the room itself is not stopped. */
  remove(name: string): void {
    this.offs.get(name)?.();
    this.offs.delete(name);
    this.rooms.delete(name);
    for (const [peer, where] of [...this.where]) if (where === name) this.where.delete(peer);
  }

  /** These players are in room `name` (its presence list): signals to them go there. */
  saw(name: string, peers: Iterable<string>): void {
    if (!this.rooms.has(name)) return;
    for (const p of peers) this.see(p, name);
  }

  /** The room a signal to `peer` goes to (its label). */
  roomOf(peer: string): string | undefined {
    const known = this.where.get(peer);
    if (known !== undefined && this.rooms.has(known)) return known;
    return this.o.fallback !== undefined && this.rooms.has(this.o.fallback) ? this.o.fallback : this.rooms.keys().next().value;
  }

  send(msg: RtcSignal): void {
    const name = this.roomOf(msg.to);
    if (name !== undefined) this.rooms.get(name)!.send(msg);
  }

  onMessage(fn: (msg: unknown) => void): () => void {
    this.fns.add(fn);
    return () => this.fns.delete(fn);
  }

  /** Stops listening to the rooms (they are not stopped: whoever added them stops them). */
  close(): void {
    this.offs.forEach((off) => off());
    this.offs.clear();
    this.fns.clear();
  }
}
