// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { Rng, rollDrops, type DropTable } from '@mesh2play/core';

describe('rollDrops', () => {
  const table: DropTable = [
    { item: 'gold', chance: 10000, min: 5, max: 9 },
    { chance: 10000, oneOf: [{ item: 'ring', weight: 1, qty: 2 }, { item: 'necklace', weight: 1 }] },
    { item: 'never', chance: 0 },
  ];
  it('respects chances and amounts, and gives the same for the same generator', () => {
    for (let seed = 0; seed < 50; seed++) {
      const [gold, one, ...more] = rollDrops(table, new Rng(seed));
      expect(gold!.item).toBe('gold');
      expect(gold!.qty).toBeGreaterThanOrEqual(5);
      expect(gold!.qty).toBeLessThanOrEqual(9);
      expect([{ item: 'ring', qty: 2 }, { item: 'necklace', qty: 1 }]).toContainEqual(one);
      expect(more).toEqual([]);
      expect(rollDrops(table, new Rng(seed))).toEqual([gold, one]);
    }
  });
  it('weights and luck count', () => {
    const rng = new Rng(3), n = 4000;
    const times = (t: DropTable, luck = 0) => Array.from({ length: n }, () => rollDrops(t, rng, luck)).flat();
    const rings = times([{ chance: 10000, oneOf: [{ item: 'ring', weight: 3 }, { item: 'necklace', weight: 1 }] }]).filter((d) => d.item === 'ring').length;
    expect(rings / n).toBeCloseTo(0.75, 1);
    expect(times([{ item: 'gem', chance: 5000 }], 10000)).toHaveLength(n); // twice 50%: always
    expect(times([{ item: 'gem', chance: 5000 }], 100000)).toHaveLength(n); // never past 100%
  });
  it('one of an item if no amount is said, and at least `min` if only that is', () => {
    expect(rollDrops([{ item: 'gem', chance: 10000 }, { item: 'gold', chance: 10000, min: 4 }], new Rng(1))).toEqual([{ item: 'gem', qty: 1 }, { item: 'gold', qty: 4 }]);
  });
  it('a chance that is no whole number (0.5 for "half") is an error, not a drop that never comes', () => {
    expect(() => rollDrops([{ item: 'gem', chance: 0.5 }], new Rng(1))).toThrow('basis points');
  });
});
