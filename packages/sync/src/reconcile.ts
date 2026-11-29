// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Client-side prediction with server reconciliation (state-sync games,
 * e.g. an MMO where the server is authoritative and sends state).
 *
 * The client applies its own inputs immediately. When the server answers
 * "here is your authoritative state, I processed up to input #N", the client
 * resets to it and re-applies the inputs the server has not seen yet.
 *
 * @example
 * ```ts
 * const me = new Reconciler({ x: 0, y: 0 }, (s, dir) => moveOneTile(s, dir));
 * const seq = me.predict(dir);              // move instantly on screen
 * net.send({ t: 'move', seq, dir });
 * // on server message:
 * me.reconcile(msg.state, msg.ackSeq);       // fixes any misprediction
 * draw(me.state);
 * ```
 */
export class Reconciler<S, I> {
  private pending: { seq: number; input: I }[] = [];
  private nextSeq = 0;
  /** Predicted state to render. */
  state: S;
  /** Number of corrections (state differed after reconciling). */
  corrections = 0;

  constructor(
    initial: S,
    /** Pure function: same rule the server uses. Must not mutate its arguments. */
    private readonly apply: (state: S, input: I) => S,
    private readonly equals: (a: S, b: S) => boolean = (a, b) => JSON.stringify(a) === JSON.stringify(b),
  ) {
    this.state = initial;
  }

  /** Applies an input locally and returns its sequence number (send it to the server). */
  predict(input: I): number {
    const seq = this.nextSeq++;
    this.pending.push({ seq, input });
    this.state = this.apply(this.state, input);
    return seq;
  }

  /** Resets to the authoritative state and replays inputs after `ackSeq`. */
  reconcile(serverState: S, ackSeq: number): S {
    this.pending = this.pending.filter((p) => p.seq > ackSeq);
    let s = serverState;
    for (const p of this.pending) s = this.apply(s, p.input);
    if (!this.equals(s, this.state)) this.corrections++;
    this.state = s;
    return s;
  }

  /** Inputs not yet acknowledged by the server. */
  get unacknowledged(): number {
    return this.pending.length;
  }
}
