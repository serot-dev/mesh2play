// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Who leads a shared thing followed by a crowd, as one player knows it: the chain of its
 * committee's mandates, each checked against the one before (`checkMandate`). The thing's trees
 * take their root from it, so nobody follows a root that most of the committee before it did not
 * choose. A player that knows none takes the first right one it is shown. One that missed more
 * changes than it can be shown, and has not heard its root for `QUIET_MS`, takes a whole chain
 * that holds together (of a later term, or of another leader of the same one), as a newcomer
 * would: a player that hears its root is never moved off it.
 * A mandate of another committee, better than its own (`onRival`), is for its leader to judge.
 * The thing's two trees have their own roots (`tree`): its leader of one, its substitute of the
 * other, as the leader signed it in its committee (`treeRoots`).
 */
import type { TopicRoots } from '@mesh2play/weave';
import { checkMandate, handedOver, joinHandovers, treeRoots, type Handover, type Mandate } from '@mesh2play/verified';

/** Mandates kept (the newest last), and given to a player that missed some. */
const KEEP = 8;
/** Its root not heard for this long: a chain it cannot link to its own is taken as a newcomer takes one. */
const QUIET_MS = 10_000;
/** A mandate with what others that gave way signed too. */
const shownWith = (m: Mandate, ...more: (readonly Handover[] | undefined)[]): Mandate => {
  const g = joinHandovers(...more, m.g);
  return g.length ? { ...m, g } : m;
};
/** The same rival told of once in this long at most. */
const RIVAL_MS = 3000;

export class MandateRoots implements TopicRoots {
  private chain: Mandate[] = [];
  private readonly fns = new Set<() => void>();
  private readonly rivalFns = new Set<(m: Mandate) => void>();
  private readonly rivals = new Map<string, number>();
  /** This player led, and gave way to another committee's leader: what it signed, shown with that one's mandate. */
  private gave: Handover | undefined;

  constructor(
    private readonly thing: string,
    private readonly verify?: (player: string, value: unknown, signature: string) => boolean,
    /** Milliseconds since the root it follows was last heard (what it publishes). */
    private readonly quiet: () => number = () => 0,
    private readonly now: () => number = () => Date.now(),
    /** Its root not heard for this long: a whole chain that holds together is taken (default 10 s). */
    private readonly quietMs = QUIET_MS,
  ) {}

  /** Who leads now (the root of its tree), its term, and its mandate. */
  get current(): { root: string; run: number; proof: Mandate } | undefined {
    const m = this.chain[this.chain.length - 1];
    return m && { root: m.l, run: m.term, proof: m };
  }

  /** The roots of one of the thing's two trees, for that tree (`DualTopic` with `treeRoots`). */
  tree(i: 0 | 1): TopicRoots {
    const chain = () => this.chain;
    return {
      get current() {
        const m = chain()[chain().length - 1];
        return m && { root: treeRoots(m)[i], run: m.term, proof: m };
      },
      take: (list) => this.take(list),
      since: (run) => this.since(run),
      heirs: () => this.heirsOf(i),
    };
  }

  /**
   * Who takes over a tree if its root goes: of the leader's, its members (the substitute first); of
   * the substitute's, the members that would be the substitute next, then the leader.
   */
  private heirsOf(i: 0 | 1): readonly string[] {
    const m = this.chain[this.chain.length - 1];
    if (!m) return [];
    const all = m.r?.m ?? m.m;
    const root = treeRoots(m)[i];
    return root === m.l ? all.filter((id) => id !== m.l) : [...all.filter((id) => id !== m.l && id !== root), m.l];
  }

  /** What tells the trees their roots changed: the leader, its term, or the substitute. */
  private key(): string {
    const m = this.chain[this.chain.length - 1];
    return m ? `${m.term}|${treeRoots(m).join('|')}` : '';
  }

  /**
   * This player, leading, gave way to another committee's leader (`Committee.onGiveWay`): that
   * leader's mandate is followed when it comes, by any way, with what this one signed, so those
   * following this one follow that one too.
   */
  gaveWay(h: Handover): void {
    this.gave = h;
    const head = this.chain[this.chain.length - 1];
    if (head && head.term === h.to && head.l === h.l) this.chain[this.chain.length - 1] = { ...head, g: joinHandovers(head.g, [h]) };
  }

  /** Called when the root changes (the trees follow it). */
  onRoot(fn: () => void): () => void {
    this.fns.add(fn);
    return () => this.fns.delete(fn);
  }

  /**
   * A mandate that does not follow from this player's own, from a leader other than its own, with a
   * higher term (or the same and a lower id), signed by most of its committee: another committee for
   * the same thing (two that started apart), or a change this player missed. Its leader decides
   * (`Committee.met`); the same one is told of once in a few seconds.
   */
  onRival(fn: (m: Mandate) => void): () => void {
    this.rivalFns.add(fn);
    return () => this.rivalFns.delete(fn);
  }

  take(list: readonly unknown[]): 'root' | 'kept' | 'old' | 'gap' | 'bad' {
    const out = this.taken(list);
    if (out !== 'root' && out !== 'kept') this.rival(list);
    return out;
  }

  private rival(list: readonly unknown[]): void {
    const head = this.chain[this.chain.length - 1];
    const m = list[list.length - 1] as Mandate | undefined;
    if (!head || !m || typeof m !== 'object' || m.i !== this.thing || m.l === head.l || !(m.term > head.term || (m.term === head.term && m.l < head.l))) return;
    const key = `${m.term}|${m.l}`, now = this.now();
    if (now - (this.rivals.get(key) ?? -Infinity) < RIVAL_MS || !checkMandate(undefined, m, this.verify)) return;
    this.rivals.set(key, now);
    if (this.rivals.size > 64) this.rivals.delete(this.rivals.keys().next().value!);
    for (const fn of [...this.rivalFns]) fn(m);
  }

  private taken(list: readonly unknown[]): 'root' | 'kept' | 'old' | 'gap' | 'bad' {
    const before = this.key();
    let out: 'kept' | 'old' | 'gap' | 'bad' = 'old';
    for (const m of list.slice(-KEEP)) {
      const head = this.chain[this.chain.length - 1];
      if (!m || typeof m !== 'object' || (m as Mandate).i !== this.thing) return 'bad';
      const next = m as Mandate;
      // The leader it follows gave way to another committee's (they met): that one, whatever its term.
      if (head && next.l !== head.l && next.g && handedOver(head, next, this.verify)) {
        this.chain = [shownWith(next, head.g)];
        out = 'kept';
        continue;
      }
      if (head && (next.term < head.term || (next.term === head.term && (next.l !== head.l || (next.r?.n ?? -1) <= (head.r?.n ?? -1))))) continue;
      // The one this player gave way to: followed, with what it signed.
      const g = this.gave;
      if (g && head && head.l === g.from && next.term === g.to && next.l === g.l && !checkMandate(head, next, this.verify)) {
        const shown = shownWith(next, head.g, [g]);
        if (handedOver(head, shown, this.verify)) {
          this.chain = [shown];
          this.gave = undefined;
          out = 'kept';
          continue;
        }
      }
      if (!checkMandate(head, next, this.verify)) {
        // Newer by more than one term: the ones between may be missing (asked for); else false.
        out = head && next.term > head.term + 1 ? 'gap' : 'bad';
        // (Unless its root has been silent long: then a chain that holds together, below.)
        if (out === 'bad' && this.quiet() < this.quietMs) return out;
        continue;
      }
      // The same leader with a newer committee: what the leader before it signed when it gave way stays shown with it.
      if (head && next.term === head.term) this.chain[this.chain.length - 1] = shownWith(next, head.g);
      else this.chain = [...this.chain, next].slice(-KEEP);
      out = 'kept';
    }
    // Far behind (or on a committee that gave way, to one of a later term or of the same), and its
    // root silent: a whole chain that holds together, as a newcomer would.
    const head = this.chain[this.chain.length - 1], last = list[list.length - 1] as Mandate | undefined;
    const apart = out === 'gap' || out === 'bad' || (out === 'old' && !!head && !!last && last.term === head.term && last.l !== head.l);
    if (apart && this.quiet() >= this.quietMs && this.holds(list)) {
      this.chain = (list as Mandate[]).slice(-KEEP);
      out = 'kept';
    }
    if (this.key() !== before) {
      for (const fn of [...this.fns]) fn();
      return 'root';
    }
    return out;
  }

  /**
   * Its own committee's mandates (it is a member, and the committee chose): taken as they are, from
   * the oldest on which the rest hold together (the newest alone, signed by most of its committee,
   * at least).
   */
  reset(list: readonly Mandate[]): void {
    const kept = list.slice(-KEEP);
    let from = 0;
    while (from < kept.length && !this.holds(kept.slice(from))) from++;
    if (from >= kept.length) return;
    const before = this.key();
    this.chain = kept.slice(from);
    if (this.key() !== before) for (const fn of [...this.fns]) fn();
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
