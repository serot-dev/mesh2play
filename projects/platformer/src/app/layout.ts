// Mesh2Play — developed by Serot.Dev — MIT License
// Where the race picture and the on-screen buttons go on a screen of any shape. Plain arithmetic,
// apart from the page, so the tests check it for many screens.

/** The race picture's own size, in the units the painter draws in (16:9). */
export const VIEW_W = 800;
export const VIEW_H = 450;

/** Where the picture and the on-screen buttons go on a stage, in pixels of the stage. */
export interface StageLayout {
  x: number;
  y: number;
  w: number;
  h: number;
  /** The on-screen buttons: none, under the picture, at its sides, or over its bottom corners. */
  touch: 'none' | 'below' | 'sides' | 'over';
  /** How much bigger the HUD is drawn (see `Painter.hudScale`). */
  hud: number;
}

/** Space the on-screen buttons need under the picture, and at each of its sides. */
const BELOW_MIN = 150;
const SIDE_MIN = 142;

/**
 * Lays out a stage of `W` × `H` pixels. Behind a menu the picture covers it all (cropped at the edges).
 * In a race it is whole and as big as fits: at the top with the buttons under it if they have room
 * there, else centred, with the buttons at its sides or over it.
 */
export function stageLayout(W: number, H: number, menu: boolean, touch: boolean): StageLayout {
  const ratio = VIEW_W / VIEW_H;
  if (menu) {
    const w = Math.max(W, H * ratio);
    const h = w / ratio;
    return { x: (W - w) / 2, y: (H - h) / 2, w, h, touch: 'none', hud: 1 };
  }
  let w = Math.min(W, H * ratio);
  let h = w / ratio;
  const hud = Math.min(1.3, Math.max(1, 560 / w));
  if (!touch) return { x: (W - w) / 2, y: (H - h) / 2, w, h, touch: 'none', hud };
  if (H - h >= BELOW_MIN) {
    // Upright (or with room underneath): the picture high, the buttons under it.
    const below = Math.min(H - h, Math.max(BELOW_MIN, H * 0.34));
    const y = Math.max(0, (H - h - below) / 2);
    return { x: (W - w) / 2, y, w, h, touch: 'below', hud };
  }
  if ((W - w) / 2 >= SIDE_MIN) return { x: (W - w) / 2, y: (H - h) / 2, w, h, touch: 'sides', hud };
  // A narrow strip each side: shrink the picture a little if that frees room for the buttons.
  const shrunk = W - 2 * SIDE_MIN;
  if (shrunk >= w * 0.8) {
    w = shrunk;
    h = w / ratio;
    return { x: SIDE_MIN, y: (H - h) / 2, w, h, touch: 'sides', hud: Math.min(1.3, Math.max(1, 560 / w)) };
  }
  return { x: (W - w) / 2, y: (H - h) / 2, w, h, touch: 'over', hud };
}
