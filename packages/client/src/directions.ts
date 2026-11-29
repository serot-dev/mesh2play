// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Converts screen vectors (joystick, mouse) into the game's 8 directions.
 * Directions: 0=N, 1=NE, 2=E, 3=SE, 4=S, 5=SW, 6=W, 7=NW (same as `@mesh2play/world`).
 */

/**
 * Screen direction (0–7) of a vector, or `-1` if shorter than `deadzone`.
 * On screen, positive `dy` points down.
 */
export function vectorToDir(dx: number, dy: number, deadzone = 0): number {
  if (Math.hypot(dx, dy) <= deadzone) return -1;
  // Angle from north, clockwise.
  const angle = (Math.atan2(dx, -dy) + 2 * Math.PI) % (2 * Math.PI);
  return Math.round(angle / (Math.PI / 4)) % 8;
}

/**
 * In an isometric view "up on screen" is north-west on the map.
 * Converts a screen direction into a tile direction.
 */
export const screenDirToIsoDir = (dir: number): number => (dir < 0 ? -1 : (dir + 7) % 8);

/** Keys → vector component (WASD and arrows). */
const KEYS: Record<string, [number, number]> = {
  KeyW: [0, -1], ArrowUp: [0, -1],
  KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
};

/** Screen direction from pressed keys (`KeyboardEvent.code`). */
export function keysToDir(pressed: Iterable<string>): number {
  let dx = 0, dy = 0;
  for (const k of pressed) {
    const v = KEYS[k];
    if (v) {
      dx += v[0];
      dy += v[1];
    }
  }
  return vectorToDir(Math.sign(dx), Math.sign(dy));
}
