// Mesh2Play — developed by Serot.Dev — MIT License
// A simple driver that runs a circuit on its own: right, a jump at hurdles, pits, hazards and
// enemies, onto the platforms its body needs, and a wait in front of a crusher on its way down. The tests use it to time each body on the same
// circuit (balance) and to fill a race with moving runners; the game uses it for the "automatic
// runner" test option. It reads the state only, so it is deterministic like the race.
import { BODIES } from './bodies';
import { ACTION, JUMP, RIGHT, SPIKE_H, type RaceSim } from './race';
import { ENEMY_W, MOVER_H, TILE, moverAt } from './track';

/** Options for the autopilot. */
export interface AutopilotOptions {
  /** Use items as soon as it has them (default true). Off for timing bodies without luck in the way. */
  items?: boolean;
}

/** The input this runner's autopilot presses on this tick. */
export function autopilot(sim: RaceSim, id: string, o: AutopilotOptions = {}): number {
  const s = sim.state;
  const r = s.runners[id];
  if (!r || s.phase !== 'race' || r.finish >= 0 || r.respawn > 0 || r.pipe > 0) return 0;
  const t = sim.track;
  const body = BODIES[r.body];
  const reach = (body.jumpSpeed * body.jumpSpeed) / 4; // how high this body jumps, in units
  const front = r.x + body.w;
  const feetRow = Math.floor((r.y + body.h) / TILE);
  const topRow = Math.floor(r.y / TILE);
  const col = (px: number) => Math.floor(px / TILE);
  const look = Math.max(80, r.vx * 12);

  // Something in the way at the height of this body (a wall, a hurdle, spikes). Crates are no
  // obstacle for the heavy runner: it runs through them.
  const blockedWithin = (dist: number) => {
    for (let tx = col(front); tx <= col(front + dist); tx++)
      for (let ty = topRow; ty < feetRow; ty++) {
        if (t.hazard(tx, ty)) return true;
        if (sim.solidAt(tx, ty) && !(r.body === 'heavy' && t.breakable(tx, ty))) return true;
      }
    return false;
  };
  // No safe floor just ahead (a pit, water, lava, the edge of a platform). A slope going down, or
  // the flat ground at its foot, is floor too.
  const ground = (tx: number, ty: number) => sim.solidAt(tx, ty) || t.oneWay(tx, ty) || t.slope(tx, ty);
  const floorAt = (px: number) =>
    (ground(col(px), feetRow) ||
      t.slope(col(px), feetRow - 1) ||
      (t.slope(col(r.x + body.w / 2), feetRow) && ground(col(px), feetRow + 1))) &&
    !t.hazard(col(px), feetRow - 1);
  const gap = r.ground && !floorAt(front + r.vx * 2) && !floorAt(front + r.vx * 2 + TILE);
  // Sand ahead on the floor (half speed): worth going over it if there is a way up.
  const sandWithin = (dist: number) => {
    for (let tx = col(front); tx <= col(front + dist); tx++) if (t.slow(tx, feetRow)) return true;
    return false;
  };
  // An enemy walking towards us at our height.
  const enemy = t.enemies.some((_, i) => {
    const e = sim.enemyNow(i);
    return (
      !!e &&
      e.x + ENEMY_W > r.x &&
      e.x - front < Math.max(160, r.vx * 14) &&
      Math.abs(e.y - (r.y + body.h - 64)) < 120
    );
  });
  // A platform ahead this body can reach, when the way at its height is blocked or slow further on.
  let platform = false;
  if (r.ground && !t.slow(col(r.x), feetRow) && (blockedWithin(10 * TILE) || sandWithin(4 * TILE))) {
    for (let tx = col(front); tx <= col(front + TILE) && !platform; tx++) {
      for (let ty = feetRow - 1; ty >= 0; ty--) {
        const rise = (feetRow - ty) * TILE;
        if (rise > reach - 40) break;
        if (t.oneWay(tx, ty) || (sim.solidAt(tx, ty) && !sim.solidAt(tx, ty - 1))) {
          platform = true;
          break;
        }
      }
    }
  }
  // A crusher just ahead whose spikes would reach this runner's head while it runs under: wait.
  const crusher =
    r.ground &&
    t.movers.some((m) => {
      if (!m.spikes) return false;
      const now = moverAt(m, s.tick);
      const left = now.x;
      const right = now.x + m.w * TILE;
      // Under it already: keep going. Too far yet: not now.
      if (r.x < right && front > left) return false;
      if (left - front > TILE * 1.5 || right < r.x) return false;
      const lowest = Math.max(now.y, moverAt(m, s.tick + 40).y, moverAt(m, s.tick + 20).y);
      return lowest + MOVER_H + SPIKE_H > r.y - 10;
    });
  if (crusher) return 0;
  // Under a crusher (or about to be): no jumping into its spikes.
  const overhead = t.movers.some((m) => {
    if (!m.spikes) return false;
    const now = moverAt(m, s.tick);
    return now.x < front + TILE && r.x - TILE < now.x + m.w * TILE && now.y + MOVER_H + SPIKE_H > r.y - reach;
  });
  const want = !overhead && (blockedWithin(look) || gap || platform || enemy);
  let input = RIGHT;
  if (r.ground) {
    // A jump is a new press: let go for one tick after landing, then press.
    if (want && !r.jumpHeld) input |= JUMP;
  } else if (r.vy < 0) input |= JUMP; // keep holding for a full jump
  if ((o.items ?? true) && r.items.length > 0 && !r.actionHeld) input |= ACTION;
  return input;
}
