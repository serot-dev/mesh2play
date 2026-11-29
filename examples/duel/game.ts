/**
 * Duel: a tiny deterministic 2-player arena used by the rollback examples.
 * Positions are integers in 1/100 of a tile, so every machine computes the
 * exact same result.
 */
import type { RollbackSim } from '@mesh2play/sync';

/** Input bitmask. */
export const UP = 1, DOWN = 2, LEFT = 4, RIGHT = 8, ATTACK = 16;

export const ARENA_W = 2000, ARENA_H = 1200; // 20 x 12 tiles
const SPEED = 12, RANGE = 140, COOLDOWN = 12, DAMAGE = 7;

export interface Fighter {
  x: number;
  y: number;
  hp: number;
  cooldown: number;
  /** Ticks left of the hit flash (for rendering). */
  flash: number;
}

export interface DuelState {
  tick: number;
  fighters: Record<string, Fighter>;
  winner: string | null;
}

export const initialDuel = (): DuelState => ({
  tick: 0,
  fighters: {
    a: { x: 400, y: 600, hp: 100, cooldown: 0, flash: 0 },
    b: { x: 1600, y: 600, hp: 100, cooldown: 0, flash: 0 },
  },
  winner: null,
});

/** The simulation: pure integer rules, implements `RollbackSim`. */
export class DuelSim implements RollbackSim<DuelState, number> {
  state = initialDuel();

  snapshot(): DuelState {
    return structuredClone(this.state);
  }

  restore(s: DuelState): void {
    this.state = structuredClone(s);
  }

  step(inputs: Readonly<Record<string, number>>): void {
    const s = this.state;
    s.tick++;
    if (s.winner) return;
    const ids = Object.keys(s.fighters).sort(); // fixed order = determinism
    for (const id of ids) {
      const f = s.fighters[id]!, k = inputs[id] ?? 0;
      if (f.cooldown > 0) f.cooldown--;
      if (f.flash > 0) f.flash--;
      f.x = Math.max(0, Math.min(ARENA_W, f.x + ((k & RIGHT ? 1 : 0) - (k & LEFT ? 1 : 0)) * SPEED));
      f.y = Math.max(0, Math.min(ARENA_H, f.y + ((k & DOWN ? 1 : 0) - (k & UP ? 1 : 0)) * SPEED));
    }
    for (const id of ids) {
      const f = s.fighters[id]!;
      if (s.winner) break;
      if (!((inputs[id] ?? 0) & ATTACK) || f.cooldown > 0) continue;
      f.cooldown = COOLDOWN;
      for (const other of ids) {
        if (other === id) continue;
        const o = s.fighters[other]!;
        if (Math.abs(o.x - f.x) <= RANGE && Math.abs(o.y - f.y) <= RANGE) {
          o.hp = Math.max(0, o.hp - DAMAGE);
          o.flash = 4;
          if (o.hp === 0) s.winner = id;
        }
      }
    }
  }
}

/** Simple bot: walks towards the enemy and attacks when close. */
export function botInput(s: DuelState, me: string, enemy: string, tick: number): number {
  const f = s.fighters[me]!, e = s.fighters[enemy]!;
  let k = 0;
  if (e.x > f.x + 60) k |= RIGHT;
  else if (e.x < f.x - 60) k |= LEFT;
  if (e.y > f.y + 60) k |= DOWN;
  else if (e.y < f.y - 60) k |= UP;
  if ((tick >> 4) % 3 === 0) k ^= UP | DOWN; // a bit of strafing
  if (Math.abs(e.x - f.x) <= 140 && Math.abs(e.y - f.y) <= 140) k |= ATTACK;
  return k;
}
