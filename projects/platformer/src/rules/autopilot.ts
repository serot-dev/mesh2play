// Mesh2Play — developed by Serot.Dev — MIT License
// A simple driver that runs the circuit on its own: right, and a jump at hurdles, pits and the
// platforms its body needs. The tests use it to time each body on the same circuit (balance) and to
// fill a race with moving runners; the demo uses it for the "automatic runner" option. It reads
// the state only, so it is deterministic like the race.
import { BODIES } from './bodies';
import { JUMP, RIGHT, type RaceSim } from './race';
import { TILE } from './track';

/** The input this runner's autopilot presses on this tick. */
export function autopilot(sim: RaceSim, id: string): number {
  const s = sim.state;
  const r = s.runners[id];
  if (!r || s.phase !== 'race' || r.finish >= 0 || r.respawn > 0) return 0;
  const t = sim.track;
  const body = BODIES[r.body];
  const reach = (body.jumpSpeed * body.jumpSpeed) / 4; // how high this body jumps, in units
  const front = r.x + body.w;
  const feetRow = Math.floor((r.y + body.h) / TILE);
  const topRow = Math.floor(r.y / TILE);
  const col = (px: number) => Math.floor(px / TILE);
  const look = Math.max(80, r.vx * 12);

  // Something in the way at the height of this body.
  const blockedWithin = (dist: number) => {
    for (let tx = col(front); tx <= col(front + dist); tx++)
      // Crates are no obstacle for the heavy runner: it runs through them.
      for (let ty = topRow; ty < feetRow; ty++)
        if (sim.solidAt(tx, ty) && !(r.body === 'heavy' && t.breakable(tx, ty))) return true;
    return false;
  };
  // No floor just ahead (a pit, water, the edge of a platform).
  const floorAt = (px: number) => sim.solidAt(col(px), feetRow) || t.oneWay(col(px), feetRow);
  const gap = r.ground && !floorAt(front + r.vx * 2) && !floorAt(front + r.vx * 2 + TILE);
  // Sand ahead on the floor (half speed): worth going over it if there is a way up.
  const sandWithin = (dist: number) => {
    for (let tx = col(front); tx <= col(front + dist); tx++) if (t.slow(tx, feetRow)) return true;
    return false;
  };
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
  const want = blockedWithin(look) || gap || platform;
  let input = RIGHT;
  if (r.ground) {
    // A jump is a new press: let go for one tick after landing, then press.
    if (want && !r.jumpHeld) input |= JUMP;
  } else if (r.vy < 0) input |= JUMP; // keep holding for a full jump
  return input;
}
