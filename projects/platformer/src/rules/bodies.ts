// Mesh2Play — developed by Serot.Dev — MIT License
// The three bodies of the race. Their stats are the rules: every screen of a match must use these
// same numbers, so they live here as data and nothing else changes them.

/** Body ids, as they travel in the match setup. */
export const BODY_IDS = ['short', 'tall', 'heavy'] as const;
export type BodyId = (typeof BODY_IDS)[number];

/** Stats on a 1–4 scale. Every body adds up to 12: different, never better. */
export interface BodyStats {
  speed: number;
  jump: number;
  weight: number;
  /** Size seen as an advantage: 4 = small (fits low gaps, small target), 2 = big. */
  agility: number;
}

/** What the simulation uses, in world units (1 tile = 100) and ticks (60 a second). */
export interface Body {
  id: BodyId;
  stats: BodyStats;
  /** Hitbox width and height. */
  w: number;
  h: number;
  /** Top running speed, units per tick. */
  maxSpeed: number;
  /** Upward speed at take-off, units per tick. */
  jumpSpeed: number;
  /** Mass in pushes: who moves whom when two runners meet. */
  weight: number;
}

const STATS: Record<BodyId, BodyStats> = {
  short: { speed: 4, jump: 2, weight: 2, agility: 4 },
  tall: { speed: 3, jump: 4, weight: 3, agility: 2 },
  heavy: { speed: 3, jump: 2, weight: 4, agility: 3 },
};

/** Hitbox per body. The short one is under one tile tall, so it fits through one-tile gaps. */
const SIZE: Record<BodyId, { w: number; h: number }> = {
  short: { w: 60, h: 80 },
  tall: { w: 64, h: 180 },
  heavy: { w: 84, h: 140 },
};

/**
 * Turns stats into motion. With gravity 2 units per tick², a jump of `30 + 4 × jump` reaches
 * (v²/4) units: 3.6 tiles for jump 2, 4.4 for 3, 5.3 for 4. Top speed is `9 + speed` units per
 * tick: 7.2 tiles a second for speed 3, 7.8 for speed 4 (a bigger step made the fast body win
 * every race on its own).
 */
function make(id: BodyId): Body {
  const s = STATS[id];
  return { id, stats: s, ...SIZE[id], maxSpeed: 9 + s.speed, jumpSpeed: 30 + 4 * s.jump, weight: s.weight };
}

export const BODIES: Record<BodyId, Body> = {
  short: make('short'),
  tall: make('tall'),
  heavy: make('heavy'),
};

/** Whether a value from the network is a body id. */
export const isBodyId = (v: unknown): v is BodyId =>
  typeof v === 'string' && (BODY_IDS as readonly string[]).includes(v);
