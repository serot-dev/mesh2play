// Mesh2Play — developed by Serot.Dev — MIT License
import { canonicalJson } from '@mesh2play/core';
import type { Action } from './kinds';

/** What `Evidence` checks signatures with. */
export interface EvidenceOptions<A> {
  /** What an action's player signs of it. */
  signed(a: Action<A>): unknown;
  verify?(player: string, value: unknown, signature: string): boolean;
  /** As `verify`, off the page's thread where the browser can: used wherever the answer may wait a moment. */
  verifyLater?(player: string, value: unknown, signature: string): Promise<boolean>;
}

/** An action known to be its player's: what it says, and its signature (`ok`: checked here). */
type Known<A> = { a: Action<A>; j: string; s?: string; ok: boolean };

/** Actions remembered, the newest. */
const KNOWN = 8192;

const keyOf = (a: Pick<Action<unknown>, 'by' | 'id'>) => `${a.by}|${a.id}`;

/**
 * Which actions their players really made, as this player knows: those that came straight from
 * them (over their own link), and those shown with their signature. So nobody acts in another's
 * name: whoever passes on an action, or runs it as leader, must be able to show it.
 */
export class Evidence<A> {
  private readonly all = new Map<string, Known<A>>();

  constructor(private readonly o: EvidenceOptions<A>) {}

  /** Whether anything is checked at all (players have keys). */
  get on(): boolean {
    return !!this.o.verify;
  }

  /** It came straight from its player: known, its signature (if it came with one) not checked yet. */
  straight(a: Action<A>, s?: string): void {
    const k = this.all.get(keyOf(a));
    if (!this.on || k?.ok) return;
    this.put({ a, j: textOf(a), ...(s !== undefined ? { s } : {}), ok: false });
  }

  /** Its signature is good: this player's own, or checked by whoever gave it here (its tree). */
  sure(a: Action<A>, s?: string): void {
    if (this.on) this.put({ a, j: textOf(a), ...(s !== undefined ? { s } : {}), ok: true });
  }

  /** Checks its signature, off the page's thread if it can; `then` hears whether it is its player's. */
  check(a: Action<A>, s: string | undefined, then: (ok: boolean) => void): void {
    if (!this.on) return then(true);
    const k = this.all.get(keyOf(a)), j = textOf(a);
    if (k?.ok && k.j === j) return then(true);
    if (s === undefined || !j) return then(false);
    const done = (ok: boolean) => {
      if (ok) this.put({ a, j, s, ok });
      then(ok);
    };
    if (!this.o.verifyLater) return done(this.o.verify!(a.by, this.o.signed(a), s));
    this.o.verifyLater(a.by, this.o.signed(a), s).then(done, () => done(false));
  }

  /** Whether its signature is good, now: checked on the spot if it was not yet. */
  now(a: Action<A>): boolean {
    if (!this.on) return true;
    const k = this.all.get(keyOf(a));
    if (!k || k.j !== textOf(a)) return false;
    if (!k.ok && k.s !== undefined) k.ok = this.o.verify!(a.by, this.o.signed(a), k.s);
    return k.ok;
  }

  /** Whether this very action is known to be its player's. */
  knows(a: Action<A>): boolean {
    return !this.on || this.all.get(keyOf(a))?.j === textOf(a);
  }

  /** Whether its signature was checked (a leader runs no other: it must be able to show it). */
  checked(a: Action<A>): boolean {
    return !this.on || this.all.get(keyOf(a))?.ok === true;
  }

  /** Its signature, as far as this player has it. */
  signatureOf(a: Pick<Action<A>, 'by' | 'id'>): string | undefined {
    return this.all.get(keyOf(a))?.s;
  }

  /** What there is to show of an action: it and its signature. */
  show(by: string, id: string): { a: Action<A>; s: string } | undefined {
    const k = this.all.get(`${by}|${id}`);
    return k?.s !== undefined ? { a: k.a, s: k.s } : undefined;
  }

  /** The actions known that were made since `at`, oldest first. */
  since(at: number): Action<A>[] {
    return [...this.all.values()].filter((k) => (k.a.at ?? -Infinity) >= at).map((k) => k.a);
  }

  private put(k: Known<A>): void {
    const key = keyOf(k.a);
    this.all.delete(key);
    this.all.set(key, k);
    if (this.all.size > KNOWN) this.all.delete(this.all.keys().next().value!);
  }
}

/** What an action says, the same on every machine ('' if it has no stable form: it is nobody's). */
function textOf(a: Action<unknown>): string {
  try {
    return canonicalJson(a);
  } catch {
    return '';
  }
}
