// Mesh2Play — developed by Serot.Dev — MIT License
import type { RtcSignal, Signaler } from '../transport/webrtc';

/**
 * The signaller for `PeerLinks` when `Weave` may carry its signals: each signal goes through the
 * game's mesh when a player linked to both can pass it on (`Weave`'s `relay` option), else through
 * the hub's signaller it wraps. It hears both. Made before the links and handed to `Weave` after.
 *
 * @example
 * ```ts
 * const relay = new SignalRelay(hubSignals);
 * const links = new PeerLinks({ signaler: relay, me });
 * const weave = new Weave({ links, signaler: hubSignals, relay, me, sign });
 * ```
 */
export class SignalRelay implements Signaler {
  private readonly fns = new Set<(msg: unknown) => void>();
  private readonly off: () => void;
  private through: ((msg: RtcSignal) => boolean) | undefined;
  private heard: ((from: string) => void) | undefined;

  constructor(private readonly hub: Signaler) {
    this.off = hub.onMessage((m) => {
      // Told first: a signal through the hub is answered the same way, not held for the mesh.
      const x = m as Partial<RtcSignal> | null;
      if (x?.t === 'rtc' && x.ch === undefined && typeof x.from === 'string') this.heard?.(x.from);
      this.fns.forEach((fn) => fn(m));
    });
  }

  /**
   * Who takes signals first (`Weave` does): true when it took one, else it goes to the hub. `heard`:
   * a player's link signals came through the hub.
   */
  use(through: (msg: RtcSignal) => boolean, heard?: (from: string) => void): void {
    this.through = through;
    this.heard = heard;
  }

  send(msg: RtcSignal): void {
    if (!this.through?.(msg)) this.hub.send(msg);
  }

  /** A signal that came through the mesh, its sender checked. */
  deliver(msg: RtcSignal): void {
    this.fns.forEach((fn) => fn(msg));
  }

  onMessage(fn: (msg: unknown) => void): () => void {
    this.fns.add(fn);
    return () => this.fns.delete(fn);
  }

  /** Stops hearing the hub's signaller (it is not stopped: whoever made it stops it). */
  close(): void {
    this.off();
    this.fns.clear();
    this.through = undefined;
    this.heard = undefined;
  }
}
