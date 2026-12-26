// Mesh2Play — developed by Serot.Dev — MIT License
import type { Handover, Mandate } from '@mesh2play/verified';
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

  it("the leader it follows gone silent, another's of the same term (two committees that started apart) is taken, as one of a later term is; while it is heard, never", () => {
    for (const term of [1, 2]) {
      let quiet = 0;
      const roots = new MandateRoots('boss', undefined, () => quiet, () => 0, 2000);
      roots.take([mandate(1, 'a', ['a'], ['a'])]);
      const other = mandate(term, 'b', ['b', 'c'], ['b', 'c']);
      expect(roots.take([other])).not.toBe('root');
      expect(roots.current?.root).toBe('a');
      quiet = 2000;
      expect(roots.take([mandate(term, 'b', ['b', 'c'], [])]), 'nobody signed it').not.toBe('root');
      expect(roots.take([other]), `term ${term}`).toBe('root');
      expect(roots.current).toMatchObject({ root: 'b', run: term });
    }
    // An older term of its own never comes back, however long nothing is heard.
    const roots = new MandateRoots('boss', undefined, () => Infinity, () => 0, 2000);
    roots.take([mandate(3, 'a', ['a', 'b'], ['a', 'b'])]);
    expect(roots.take([mandate(2, 'b', ['a', 'b'], ['a', 'b'])])).toBe('old');
  });

  it('three committees that met at once: a player that follows the first goes to the third with the words of the first two leaders, in one step; with a word missing, or of an older term, not', () => {
    const word = (from: string, l: string, term = 1, to = 1): Handover => ({ from, term, to, l, s: '' });
    const own = mandate(1, 'a', ['a'], ['a']), third = mandate(1, 'c', ['c', 'd'], ['c', 'd']);
    const goes = (g: Handover[], next = third) => {
      const roots = new MandateRoots('boss');
      roots.take([own]);
      return [roots.take([{ ...next, g }]), roots.current!.root];
    };
    expect(goes([word('a', 'b'), word('b', 'c')])).toEqual(['root', 'c']);
    // (In any order, with others that gave way too, and two that gave way to each other.)
    expect(goes([word('b', 'c'), word('x', 'c'), word('b', 'a'), word('a', 'b')])).toEqual(['root', 'c']);
    // (The one that goes on leads a later term by then.)
    expect(goes([word('a', 'b'), word('b', 'c')], mandate(3, 'c', ['c', 'd'], ['c', 'd']))).toEqual(['root', 'c']);
    expect(goes([word('b', 'c')])).toEqual(['old', 'a']);
    expect(goes([word('a', 'b')])).toEqual(['old', 'a']);
    expect(goes([word('a', 'b', 1, 4), word('b', 'c', 2)])).toEqual(['old', 'a']);
    // What it goes by is shown on: a player that still follows the first can take the same step.
    const roots = new MandateRoots('boss');
    roots.take([own]);
    roots.take([{ ...mandate(1, 'b', ['b'], ['b']), g: [word('a', 'b')] }]);
    roots.take([{ ...third, g: [word('b', 'c')] }]);
    expect(goes([...roots.current!.proof.g!])).toEqual(['root', 'c']);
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
