// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Who leads a shared thing followed by a crowd, as one player knows it: the chain of its
 * committee's mandates, each checked against the one before (`checkMandate`). The thing's trees
 * take their root from it, so nobody follows a root that most of the committee before it did not
 * choose. A player that knows none takes the first right one it is shown. One that missed more
 * changes than it can be shown, and has not heard its root for `QUIET_MS`, takes a whole chain
 * that holds together, as a newcomer would: a player that hears its root is never moved off it.
 */
import type { TopicRoots } from '@mesh2play/mesh';
import { checkMandate, type Mandate } from '@mesh2play/verified';

/** Mandates kept (the newest last), and given to a player that missed some. */
const KEEP = 8;
/** Its root not heard for this long: a chain it cannot link to its own is taken as a newcomer takes one. */
const QUIET_MS = 10_000;

export class MandateRoots implements TopicRoots {
  private chain: Mandate[] = [];
  private readonly fns = new Set<() => void>();

  constructor(
    private readonly thing: string,
    private readonly verify?: (player: string, value: unknown, signature: string) => boolean,
    /** Milliseconds since the root it follows was last heard (what it publishes). */
    private readonly quiet: () => number = () => 0,
  ) {}

  get current(): { root: string; run: number; proof: Mandate } | undefined {
    const m = this.chain[this.chain.length - 1];
    return m && { root: m.l, run: m.term, proof: m };
  }

  /** Called when the root changes (the trees follow it). */
  onRoot(fn: () => void): () => void {
    this.fns.add(fn);
    return () => this.fns.delete(fn);
  }

  take(list: readonly unknown[]): 'root' | 'kept' | 'old' | 'gap' | 'bad' {
    const before = this.current;
    let out: 'kept' | 'old' | 'gap' | 'bad' = 'old';
    for (const m of list.slice(-KEEP)) {
      const head = this.chain[this.chain.length - 1];
      if (!m || typeof m !== 'object' || (m as Mandate).i !== this.thing) return 'bad';
      const next = m as Mandate;
      if (head && (next.term < head.term || (next.term === head.term && (next.l !== head.l || (next.r?.n ?? -1) <= (head.r?.n ?? -1))))) continue;
      if (!checkMandate(head, next, this.verify)) {
        // Newer by more than one term: the ones between may be missing (asked for); else false.
        out = head && next.term > head.term + 1 ? 'gap' : 'bad';
        if (out === 'bad') return out;
        continue;
      }
      if (head && next.term === head.term) this.chain[this.chain.length - 1] = next;
      else this.chain = [...this.chain, next].slice(-KEEP);
      out = 'kept';
    }
    // Far behind, and its root silent: a whole chain that holds together, as a newcomer would.
    if (out === 'gap' && this.quiet() >= QUIET_MS && this.holds(list)) {
      this.chain = (list as Mandate[]).slice(-KEEP);
      out = 'kept';
    }
    const now = this.current;
    if (now && (!before || now.root !== before.root || now.run !== before.run)) {
      for (const fn of [...this.fns]) fn();
      return 'root';
    }
    return out;
  }

  /** Its own committee's mandates (it is a member, and the committee chose): taken as they are, if they hold together. */
  reset(list: readonly Mandate[]): void {
    if (!this.holds(list)) return;
    const before = this.current;
    this.chain = list.slice(-KEEP);
    const now = this.current!;
    if (!before || now.root !== before.root || now.run !== before.run) for (const fn of [...this.fns]) fn();
  }

  private holds(list: readonly unknown[]): boolean {
    let prev: Mandate | undefined;
    for (const m of list.slice(-KEEP)) {
      if (!m || typeof m !== 'object' || (m as Mandate).i !== this.thing || !checkMandate(prev, m as Mandate, this.verify)) return false;
      prev = m as Mandate;
    }
    return !!prev;
  }

  since(run: number): readonly unknown[] {
    return this.chain.filter((m) => m.term > run);
  }

  heirs(): readonly string[] {
    const m = this.chain[this.chain.length - 1];
    return m ? (m.r?.m ?? m.m).filter((id) => id !== m.l) : [];
  }
}
