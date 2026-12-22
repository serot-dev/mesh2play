// Mesh2Play — developed by Serot.Dev — MIT License
import type { Mandate } from '@mesh2play/verified';
import { describe, expect, it } from 'vitest';
import { MandateRoots } from '../src/mandates';

/** A mandate with its votes (unsigned: these roots check no signatures). */
const mandate = (term: number, l: string, m: string[], voters: string[]): Mandate => ({ i: 'boss', term, l, m, v: voters.map((id) => [id, ''] as const) });

describe('MandateRoots: who leads a shared thing, as one player knows it', () => {
  it("a member takes its committee's chain from the oldest mandate the rest holds on, even when it does not follow from its own old one", () => {
    const roots = new MandateRoots('boss');
    const m1 = mandate(1, 'a', ['a', 'b', 'c'], ['a', 'b']);
    // Another committee's mandate (none of a's voted for it), then a's again, chosen by that one.
    const m3 = mandate(3, 'd', ['d', 'e', 'b'], ['d', 'e']);
    const m4 = mandate(4, 'a', ['a', 'd', 'e'], ['a', 'd', 'e']);
    roots.take([m1]);
    expect(roots.current?.run).toBe(1);
    expect(roots.take([m1, m3, m4])).not.toBe('root');
    expect(roots.current?.run).toBe(1);
    roots.reset([m1, m3, m4]);
    expect(roots.current).toMatchObject({ root: 'a', run: 4 });
    expect(roots.since(0)).toEqual([m3, m4]);
  });

  it("another committee's mandate, better than its own, is told of (once in a while); a worse one is not", () => {
    let t = 0;
    const roots = new MandateRoots('boss', undefined, () => 0, () => t);
    const seen: Mandate[] = [];
    roots.onRival((m) => seen.push(m));
    roots.take([mandate(2, 'm', ['m', 'n', 'o'], ['m', 'n'])]);
    // Worse: a lower term, or the same term and a higher id.
    roots.take([mandate(1, 'a', ['a', 'b', 'c'], ['a', 'b'])]);
    roots.take([mandate(2, 'z', ['z', 'y', 'x'], ['z', 'y'])]);
    expect(seen).toEqual([]);
    // Better, and signed by most of its committee: told of; again only after a few seconds.
    const better = mandate(2, 'b', ['b', 'c', 'd'], ['b', 'c']);
    roots.take([better]);
    roots.take([better]);
    expect(seen).toEqual([better]);
    t += 3000;
    roots.take([better]);
    expect(seen).toHaveLength(2);
    // Not signed by most of its committee: nothing.
    roots.take([mandate(5, 'q', ['q', 'r', 's'], ['q'])]);
    expect(seen).toHaveLength(2);
    // Its own committee's next leader is taken, not told of.
    expect(roots.take([mandate(3, 'n', ['n', 'm', 'o'], ['n', 'm'])])).toBe('root');
    expect(seen).toHaveLength(2);
  });
});
