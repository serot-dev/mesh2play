// Mesh2Play — developed by Serot.Dev — MIT License
/** examples/loot: personal drops only their owner sees, a chest for the killing blow, and a cheating client. */
import { describe, expect, it } from 'vitest';
import { runLoot } from '../../../examples/loot/loot';

describe('loot on the ground with a cheating client', () => {
  it('everyone gets only their own, the cheater learns nothing and takes nothing of others', () => {
    const r = runLoot();
    expect(r.leaks).toBe(0);
    expect(r.left).toEqual([]);
    for (const g of r.got) expect(g.uid.includes(`:p:${g.player}:`) || (g.item === 'chest' && g.player === 'cai')).toBe(true);
    expect(new Set(r.got.map((g) => g.uid)).size).toBe(r.got.length); // nothing taken twice
    // Guessing someone else's private uid answers exactly like a uid that does not exist.
    expect(r.refused.filter((x) => /:p:(ana|ben|cai):/.test(x)).every((x) => x.endsWith('not_found'))).toBe(true);
    expect(r.refused).toContain('eve → slime:7:kill:10:s:0: reserved');
  });
});
