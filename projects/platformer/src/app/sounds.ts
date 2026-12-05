// Mesh2Play — developed by Serot.Dev — MIT License
// Which sounds a moment of the race makes, for one player: what changed for its runner since the last
// frame drawn (a jump, a coin, a box, an item used, a hit, a fall, a checkpoint, the finish), the
// countdown, and what happened near it (an explosion, a crate breaking, a creature stomped on). It
// only reads the race, never changes it, so it plays no part in what every screen computes; a
// rollback may at worst repeat or skip a sound.
import { COUNTDOWN, HZ, type RaceSim, type Runner } from '../rules/race';
import { TILE } from '../rules/track';
import type { ItemId } from '../rules/items';

/** Every sound effect of the game. */
export const SFX_IDS = [
  'jump',
  'doubleJump',
  'coin',
  'box',
  'coins',
  'mine',
  'fireball',
  'turbo',
  'seeker',
  'shield',
  'shieldBreak',
  'comet',
  'magnet',
  'bolt',
  'swap',
  'star',
  'rocket',
  'warning',
  'powerUp',
  'hit',
  'blast',
  'spring',
  'stomp',
  'cannon',
  'pipe',
  'crate',
  'fall',
  'checkpoint',
  'finish',
  'beep',
  'go',
  'move',
  'select',
  'back',
] as const;
export type SfxId = (typeof SFX_IDS)[number];

/** A sound to play now, at `gain` (1 = full; quieter the further away it happened). */
export interface SoundEvent {
  id: SfxId;
  gain: number;
}

/** The sound each item makes when it is used. */
const USE: Record<ItemId, SfxId> = {
  coins: 'coins',
  mine: 'mine',
  double: 'powerUp',
  fireball: 'fireball',
  turbo: 'turbo',
  seeker: 'seeker',
  shield: 'shield',
  comet: 'comet',
  magnet: 'magnet',
  bolt: 'bolt',
  swap: 'swap',
  star: 'star',
  rocket: 'rocket',
};

/** Beyond this distance (game units: 100 = a tile) nothing near another runner is heard. */
const HEAR = 14 * TILE;

/** What is remembered of a frame to compare the next one with. */
interface Snap {
  tick: number;
  phase: string;
  left: number;
  /** Whole seconds left of the last call (0 = none). */
  closing: number;
  me: Runner | null;
  broken: number;
  enemies: number[];
  comets: number;
  seekers: number;
}

/** Turns the race, frame after frame, into the sounds one player hears. */
export class RaceSounds {
  private last: Snap | null = null;

  /** Forget the last frame (a new race). */
  reset(): void {
    this.last = null;
  }

  /** The sounds since the last call, for the player `me`. The first call of a race only looks. */
  update(sim: RaceSim, me: string): SoundEvent[] {
    const s = sim.state;
    const r = s.runners[me] ?? null;
    const now: Snap = {
      tick: s.tick,
      phase: s.phase,
      left: s.phase === 'countdown' ? Math.max(1, Math.ceil((COUNTDOWN - s.tick) / HZ)) : 0,
      closing: s.closeAt >= 0 && s.phase === 'race' ? Math.ceil((s.closeAt - s.tick) / HZ) : 0,
      me: r ? { ...r, items: [...r.items] } : null,
      broken: s.broken.length,
      enemies: [...s.enemies],
      comets: s.comets.length,
      seekers: s.seekers.length,
    };
    const prev = this.last;
    this.last = now;
    if (!prev || now.tick <= prev.tick) return [];
    const out: SoundEvent[] = [];
    const add = (id: SfxId, gain = 1) => {
      if (gain > 0.05 && !out.some((e) => e.id === id)) out.push({ id, gain: Math.min(1, gain) });
    };
    // How loud something at world x is for this player.
    const near = (x: number) => (r ? Math.max(0, 1 - Math.abs(x - r.x) / HEAR) : 0);

    if (now.phase === 'countdown' && now.left !== prev.left) add('beep');
    if (prev.phase === 'countdown' && now.phase === 'race') add('go');
    // The last call: a warning when it starts, and a beep each of its last five seconds.
    if (now.closing > 0 && prev.closing === 0) add('warning', 0.8);
    else if (now.closing > 0 && now.closing <= 5 && now.closing !== prev.closing) add('beep');

    const a = prev.me;
    if (r && a) {
      const stomped = now.enemies.some((until, i) => until > s.tick && (prev.enemies[i] ?? 0) <= prev.tick);
      if (r.respawn > 0 && a.respawn === 0) add('fall');
      else if (r.stun > 0 && a.stun === 0) add('hit');
      if (r.gate > a.gate && r.finish < 0) add('checkpoint');
      if (r.finish >= 0 && a.finish < 0) add('finish');
      if (r.launch > 0 && a.launch === 0) add('cannon');
      else if (r.pipe > 0 && a.pipe === 0) add('pipe');
      else if (r.bounce && !a.bounce && r.stun === 0) add(stomped ? 'stomp' : 'spring');
      else if (a.ground && !r.ground && r.vy < 0 && !r.bounce && r.respawn === 0) add('jump');
      if (r.airJumped && !a.airJumped) add('doubleJump');
      if (r.coins > a.coins) add('coin');
      // Items: one more in the queue is a box; the first one gone (or changed) is an item used.
      const used = a.items[0] && (r.items.length < a.items.length || r.items[0] !== a.items[0]);
      if (used) add(USE[a.items[0]!]);
      if (r.items.length > a.items.length - (used ? 1 : 0)) add('box');
      if (r.shieldUntil > s.tick && a.shieldUntil <= prev.tick && !used) add('shield');
      if (a.shieldUntil > prev.tick && r.shieldUntil <= s.tick && s.tick < a.shieldUntil) add('shieldBreak');
      if (stomped && !r.bounce) add('stomp', 0.5);
      // Struck by someone else's lightning.
      if (r.slowUntil > s.tick && a.slowUntil <= prev.tick && !used) add('bolt', 0.8);
    }
    if (r) {
      // What happened around: explosions, crates breaking, a comet or a seeker coming for this player.
      for (const b of s.blasts) if (b.at > prev.tick && b.at <= s.tick) add('blast', near(b.x) * 1.2);
      for (const idx of s.broken.slice(prev.broken)) add('crate', near((idx % sim.track.map.width) * TILE));
      if (now.comets > prev.comets && s.comets.some((c) => c.target === me)) add('warning');
      if (now.seekers > prev.seekers && s.seekers.some((k) => k.target === me)) add('warning', 0.7);
    }
    return out;
  }
}
