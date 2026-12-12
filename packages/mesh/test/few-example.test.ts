// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * The few-players example (examples/few): 1 to 6 players, together, two by two, or each in
 * their own sector.
 */
import { describe, expect, it } from 'vitest';
import { leaving, scenario } from '../../../examples/few/few';

describe('few players online', () => {
  it('the game runs in every sector, nobody judges their own sector, and the mode fits the numbers', () => {
    for (const layout of ['together', 'pairs', 'apart'] as const) {
      for (let n = 1; n <= 6; n++) {
        for (const s of scenario(n, layout)) {
          expect(s.ticks).toBe(120); // the game itself never waits for validation
          expect(s.judges.some((j) => s.players.includes(j))).toBe(false);
          const outside = n - s.players.length;
          expect(s.policy.mode).toBe(outside >= 3 ? 'tribunal' : outside > 0 ? 'mixed' : s.players.length > 1 ? 'hub' : 'solo');
          if (outside === 1) expect(s.policy.provisional).toBe(true); // one other player's word only
        }
      }
    }
    expect(scenario(3, 'together', false).map((s) => s.policy.mode)).toEqual(['offline']);
  });

  it('when judges leave, the mode comes down at once instead of keeping a quorum nobody can reach', () => {
    const { log } = leaving();
    expect(log.some((l) => l.includes('out of reach'))).toBe(false);
    expect(log[1]).toContain('mixed');
  });
});
