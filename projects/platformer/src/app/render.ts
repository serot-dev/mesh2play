// Mesh2Play — developed by Serot.Dev — MIT License
// Draws one player's screen. Only the picture is smoothed here (in-between ticks, corrections that
// glide, a camera that follows): the race state itself is never changed.
import { BODIES, type BodyId } from '../rules/bodies';
import {
  BLAST_TIME,
  COUNTDOWN,
  HZ,
  LOOSE_LIFE,
  MAGNET_REACH,
  MINE_BLAST,
  PUFF_TIME,
  SPIKE_H,
  type RaceSim,
  type RaceState,
  type Runner,
  inRace,
  standings,
} from '../rules/race';
import { ENEMY_H, ENEMY_W, MOVER_H, TILE } from '../rules/track';
import type { ItemId } from '../rules/items';
import { REST, Scenery, THEMES, type Theme } from './scenery';
import { ordinal, seconds, t } from './i18n';
import { VIEW_H, VIEW_W } from './layout';

/** Canvas size in pixels: 22 tiles across, 12.5 up; the camera follows the runner both ways. */
export { VIEW_H, VIEW_W };
const SIZE = 36; // px per tile
const PX = SIZE / TILE;
/** Pixels per world unit of a runner's figure at scale 1 (as in a race). */
export const FIGURE = PX;

/**
 * The colours of each body, the runner's main colour: three free, nine from the shop, and the medal
 * ones (bronze, silver, gold), in the order of skins.ts.
 */
const MEDAL_COLORS = ['#c98a4b', '#c7d0dc', '#ffcf3a'];
/**
 * The medal colours are drawn as metal: shades from dark to bright across the body (dark edge,
 * highlight, base, shadow) and a gleam that sweeps over it every couple of seconds.
 */
const METALS: Record<string, readonly [string, string, string, string]> = {
  '#c98a4b': ['#6e3d16', '#f3bd88', '#c98a4b', '#8a5228'], // bronze
  '#c7d0dc': ['#66707d', '#ffffff', '#c7d0dc', '#8a94a1'], // silver
  '#ffcf3a': ['#8a6410', '#fff1a8', '#ffcf3a', '#b98a12'], // gold
};
/** Whether a runner colour is a metal (a medal colour). */
export const isMetal = (color: string): boolean => color in METALS;
/** A colour as a CSS background: the metal ones as a gradient, like the figure. */
export const paletteCss = (body: BodyId, palette: number): string => {
  const c = paletteColor(body, palette);
  const m = METALS[c];
  return m ? `linear-gradient(135deg, ${m[0]} 0%, ${m[1]} 35%, ${m[2]} 55%, ${m[3]} 100%)` : c;
};
const PALETTE_COLORS: Record<BodyId, readonly string[]> = {
  short: [
    '#5ed6f0',
    '#f06a7a',
    '#f0e05e',
    '#ff9f43',
    '#7bed9f',
    '#a29bfe',
    '#ff4d8d',
    '#2bd1a6',
    '#3d7bff',
    '#b8e994',
    '#e17055',
    '#fd79a8',
    ...MEDAL_COLORS,
  ],
  tall: [
    '#9be07a',
    '#d98cf0',
    '#f0a35e',
    '#5ed6f0',
    '#ffd166',
    '#ef476f',
    '#06d6a0',
    '#8d6bff',
    '#ff8fab',
    '#00cec9',
    '#e84393',
    '#fab1a0',
    ...MEDAL_COLORS,
  ],
  heavy: [
    '#7a8cf0',
    '#5ef0b4',
    '#e8e8e8',
    '#ff7b54',
    '#c56cf0',
    '#3ae374',
    '#f9ca24',
    '#ff5e8a',
    '#48dbfb',
    '#a3cb38',
    '#ff9ff3',
    '#9c88ff',
    ...MEDAL_COLORS,
  ],
};
/** The names of the colours, in English and Spanish, in the same order (the medals come from the shop). */
const PALETTE_NAMES: Record<BodyId, readonly (readonly [string, string])[]> = {
  short: [
    ['Cyan', 'Cian'],
    ['Coral', 'Coral'],
    ['Lemon', 'Limón'],
    ['Orange', 'Naranja'],
    ['Mint', 'Menta'],
    ['Lavender', 'Lavanda'],
    ['Fuchsia', 'Fucsia'],
    ['Turquoise', 'Turquesa'],
    ['Blue', 'Azul'],
    ['Pistachio', 'Pistacho'],
    ['Terracotta', 'Teja'],
    ['Rose', 'Rosa'],
  ],
  tall: [
    ['Grass', 'Hierba'],
    ['Orchid', 'Orquídea'],
    ['Apricot', 'Albaricoque'],
    ['Sky', 'Cielo'],
    ['Mango', 'Mango'],
    ['Raspberry', 'Frambuesa'],
    ['Emerald', 'Esmeralda'],
    ['Indigo', 'Índigo'],
    ['Bubblegum', 'Chicle'],
    ['Aquamarine', 'Aguamarina'],
    ['Berry', 'Mora'],
    ['Peach', 'Melocotón'],
  ],
  heavy: [
    ['Periwinkle', 'Pervinca'],
    ['Jade', 'Jade'],
    ['Snow', 'Nieve'],
    ['Pumpkin', 'Calabaza'],
    ['Grape', 'Uva'],
    ['Lime', 'Lima'],
    ['Sunflower', 'Girasol'],
    ['Watermelon', 'Sandía'],
    ['Ice', 'Hielo'],
    ['Olive', 'Oliva'],
    ['Candy', 'Algodón'],
    ['Lilac', 'Lila'],
  ],
};
const METAL_NAMES: readonly (readonly [string, string])[] = [
  ['Bronze', 'Bronce'],
  ['Silver', 'Plata'],
  ['Gold', 'Oro'],
];
/** A colour's name in the page language (the medal ones by their metal). */
export const paletteName = (body: BodyId, palette: number): string | null => {
  const n = PALETTE_NAMES[body][palette] ?? METAL_NAMES[palette - PALETTE_NAMES[body].length];
  return n ? t(n[0], n[1]) : null;
};

/** A runner's colour for its body and palette. */
export const paletteColor = (body: BodyId, palette: number): string =>
  PALETTE_COLORS[body][palette] ?? PALETTE_COLORS[body][0]!;

/** Name and colour of each runner. */
export interface Look {
  name: string;
  color: string;
}

/** What one screen needs to draw a frame. */
export interface Frame {
  sim: RaceSim;
  me: string;
  looks: Map<string, Look>;
  /** Position of each runner at the previous tick, to draw the moments in between. */
  prev: Map<string, { x: number; y: number }>;
  /** How far between the previous tick and the current one this frame is (0–1). */
  alpha: number;
  /**
   * The state built from real inputs only (the others as they really were, late by the lag), or
   * null to draw them where they are predicted to be.
   */
  settled: RaceState | null;
  /** Before a race: the starting grid only, no clock or countdown. */
  preview?: boolean;
  /** The name of the key (or button) that uses an item, shown on the item slots. */
  actionKey?: string;
}

/** Per-screen memory of the picture: where each runner is drawn and where the camera is. */
export class Painter {
  private readonly shown = new Map<string, { x: number; y: number }>();
  private camera = 0;
  private cameraY = -1;
  /** Screen y of the world's y = 0 (the camera, upside down). */
  private oy = 0;
  /**
   * How much bigger the HUD (place, time, coins, items) is drawn: 1 on a big screen, more when the
   * picture is small (a phone held upright), so it stays readable. Set by the stage.
   */
  hudScale = 1;
  private scenery: Scenery | null = null;
  /** Per column, the top row of the earth (the solid ground reaching the bottom), for the circuit drawn. */
  private earth: { id: string; top: number[] } | null = null;

  constructor(private readonly ctx: CanvasRenderingContext2D) {}

  /** Forget the picture (a new race). */
  reset(): void {
    this.shown.clear();
    this.camera = 0;
    this.cameraY = -1;
  }

  /**
   * Sizes the canvas to the pixels it covers on screen (up to 3× the picture), so the race is sharp
   * on any display, and draws in the picture's own units (VIEW_W × VIEW_H) from then on.
   */
  private fit(): void {
    const c = this.ctx.canvas;
    const dpr = globalThis.devicePixelRatio || 1;
    const k = Math.min(3, Math.max(1, Math.max(c.clientWidth / VIEW_W, c.clientHeight / VIEW_H) * dpr));
    const step = Math.round(k * 4) / 4; // a few sizes only: resizing a window does not resize every frame
    const w = Math.round(VIEW_W * step);
    const h = Math.round(VIEW_H * step);
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    this.ctx.setTransform(w / VIEW_W, 0, 0, h / VIEW_H, 0, 0);
  }

  draw(f: Frame): void {
    this.fit();
    const s = f.sim.state;
    const track = f.sim.track;
    const theme = THEMES[track.data.id] ?? THEMES.athletics!;
    if (this.scenery?.id !== track.data.id)
      this.scenery = new Scenery(theme, track.data.id, track.width * PX, VIEW_W);
    const me = s.runners[f.me];
    // Where each runner is drawn: in between ticks, and the others gliding to where they should be
    // instead of jumping when a rollback corrects them.
    const at = new Map<string, { x: number; y: number }>();
    for (const id of s.order) {
      const now = (id !== f.me && f.settled?.runners[id]) || s.runners[id]!;
      const before = f.prev.get(id) ?? now;
      let x = before.x + (now.x - before.x) * f.alpha;
      let y = before.y + (now.y - before.y) * f.alpha;
      const g = this.shown.get(id);
      if (g && Math.abs(g.x - x) + Math.abs(g.y - y) < 4 * TILE) {
        // A small correction glides (faster for your own runner); a big one (a fall, a pipe) is a cut.
        const k = id === f.me ? 0.6 : 0.35;
        x = g.x + (x - g.x) * k;
        y = g.y + (y - g.y) * k;
      }
      this.shown.set(id, { x, y });
      at.set(id, { x, y });
    }
    // The camera follows your runner, a little ahead of where it is going.
    const mine = at.get(f.me);
    if (mine && me) {
      const want = mine.x * PX + me.face * 90 - VIEW_W / 2 + (BODIES[me.body].w * PX) / 2;
      this.camera += (want - this.camera) * 0.12;
    }
    this.camera = Math.max(0, Math.min(track.width * PX - VIEW_W, this.camera));
    const cam = this.camera;
    // Up and down: the camera only follows when the runner's feet leave the middle band of the
    // screen (a jump or a platform does not move it, so the ground and its holes stay in view), and
    // while on the ground it slowly settles the feet two thirds of the way down (after a hill).
    if (mine && me) {
      const feet = (mine.y + BODIES[me.body].h) * PX;
      const rest = feet - VIEW_H * REST;
      if (this.cameraY < 0) this.cameraY = rest;
      const lo = feet - VIEW_H * 0.85;
      const hi = feet - VIEW_H * 0.38;
      const want = Math.min(hi, Math.max(lo, this.cameraY));
      this.cameraY += (want - this.cameraY) * 0.25;
      if (me.ground) this.cameraY += (rest - this.cameraY) * 0.03;
    }
    this.cameraY = Math.max(0, Math.min(track.height * PX - VIEW_H, this.cameraY));
    this.oy = -this.cameraY;

    // The scenery stands on the circuit's ground at the start (row 13).
    this.scenery!.draw(this.ctx, cam, this.cameraY, VIEW_W, VIEW_H, 13 * SIZE, s.tick);
    this.tiles(f.sim, theme, cam, me);
    this.pickups(f.sim, cam, me);
    this.movers(f.sim, cam);
    this.enemies(f.sim, cam, theme);
    this.gates(f.sim, cam, me?.gate ?? 0);
    this.items(s, cam);
    this.loose(s, cam);
    for (const id of s.order) {
      const r = s.runners[id]!;
      if (r.pipe > 0 || r.gone) continue; // inside a pipe, or it left
      const p = at.get(id)!;
      this.runner(
        r,
        s.tick,
        p.x * PX - cam,
        this.oy + p.y * PX,
        f.looks.get(id) ?? { name: '?', color: '#aaa' },
        id === f.me,
        r.ground ? p.x : null,
      );
    }
    this.comets(s, cam, at);
    this.seekers(s, cam);
    this.blasts(s, cam);
    this.puffs(s, cam);
    // Lightning: the whole screen flashes for a moment.
    if (s.bolt >= 0 && s.tick - s.bolt < 12) {
      this.ctx.fillStyle = `rgba(255,250,200,${0.45 * (1 - (s.tick - s.bolt) / 12)})`;
      this.ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }
    if (!f.preview) {
      this.bar(f, at);
      this.hud(f);
    }
  }

  private tiles(sim: RaceSim, th: Theme, cam: number, me: Runner | undefined): void {
    const { ctx } = this;
    const track = sim.track;
    const from = Math.floor(cam / SIZE);
    const to = Math.ceil((cam + VIEW_W) / SIZE);
    // Secret passages look like wall, and turn see-through while your runner is inside.
    const inside = me
      ? {
          tx: Math.floor((me.x + BODIES[me.body].w / 2) / TILE),
          ty: Math.floor((me.y + BODIES[me.body].h / 2) / TILE),
        }
      : null;
    const tick = sim.state.tick;
    const earth = this.earthOf(sim);
    const rows = [
      Math.max(0, Math.floor(-this.oy / SIZE)),
      Math.min(track.map.height - 1, Math.ceil((VIEW_H - this.oy) / SIZE)),
    ];
    this.holes(track, th, earth, from, to, cam);
    if (th.cave) this.caves(track, th.cave, earth, from, to, rows, cam);
    // Slope surfaces are drawn after all the tiles: a band that crosses into the tile below would
    // otherwise be painted over by it (the ground looked cut at every tile).
    const bands: [number, number, number][] = [];
    for (let ty = rows[0]!; ty <= rows[1]!; ty++) {
      for (let tx = from; tx <= to; tx++) {
        const ch = track.char(tx, ty);
        const x = tx * SIZE - cam;
        const y = this.oy + ty * SIZE;
        switch (ch) {
          case '#':
          case 'j': {
            const top = earth[tx] ?? 0;
            if (ty >= top) {
              // The earth: its top tile is the running surface (grass, track, flagstones).
              ctx.fillStyle = th.ground;
              ctx.fillRect(x, y, SIZE + 1, SIZE + 1);
              if (ty === top) this.surface(th, x, y, tx);
            } else if (th.rock && ch === '#') {
              // Rock: the earth's colours, its surface where there is air above (a cave's upper
              // floor, the top of a boulder) and a dark edge where there is air below (a cave's roof).
              ctx.fillStyle = th.ground;
              ctx.fillRect(x, y, SIZE + 1, SIZE + 1);
              if (!sim.solidAt(tx, ty - 1) && ty > 0) this.surface(th, x, y, tx);
              if (!sim.solidAt(tx, ty + 1)) {
                ctx.fillStyle = 'rgba(0,0,0,.35)';
                ctx.fillRect(x, y + SIZE - 6, SIZE + 1, 6);
              }
            } else {
              ctx.fillStyle = th.block;
              ctx.fillRect(x, y, SIZE + 1, SIZE + 1);
              ctx.fillStyle = th.blockEdge;
              ctx.fillRect(x, y + SIZE - 8, SIZE + 1, 4);
            }
            if (ch === 'j') {
              if (th.kind === 'mushroom') this.mushroomSpring(x, y);
              else this.spring(x, y);
            }
            break;
          }
          case 'i': {
            // Ice: the earth under a pale blue sheet with a shine that slides along.
            ctx.fillStyle = th.ground;
            ctx.fillRect(x, y, SIZE + 1, SIZE + 1);
            ctx.fillStyle = '#bfe7f8';
            ctx.fillRect(x, y, SIZE + 1, 14);
            ctx.fillStyle = '#e9f8ff';
            ctx.fillRect(x, y, SIZE + 1, 3);
            ctx.fillStyle = 'rgba(255,255,255,.85)';
            const shine = (tx * 13 + (tick >> 1)) % 60;
            if (shine < SIZE - 10) ctx.fillRect(x + shine, y + 6, 10, 2);
            break;
          }
          case 'u':
          case 'U':
          case 'D':
          case 'd': {
            // A slope: earth under a sloping surface.
            const rise = (px: number) => (ty + 1) * TILE - track.slopeTop(tx, ty, px)!;
            const y0 = y + SIZE - rise(tx * TILE) * PX;
            const y1 = y + SIZE - rise((tx + 1) * TILE) * PX;
            ctx.fillStyle = th.ground;
            ctx.beginPath();
            ctx.moveTo(x, y0);
            ctx.lineTo(x + SIZE + 1, y1);
            ctx.lineTo(x + SIZE + 1, y + SIZE + 1);
            ctx.lineTo(x, y + SIZE + 1);
            ctx.fill();
            bands.push([x, y0, y1]);
            break;
          }
          case 'x': {
            const near = inside && Math.abs(inside.tx - tx) <= 3 && Math.abs(inside.ty - ty) <= 3;
            ctx.globalAlpha = near ? 0.35 : 1;
            ctx.fillStyle = th.block;
            ctx.fillRect(x, y, SIZE + 1, SIZE + 1);
            ctx.fillStyle = th.blockEdge;
            ctx.fillRect(x, y + SIZE - 8, SIZE + 1, 4);
            ctx.globalAlpha = 1;
            break;
          }
          case 'h':
            ctx.fillStyle = '#e8e8e8';
            ctx.fillRect(x + 4, y + 4, SIZE - 8, 7);
            ctx.fillStyle = '#d6453d';
            for (let k = 0; k < 3; k++) ctx.fillRect(x + 6 + k * 10, y + 4, 5, 7);
            ctx.fillStyle = '#bdbdbd';
            ctx.fillRect(x + 5, y + 11, 3, SIZE - 11);
            ctx.fillRect(x + SIZE - 8, y + 11, 3, SIZE - 11);
            break;
          case '=':
            if ((earth[tx] ?? 0) >= track.map.height) {
              // Over a hole: a log, a stone or a beam of the circuit's own, thick enough to read as
              // something to land on.
              ctx.fillStyle = th.ledge[0];
              ctx.beginPath();
              ctx.roundRect(x - 1, y, SIZE + 2, 16, th.kind === 'jungle' ? 8 : 3);
              ctx.fill();
              ctx.fillStyle = th.ledge[1];
              ctx.fillRect(x + 2, y + 3, SIZE - 4, 3);
              if (th.kind === 'mountain') {
                // A rope bridge: a plank on each tile, held by a rope at hand height.
                ctx.fillStyle = 'rgba(0,0,0,.35)';
                ctx.fillRect(x + SIZE - 2, y, 2, 16);
                ctx.strokeStyle = '#d8c59c';
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(x - 1, y - 22);
                ctx.lineTo(x + SIZE + 1, y - 22);
                ctx.moveTo(x + SIZE / 2, y - 22);
                ctx.lineTo(x + SIZE / 2, y);
                ctx.stroke();
              }
              break;
            }
            if (th.kind === 'mushroom') {
              // A shelf of mushroom cap, spotted.
              ctx.fillStyle = '#b8405e';
              ctx.beginPath();
              ctx.roundRect(x - 1, y, SIZE + 2, 11, [6, 6, 2, 2]);
              ctx.fill();
              ctx.fillStyle = 'rgba(255,240,236,.8)';
              ctx.beginPath();
              ctx.arc(x + 10 + ((tx * 7) % 18), y + 4, 2.5, 0, Math.PI * 2);
              ctx.fill();
              break;
            }
            ctx.fillStyle = '#b08d57';
            ctx.fillRect(x, y, SIZE + 1, 9);
            ctx.fillStyle = '#8a6c3f';
            ctx.fillRect(x, y + 9, SIZE + 1, 2);
            break;
          case '~':
          case 'l': {
            const top = !'~l='.includes(track.char(tx, ty - 1)); // under a floating log it is not the surface
            const [deep, surface, shine] =
              ch === '~' ? ['#2f74b5', '#4d9be0', '#a9d4f7'] : ['#b5321f', '#e8642c', '#ffd06b'];
            ctx.fillStyle = top ? surface : deep;
            ctx.fillRect(x, y, SIZE + 1, SIZE + 1);
            if (top) {
              ctx.fillStyle = shine;
              ctx.fillRect(x + ((tick >> 2) % 12), y + 3, 12, 2);
            }
            break;
          }
          case '^':
            ctx.fillStyle = '#c9ced8';
            ctx.beginPath();
            for (let k = 0; k < 3; k++) {
              ctx.moveTo(x + k * 12, y + SIZE);
              ctx.lineTo(x + k * 12 + 6, y + 8);
              ctx.lineTo(x + k * 12 + 12, y + SIZE);
            }
            ctx.fill();
            break;
          case 's':
            ctx.fillStyle = th.slow[0];
            ctx.fillRect(x, y, SIZE + 1, SIZE + 1);
            ctx.fillStyle = th.slow[1];
            for (let k = 0; k < 4; k++) ctx.fillRect(x + ((k * 11 + tx * 7) % 30) + 2, y + 6 + k * 7, 3, 2);
            break;
          case 'b':
            if (sim.solidAt(tx, ty)) {
              if (th.kind === 'mountain') this.iceBlock(x, y);
              else this.crate(x, y);
            }
            break;
          case '>':
            // A speed pad: chevrons that light up in turn.
            ctx.fillStyle = '#2c3240';
            ctx.fillRect(x, y + SIZE - 8, SIZE + 1, 8);
            for (let k = 0; k < 3; k++) {
              ctx.fillStyle = (tick >> 3) % 3 === k ? '#ffd84d' : '#8c7a3a';
              ctx.beginPath();
              ctx.moveTo(x + 4 + k * 10, y + SIZE - 22);
              ctx.lineTo(x + 12 + k * 10, y + SIZE - 15);
              ctx.lineTo(x + 4 + k * 10, y + SIZE - 8);
              ctx.fill();
            }
            break;
          case 'P':
          case 'Q':
            // A passage's way in (an opening on top) or way out (an arrow): drawn once, from its left tile.
            if (track.char(tx - 1, ty) !== ch)
              this.passage(th, x, y, ch === 'P', track.char(tx + 1, ty) === ch ? 2 : 1);
            break;
        }
      }
    }
    for (const [x, y0, y1] of bands) {
      ctx.fillStyle = th.groundTop;
      ctx.beginPath();
      ctx.moveTo(x, y0);
      ctx.lineTo(x + SIZE + 1, y1);
      ctx.lineTo(x + SIZE + 1, y1 + 12);
      ctx.lineTo(x, y0 + 12);
      ctx.fill();
      ctx.strokeStyle = th.line;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, y0 + 6);
      ctx.lineTo(x + SIZE + 1, y1 + 6);
      ctx.stroke();
    }
  }

  /** The top of the earth: a band of the surface colour, a line, and now and then a tuft or a stone. */
  private surface(th: Theme, x: number, y: number, tx: number): void {
    const { ctx } = this;
    ctx.fillStyle = th.groundTop;
    ctx.fillRect(x, y, SIZE + 1, 12);
    ctx.fillStyle = th.line;
    ctx.fillRect(x, y + 6, SIZE + 1, 2);
    const h = (tx * 2654435761) >>> 0; // a fixed pattern per column
    if (h % 5 !== 0) return;
    if (th.kind === 'jungle') {
      ctx.fillStyle = th.line;
      for (let k = 0; k < 3; k++) ctx.fillRect(x + 8 + k * 6, y - 6 + (k % 2) * 2, 3, 7 - (k % 2) * 2);
    } else if (th.kind === 'mountain') {
      // A lump of snow.
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(x + 10 + (h % 16), y + 1, 9, 5, 0, Math.PI, 0);
      ctx.fill();
    } else if (th.kind === 'mushroom') {
      // A tiny mushroom in the moss.
      const mx = x + 8 + (h % 20);
      ctx.fillStyle = '#e2dccd';
      ctx.fillRect(mx - 1, y - 6, 3, 7);
      ctx.fillStyle = h % 2 ? '#d0506e' : '#5fd0b0';
      ctx.beginPath();
      ctx.ellipse(mx + 0.5, y - 6, 5, 4, 0, Math.PI, 0);
      ctx.fill();
    } else if (th.kind === 'castle') {
      ctx.fillStyle = th.blockEdge;
      ctx.fillRect(x + 6 + (h % 17), y + 16, 10, 5);
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x + 4 + (h % 20), y + 3, 6, 2);
    }
  }

  /**
   * Holes: columns with no ground at all. They are drawn as a shaft going down into the dark from the
   * level of the ground beside them (with the castle's lava glowing far below), so it is clear that
   * there is nothing to stand on: falling in sends you back to the last checkpoint.
   */
  private holes(
    track: RaceSim['track'],
    th: Theme,
    earth: number[],
    from: number,
    to: number,
    cam: number,
  ): void {
    const { ctx } = this;
    const H = track.map.height;
    for (let tx = from; tx <= to; tx++) {
      if ((earth[tx] ?? 0) < H) continue;
      // The ground on either side: the shaft starts at the higher one.
      let l = tx;
      while (l > 0 && (earth[l] ?? 0) >= H) l--;
      let r = tx;
      while (r < earth.length - 1 && (earth[r] ?? 0) >= H) r++;
      const top = this.oy + Math.min(earth[l] ?? H, earth[r] ?? H) * SIZE;
      const x = tx * SIZE - cam;
      const shaft = ctx.createLinearGradient(0, top, 0, Math.max(top + 1, VIEW_H));
      shaft.addColorStop(0, th.hole[0]);
      shaft.addColorStop(1, th.hole[1]);
      ctx.fillStyle = shaft;
      ctx.fillRect(x, top, SIZE + 1, VIEW_H - top);
      // The walls of the hole: a shadow along the earth on either side.
      ctx.fillStyle = 'rgba(0,0,0,.4)';
      if ((earth[tx - 1] ?? 0) < H) ctx.fillRect(x, top, 7, VIEW_H - top);
      if ((earth[tx + 1] ?? 0) < H) ctx.fillRect(x + SIZE - 6, top, 7, VIEW_H - top);
    }
  }

  /**
   * The back wall of the caves: the air under rock (a cave's passages, under its roof and under its
   * upper floor) is drawn dark, so a passage reads as inside the hill.
   */
  private caves(
    track: RaceSim['track'],
    wall: string,
    earth: number[],
    from: number,
    to: number,
    rows: number[],
    cam: number,
  ): void {
    const { ctx } = this;
    ctx.fillStyle = wall;
    for (let tx = from; tx <= to; tx++) {
      let roof = false;
      const top = earth[tx] ?? 0;
      for (let ty = 0; ty < Math.min(top, rows[1]! + 1); ty++) {
        const ch = track.char(tx, ty);
        if (ch === '#') roof = true;
        else if (roof && ty >= rows[0]!)
          ctx.fillRect(tx * SIZE - cam, this.oy + ty * SIZE, SIZE + 1, SIZE + 1);
      }
    }
  }

  /** The earth's top row in every column of this circuit (worked out once per circuit). */
  private earthOf(sim: RaceSim): number[] {
    const track = sim.track;
    if (this.earth?.id === track.data.id) return this.earth.top;
    const top: number[] = [];
    for (let tx = 0; tx < track.map.width; tx++) {
      let ty = track.map.height - 1;
      while (ty > 0 && '#jsiuUDd'.includes(track.char(tx, ty - 1))) ty--;
      top.push('#jsi'.includes(track.char(tx, track.map.height - 1)) ? ty : track.map.height);
    }
    this.earth = { id: track.data.id, top };
    return top;
  }

  private spring(x: number, y: number): void {
    const { ctx } = this;
    ctx.strokeStyle = '#d0d6e0';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let k = 0; k < 4; k++) {
      ctx.moveTo(x + 8, y - 2 - k * 4);
      ctx.lineTo(x + SIZE - 8, y - 4 - k * 4);
    }
    ctx.stroke();
    ctx.fillStyle = '#e04a4a';
    ctx.fillRect(x + 4, y - 20, SIZE - 8, 5);
  }

  /**
   * A passage's way in or out, `n` tiles wide, in the circuit's own look: a trapdoor on the track, a
   * well in the castle, a hollow log in the jungle, an ice chimney on the mountain, a hollow mushroom
   * in the caves. The way in shows a dark opening on top (land on it); the way out an arrow.
   */
  private passage(th: Theme, x: number, y: number, entrance: boolean, n: number): void {
    const { ctx } = this;
    const [body, edge] = (
      {
        stadium: ['#8b95a3', '#5c6673'],
        castle: ['#8d8778', '#5e594d'],
        jungle: ['#8a5a32', '#5e3a1c'],
        mountain: ['#bfe3f3', '#7fb6d2'],
        mushroom: ['#e8dfcc', '#b8a988'],
      } as const
    )[th.kind];
    const w = n * SIZE;
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.roundRect(x + 2, y + 6, w - 4, SIZE - 6, [10, 10, 2, 2]);
    ctx.fill();
    ctx.strokeStyle = edge;
    ctx.lineWidth = 3;
    ctx.stroke();
    if (th.kind === 'castle' || th.kind === 'stadium') {
      ctx.strokeStyle = edge;
      ctx.lineWidth = 2;
      for (let k = 1; k < 3; k++) {
        ctx.beginPath();
        ctx.moveTo(x + 4, y + 6 + (k * (SIZE - 6)) / 3);
        ctx.lineTo(x + w - 4, y + 6 + (k * (SIZE - 6)) / 3);
        ctx.stroke();
      }
    }
    if (entrance) {
      // The opening on top.
      ctx.fillStyle = '#120d18';
      ctx.beginPath();
      ctx.ellipse(x + w / 2, y + 10, w / 2 - 12, 7, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = edge;
      ctx.beginPath();
      ctx.moveTo(x + w / 2, y + 14);
      ctx.lineTo(x + w / 2 + 12, y + 30);
      ctx.lineTo(x + w / 2 - 12, y + 30);
      ctx.fill();
    }
  }

  /** A spring in the mushroom forest: a big bouncy mushroom. */
  private mushroomSpring(x: number, y: number): void {
    const { ctx } = this;
    ctx.fillStyle = '#e8dfcc';
    ctx.fillRect(x + SIZE / 2 - 5, y - 14, 10, 14);
    ctx.fillStyle = '#d0405e';
    ctx.beginPath();
    ctx.ellipse(x + SIZE / 2, y - 12, SIZE * 0.62, 13, 0, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#fff3f0';
    for (const [dx, dy] of [
      [-12, -16],
      [0, -21],
      [12, -16],
    ] as const) {
      ctx.beginPath();
      ctx.arc(x + SIZE / 2 + dx, y + dy, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** On the mountain the heavy runner smashes blocks of ice instead of crates. */
  private iceBlock(x: number, y: number): void {
    const { ctx } = this;
    ctx.fillStyle = '#b9e2f4';
    ctx.fillRect(x + 1, y + 1, SIZE - 2, SIZE - 2);
    ctx.strokeStyle = '#7fb6d2';
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 2, y + 2, SIZE - 4, SIZE - 4);
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.beginPath();
    ctx.moveTo(x + 6, y + SIZE - 10);
    ctx.lineTo(x + SIZE - 12, y + 6);
    ctx.lineTo(x + SIZE - 6, y + 6);
    ctx.lineTo(x + 12, y + SIZE - 6);
    ctx.fill();
  }

  private crate(x: number, y: number): void {
    const { ctx } = this;
    ctx.fillStyle = '#9a6a3a';
    ctx.fillRect(x + 1, y + 1, SIZE - 2, SIZE - 2);
    ctx.strokeStyle = '#6e4a26';
    ctx.lineWidth = 3;
    ctx.strokeRect(x + 3, y + 3, SIZE - 6, SIZE - 6);
    ctx.beginPath();
    ctx.moveTo(x + 4, y + 4);
    ctx.lineTo(x + SIZE - 4, y + SIZE - 4);
    ctx.moveTo(x + SIZE - 4, y + 4);
    ctx.lineTo(x + 4, y + SIZE - 4);
    ctx.stroke();
  }

  /** Coins (your own taken ones are gone; each runner takes each coin once) and item boxes. */
  private pickups(sim: RaceSim, cam: number, me: Runner | undefined): void {
    const { ctx } = this;
    const s = sim.state;
    const spin = Math.abs(Math.sin(s.tick / 12));
    sim.track.coins.forEach((c, i) => {
      const x = c.x * PX - cam;
      if (x < -20 || x > VIEW_W + 20 || me?.taken.includes(i)) return;
      ctx.fillStyle = '#ffd84d';
      ctx.beginPath();
      ctx.ellipse(x, this.oy + c.y * PX, 2 + 7 * spin, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#b8921f';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    });
    sim.track.boxes.forEach((b, i) => {
      const x = b.x * PX - cam;
      if (x < -30 || x > VIEW_W + 30 || s.boxes[i]! > s.tick) return;
      const y = this.oy + b.y * PX + Math.sin(s.tick / 10 + i) * 3;
      ctx.fillStyle = '#f0a020';
      ctx.beginPath();
      ctx.roundRect(x - 15, y - 15, 30, 30, 5);
      ctx.fill();
      ctx.strokeStyle = '#a86400';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = '900 20px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('?', x, y + 7);
    });
  }

  private movers(sim: RaceSim, cam: number): void {
    const { ctx } = this;
    sim.track.movers.forEach((m, i) => {
      const at = sim.moverNow(i);
      const x = at.x * PX - cam;
      const w = m.w * SIZE;
      if (x > VIEW_W || x + w < 0) return;
      const y = this.oy + at.y * PX;
      if (m.spikes) {
        // A crusher: its chain up out of sight, and its spiked underside.
        ctx.strokeStyle = '#5a6070';
        ctx.lineWidth = 3;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(x + w / 2, y);
        ctx.lineTo(x + w / 2, Math.min(y, this.oy) - 10);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#c9ced8';
        const sy = y + MOVER_H * PX;
        // Spikes 20 wide, as many as fit, the row centred under the block.
        const spikes = Math.max(1, Math.floor((w - 8) / 20));
        const from = x + (w - spikes * 20) / 2;
        for (let k = 0; k < spikes; k++) {
          ctx.beginPath();
          ctx.moveTo(from + k * 20, sy);
          ctx.lineTo(from + k * 20 + 10, sy + SPIKE_H * PX);
          ctx.lineTo(from + k * 20 + 20, sy);
          ctx.fill();
        }
      }
      ctx.fillStyle = m.spikes ? '#6a7080' : '#8a95a8';
      ctx.fillRect(x, y, w, MOVER_H * PX + 2);
      ctx.fillStyle = '#c7cfdc';
      ctx.fillRect(x, y, w, 3);
    });
  }

  private enemies(sim: RaceSim, cam: number, theme: Theme): void {
    const { ctx } = this;
    sim.track.enemies.forEach((_, i) => {
      const e = sim.enemyNow(i);
      if (!e) return;
      const x = e.x * PX - cam;
      const y = this.oy + e.y * PX;
      const w = ENEMY_W * PX;
      const h = ENEMY_H * PX;
      if (x > VIEW_W || x + w < 0) return;
      const [skin, eyes] = theme.enemy ?? ['#7a3fb0', '#fff'];
      if (e.spikes) {
        // A spiker with its spikes out: landing on it hurts.
        ctx.fillStyle = '#f2f2f2';
        for (let k = 0; k < 4; k++) {
          ctx.beginPath();
          ctx.moveTo(x + 6 + k * ((w - 12) / 4), y + 8);
          ctx.lineTo(x + 6 + (k + 0.5) * ((w - 12) / 4), y - 12);
          ctx.lineTo(x + 6 + (k + 1) * ((w - 12) / 4), y + 8);
          ctx.fill();
        }
      } else if (sim.track.enemies[i]!.kind === 'spiker') {
        // Its spikes tucked in: small bumps on its back.
        ctx.fillStyle = 'rgba(255,255,255,.6)';
        for (let k = 0; k < 4; k++) ctx.fillRect(x + 10 + k * ((w - 20) / 4), y + 1, 5, 4);
      }
      ctx.fillStyle = skin;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, [h * 0.6, h * 0.6, 4, 4]);
      ctx.fill();
      ctx.fillStyle = eyes;
      const ex = x + w / 2 + e.face * w * 0.2;
      ctx.fillRect(ex - 6, y + 6, 4, 6);
      ctx.fillRect(ex + 2, y + 6, 4, 6);
      ctx.fillStyle = '#2a1640';
      ctx.fillRect(x + 2, y + h - 3, w - 4, 3);
    });
  }

  /** Mines and fireballs. */
  private items(s: RaceState, cam: number): void {
    const { ctx } = this;
    for (const m of s.mines) {
      const x = m.x * PX - cam;
      const y = this.oy + m.y * PX;
      ctx.fillStyle = '#2a2f3a';
      ctx.beginPath();
      ctx.arc(x, y - 6, 8, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = s.tick >= m.armed && (s.tick >> 3) % 2 ? '#ff4040' : '#7a2020';
      ctx.fillRect(x - 2, y - 14, 4, 4);
    }
    for (const b of s.fireballs) {
      const x = b.x * PX - cam;
      const y = this.oy + b.y * PX;
      ctx.fillStyle = '#ffb020';
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ff5a1f';
      ctx.beginPath();
      ctx.arc(x - Math.sign(b.vx) * 5, y, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** Coins dropped by a hit: gold, spinning, blinking before they vanish. */
  private loose(s: RaceState, cam: number): void {
    const { ctx } = this;
    for (const c of s.loose) {
      const left = LOOSE_LIFE - (s.tick - c.at);
      if (left < 90 && (s.tick >> 2) % 2) continue;
      const x = c.x * PX - cam;
      const y = this.oy + c.y * PX;
      const spin = Math.abs(Math.cos((s.tick + c.at) / 6));
      ctx.fillStyle = '#ffd84d';
      ctx.beginPath();
      ctx.ellipse(x, y, 4 + 6 * spin, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#b8901c';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  /** Seekers: a glowing orb with a tail, flying after its runner. */
  private seekers(s: RaceState, cam: number): void {
    const { ctx } = this;
    for (const k of s.seekers) {
      const x = k.x * PX - cam;
      const y = this.oy + k.y * PX;
      ctx.fillStyle = 'rgba(197,107,255,.25)';
      ctx.beginPath();
      ctx.arc(x, y, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#c56bff';
      ctx.beginPath();
      ctx.arc(x, y, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x + 3, y - 3, 3, 0, Math.PI * 2);
      ctx.fill();
      for (let n = 1; n <= 3; n++) {
        ctx.fillStyle = `rgba(197,107,255,${0.5 - n * 0.12})`;
        ctx.beginPath();
        ctx.arc(x - n * 9, y + Math.sin((s.tick + n * 5) / 4) * 3, 7 - n * 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /** Two runners swapped places: a puff of smoke where each one was. */
  private puffs(s: RaceState, cam: number): void {
    const { ctx } = this;
    for (const p of s.puffs) {
      const f = (s.tick - p.at) / PUFF_TIME;
      const x = p.x * PX - cam;
      const y = this.oy + p.y * PX;
      ctx.fillStyle = `rgba(235,235,245,${0.8 * (1 - f)})`;
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(x + Math.cos(a) * 22 * f, y + Math.sin(a) * 16 * f, 10 + 8 * f, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /** Mines going off: a flash and a ring that grows to the blast's reach and fades. */
  private blasts(s: RaceState, cam: number): void {
    const { ctx } = this;
    for (const b of s.blasts) {
      const f = (s.tick - b.at) / BLAST_TIME;
      const x = b.x * PX - cam;
      const y = this.oy + (b.y - 10) * PX;
      const r = MINE_BLAST * PX * (0.3 + 0.7 * f);
      ctx.fillStyle = `rgba(255,150,40,${0.55 * (1 - f)})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(255,240,180,${1 - f})`;
      ctx.beginPath();
      ctx.arc(x, y, r * 0.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `rgba(80,40,20,${0.6 * (1 - f)})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  /** Comets: a warning over the runner they are going for, then the comet falling on it. */
  private comets(s: RaceState, cam: number, at: Map<string, { x: number; y: number }>): void {
    const { ctx } = this;
    for (const c of s.comets) {
      const p = at.get(c.target);
      const r = s.runners[c.target];
      if (!p || !r) continue;
      const x = (p.x + BODIES[r.body].w / 2) * PX - cam;
      const head = this.oy + p.y * PX;
      const left = c.hit - s.tick;
      if ((s.tick >> 3) % 2) {
        ctx.strokeStyle = '#ff4040';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(x, head - 26, 12, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (left < 30) {
        const y = head - 20 - left * 12;
        ctx.fillStyle = '#ffe680';
        star(ctx, x, y, 12);
        ctx.strokeStyle = 'rgba(255,230,128,.5)';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(x, y - 10);
        ctx.lineTo(x - 20, y - 70);
        ctx.stroke();
      }
    }
  }

  private gates(sim: RaceSim, cam: number, passed: number): void {
    const { ctx } = this;
    sim.track.gates.forEach((g, i) => {
      const x = g.x * PX - cam;
      if (x < -60 || x > VIEW_W + 60) return;
      const foot = this.oy + g.spawnY * PX;
      if (i === 0) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x - 2, foot - 4, 4, 4);
        return;
      }
      const last = i === sim.track.gates.length - 1;
      ctx.fillStyle = '#e8e8e8';
      ctx.fillRect(x - 2, foot - 150, 4, 150);
      if (last) {
        // Chequered banner over the finish.
        for (let k = 0; k < 6; k++)
          for (let j = 0; j < 3; j++) {
            ctx.fillStyle = (k + j) % 2 ? '#111' : '#fff';
            ctx.fillRect(x + 2 + k * 8, foot - 150 + j * 8, 8, 8);
          }
      } else {
        ctx.fillStyle = i <= passed ? '#4cc36b' : '#f2c230';
        ctx.beginPath();
        ctx.moveTo(x + 2, foot - 150);
        ctx.lineTo(x + 40, foot - 138);
        ctx.lineTo(x + 2, foot - 126);
        ctx.fill();
      }
    });
  }

  /** A runner: a rounded body in the player's colour, eyes looking where it goes, legs that move. */
  private runner(
    r: Runner,
    tick: number,
    x: number,
    y: number,
    look: Look,
    mine: boolean,
    stride: number | null,
  ): void {
    const { ctx } = this;
    const b = BODIES[r.body];
    const w = b.w * PX;
    const h = b.h * PX;
    if (x < -w - 80 || x > VIEW_W + 80) return;
    ctx.save();
    if (r.respawn > 0 && tick % 8 < 4) ctx.globalAlpha = 0.35;
    else if (r.finish >= 0) ctx.globalAlpha = 0.5; // past the finish: a ghost, nobody's obstacle
    if (tick < r.turboUntil) {
      // Speed lines behind.
      ctx.strokeStyle = 'rgba(255,255,255,.7)';
      ctx.lineWidth = 2;
      for (let k = 0; k < 3; k++) {
        ctx.beginPath();
        ctx.moveTo(x + w / 2 - r.face * (w / 2 + 6), y + h * (0.3 + k * 0.2));
        ctx.lineTo(x + w / 2 - r.face * (w / 2 + 26), y + h * (0.3 + k * 0.2));
        ctx.stroke();
      }
    }
    if (tick < r.rocketUntil) {
      // A rocket on the back, with its flame.
      const bx = x + w / 2 - r.face * (w / 2 + 4);
      const by = y + h * 0.35;
      ctx.fillStyle = '#d0d6e0';
      ctx.fillRect(bx - 5, by - 4, 10, h * 0.4);
      ctx.fillStyle = tick % 6 < 3 ? '#ffb020' : '#ff5a1f';
      ctx.beginPath();
      ctx.moveTo(bx - 5, by + h * 0.4 - 4);
      ctx.lineTo(bx, by + h * 0.4 + 10 + (tick % 4) * 3);
      ctx.lineTo(bx + 5, by + h * 0.4 - 4);
      ctx.fill();
    }
    if (tick < r.magnetUntil) {
      // The magnet's reach, a faint pulsing ring.
      ctx.strokeStyle = `rgba(255,90,90,${0.25 + 0.15 * Math.sin(tick / 5)})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 8]);
      ctx.beginPath();
      ctx.arc(x + w / 2, y + h / 2, MAGNET_REACH * PX * (0.9 + 0.1 * Math.sin(tick / 5)), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (tick < r.doubleUntil && !r.airJumped) {
      ctx.fillStyle = 'rgba(255,255,255,.75)'; // little wings: a jump left in the air
      ctx.beginPath();
      ctx.ellipse(x + w / 2 - r.face * (w / 2 + 4), y + h * 0.35, 8, 4, -0.5 * r.face, 0, Math.PI * 2);
      ctx.fill();
    }
    const starred = tick < r.starUntil;
    if (starred) {
      // The star: a glow changing colour around the runner.
      ctx.save();
      ctx.shadowColor = `hsl(${(tick * 12) % 360},100%,65%)`;
      ctx.shadowBlur = 22;
    }
    drawFigure(ctx, r.body, look.color, x, y, 1, r.face, stride === null ? null : stride / 18, mine);
    if (starred) {
      ctx.restore();
      // Star sparkles all around it, twinkling.
      for (let k = 0; k < 6; k++) {
        const a = tick / 9 + k * 1.05;
        const d = 0.65 + 0.2 * Math.sin(tick / 4 + k);
        ctx.fillStyle = `hsl(${(tick * 12 + k * 60) % 360},100%,75%)`;
        star(
          ctx,
          x + w / 2 + Math.cos(a) * (w / 2 + 14) * d * 1.4,
          y + h / 2 + Math.sin(a) * (h / 2 + 10) * d,
          3 + ((tick + k * 3) % 8 < 4 ? 2 : 0),
        );
      }
    }
    if (tick < r.slowUntil) {
      // Struck by lightning: little sparks crackling over it.
      ctx.strokeStyle = '#fff36b';
      ctx.lineWidth = 2;
      for (let k = 0; k < 2; k++) {
        const sx = x + ((tick * 7 + k * 23) % Math.max(1, Math.round(w)));
        const sy = y + ((tick * 5 + k * 31) % Math.max(1, Math.round(h)));
        ctx.beginPath();
        ctx.moveTo(sx, sy - 6);
        ctx.lineTo(sx - 4, sy);
        ctx.lineTo(sx + 3, sy);
        ctx.lineTo(sx - 1, sy + 7);
        ctx.stroke();
      }
    }
    const shield = r.shieldUntil - tick;
    if (shield > 0 && (shield > HZ || tick % 10 < 6)) {
      // A bubble around the runner while the shield lasts (it blinks in its last second).
      const cx = x + w / 2;
      const cy = y + h / 2;
      const rad = Math.max(w, h) / 2 + 10;
      ctx.fillStyle = 'rgba(120,210,255,.18)';
      ctx.strokeStyle = 'rgba(150,225,255,.9)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(cx, cy, Math.max(rad * 0.75, w / 2 + 12), rad, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,.7)';
      ctx.beginPath();
      ctx.ellipse(cx - w / 4, cy - rad * 0.55, 6, 3, -0.6, 0, Math.PI * 2);
      ctx.fill();
    }
    if (r.stun > 0) {
      ctx.fillStyle = '#ffe680'; // stars over a stunned runner
      for (let k = 0; k < 3; k++)
        star(
          ctx,
          x + w / 2 + Math.cos(tick / 6 + k * 2.1) * 14,
          y - 18 + Math.sin(tick / 6 + k * 2.1) * 4,
          4,
        );
    }
    // Name.
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,.55)';
    ctx.strokeText(look.name, x + w / 2, y - 6);
    ctx.fillStyle = '#fff';
    ctx.fillText(look.name, x + w / 2, y - 6);
    ctx.restore();
  }

  /** The race bar: the whole circuit as a line, its gates, and a dot per runner. */
  private bar(f: Frame, at: Map<string, { x: number; y: number }>): void {
    const { ctx } = this;
    const gates = f.sim.track.gates;
    const x0 = 24;
    const x1 = VIEW_W - 24;
    const finish = gates.at(-1)!.x;
    const px = (wx: number) => x0 + Math.max(0, Math.min(1, wx / finish)) * (x1 - x0);
    ctx.fillStyle = 'rgba(10,14,22,.55)';
    ctx.fillRect(x0 - 10, 8, x1 - x0 + 20, 22);
    ctx.fillStyle = '#e8eef6';
    ctx.fillRect(x0, 18, x1 - x0, 3);
    for (const g of gates.slice(1)) {
      ctx.fillStyle = g === gates.at(-1) ? '#ffffff' : '#f2c230';
      ctx.fillRect(px(g.x) - 1, 13, 3, 13);
    }
    for (const id of f.sim.state.order) {
      const r = f.sim.state.runners[id]!;
      if (r.gone) continue;
      const p = at.get(id)!;
      ctx.fillStyle = f.looks.get(id)?.color ?? '#aaa';
      ctx.beginPath();
      ctx.arc(px(p.x + BODIES[r.body].w / 2), 19.5, id === f.me ? 6 : 4.5, 0, Math.PI * 2);
      ctx.fill();
      if (id === f.me) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  }

  /** Place, time, coins and the two item slots, top left (the bottom corners are for touch buttons). */
  private hud(f: Frame): void {
    const { ctx } = this;
    const s = f.sim.state;
    const me = s.runners[f.me];
    if (!me) return;
    const place = standings(s).indexOf(f.me) + 1;
    const time =
      s.phase === 'countdown' ? 0 : (me.finish >= 0 ? me.finish : s.end >= 0 ? s.end : s.tick) - s.start;
    const k = this.hudScale;
    ctx.save();
    ctx.scale(k, k); // from the top left corner
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(10,14,22,.6)';
    ctx.beginPath();
    ctx.roundRect(14, 38, 250, 48, 8);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = '800 30px system-ui, sans-serif';
    if (place > 0) ctx.fillText(ordinal(place), 24, 73);
    ctx.font = '600 14px system-ui, sans-serif';
    ctx.fillStyle = '#cfd8e6';
    ctx.fillText(`/ ${inRace(s).length}`, 86, 73);
    ctx.fillText(seconds(Math.max(0, time), HZ), 124, 73);
    ctx.fillStyle = '#ffd84d';
    ctx.beginPath();
    ctx.arc(200, 68, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(String(me.coins), 212, 73);
    ctx.restore();
    ctx.save();
    ctx.translate(VIEW_W, 0); // from the top right corner
    ctx.scale(k, k);
    ctx.translate(-VIEW_W, 0);
    this.itemSlots(me.items, f.actionKey);
    ctx.restore();
    // Countdown and start.
    if (s.phase === 'countdown' || (s.phase === 'race' && s.tick - s.start < 40)) {
      const left = Math.ceil((COUNTDOWN - s.tick) / HZ);
      const text = s.phase === 'countdown' ? String(Math.max(1, left)) : t('GO!', '¡YA!');
      this.banner(text, VIEW_H / 2, 96, s.phase === 'countdown' ? '#ffffff' : '#ffd84d');
    }
    if (s.comets.some((c) => c.target === f.me) && (s.tick >> 3) % 2)
      this.banner(t('Comet coming!', '¡Viene un cometa!'), 90 + 40 * k, 30 * k, '#ff6060');
    else if (s.seekers.some((sk) => sk.target === f.me) && (s.tick >> 3) % 2)
      this.banner(t('A seeker is after you!', '¡Te persigue un buscador!'), 90 + 40 * k, 30 * k, '#d08bff');
    else if (me.slowUntil > s.tick && (s.tick >> 3) % 2)
      this.banner(t('Struck by lightning!', '¡Te ha caído un rayo!'), 90 + 40 * k, 30 * k, '#fff36b');
    if (me.finish >= 0 && s.phase !== 'done')
      this.banner(t('Finished!', '¡Meta!'), 90 + 40 * k, 34 * k, '#ffd84d');
    // The last call: the podium is complete and the rest have a minute. Small under the place, out of
    // the way; big in the middle for its last ten seconds.
    if (s.closeAt >= 0 && s.phase === 'race') {
      const left = Math.max(0, Math.ceil((s.closeAt - s.tick) / HZ));
      if (left > 10) {
        const text = `${t('Ends in', 'Fin en')} ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
        ctx.save();
        ctx.scale(k, k);
        ctx.font = '700 13px system-ui, sans-serif';
        const w = ctx.measureText(text).width + 22;
        ctx.fillStyle = 'rgba(10,14,22,.6)';
        ctx.beginPath();
        ctx.roundRect(14, 92, w, 24, 12);
        ctx.fill();
        ctx.fillStyle = '#ffd84d';
        ctx.textAlign = 'left';
        ctx.fillText(text, 25, 109);
        ctx.restore();
      } else
        this.banner(
          me.finish >= 0
            ? t(`Race ends in ${left} s`, `La carrera acaba en ${left} s`)
            : t(`Finish in ${left} s!`, `¡Llega en ${left} s!`),
          me.finish >= 0 ? 90 + 80 * k : 90 + 40 * k,
          (left <= 5 && me.finish < 0 ? 44 : 34) * k,
          left <= 5 && me.finish < 0 ? '#ff6060' : '#ffffff',
        );
    }
  }

  /**
   * The item frame, top right: "Items" and two slots in a queue. The first slot is bigger and carries
   * the action key: that is the item the key uses; the second one moves up after it. Empty slots
   * show a faint box, so it is clear what can go there.
   */
  private itemSlots(items: readonly ItemId[], key = ''): void {
    const { ctx } = this;
    const x = VIEW_W - 150;
    const y = 38;
    ctx.fillStyle = 'rgba(10,14,22,.6)';
    ctx.beginPath();
    ctx.roundRect(x, y, 136, 76, 8);
    ctx.fill();
    ctx.fillStyle = '#cfd8e6';
    ctx.font = '600 11px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(t('ITEMS', 'OBJETOS'), x + 10, y + 15);
    const slots = [
      { sx: x + 10, sy: y + 22, size: 48 },
      { sx: x + 72, sy: y + 30, size: 38 },
    ];
    slots.forEach(({ sx, sy, size }, k) => {
      ctx.fillStyle = 'rgba(255,255,255,.08)';
      ctx.beginPath();
      ctx.roundRect(sx, sy, size, size, 6);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = k === 0 ? '#ffd84d' : '#7a8598';
      ctx.setLineDash(items[k] ? [] : [4, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
      const item = items[k];
      if (item) {
        ctx.save();
        ctx.translate(sx + size / 2, sy + size / 2);
        const scale = size / 36;
        ctx.scale(scale, scale);
        itemIcon(ctx, item, 0, 0);
        ctx.restore();
      } else {
        ctx.fillStyle = 'rgba(255,255,255,.18)';
        ctx.font = `800 ${Math.round(size * 0.5)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText('?', sx + size / 2, sy + size * 0.68);
      }
    });
    // The key that uses the first item, on its corner.
    if (key) {
      ctx.font = '700 11px system-ui, sans-serif';
      const w = Math.max(18, ctx.measureText(key).width + 8);
      ctx.fillStyle = '#ffd84d';
      ctx.beginPath();
      ctx.roundRect(x + 10 + 48 - w + 4, y + 22 + 48 - 12, w, 16, 4);
      ctx.fill();
      ctx.fillStyle = '#1b1f27';
      ctx.textAlign = 'center';
      ctx.fillText(key, x + 10 + 48 - w / 2 + 4, y + 22 + 48);
    }
    ctx.fillStyle = '#7a8598';
    ctx.font = '700 14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('‹', x + 66, y + 54); // the second moves up to the first
  }

  private banner(text: string, y: number, size: number, color: string): void {
    const { ctx } = this;
    ctx.textAlign = 'center';
    ctx.font = `900 ${size}px system-ui, sans-serif`;
    ctx.lineWidth = Math.max(4, size / 12);
    ctx.strokeStyle = 'rgba(0,0,0,.45)';
    ctx.strokeText(text, VIEW_W / 2, y);
    ctx.fillStyle = color;
    ctx.fillText(text, VIEW_W / 2, y);
  }
}

/**
 * A runner's figure at `scale` (1 = race size): a rounded body in its colour, legs, eyes looking
 * towards `face`. `step` is how far its legs are into a stride (radians), or null standing still.
 * Menus use it too, to show the runners big.
 */
export function drawFigure(
  ctx: CanvasRenderingContext2D,
  body: BodyId,
  color: string,
  x: number,
  y: number,
  scale: number,
  face: number,
  step: number | null,
  outline = false,
): void {
  const b = BODIES[body];
  const w = b.w * PX * scale;
  const h = b.h * PX * scale;
  const leg = Math.min(8 * scale, h * 0.2);
  const swing = (step === null ? 3 : Math.sin(step) * 4) * scale;
  ctx.strokeStyle = '#2a2f3a';
  ctx.lineWidth = 3 * scale;
  ctx.beginPath();
  ctx.moveTo(x + w * 0.35, y + h - leg);
  ctx.lineTo(x + w * 0.35 + swing, y + h);
  ctx.moveTo(x + w * 0.65, y + h - leg);
  ctx.lineTo(x + w * 0.65 - swing, y + h);
  ctx.stroke();
  const metal = METALS[color];
  if (metal) {
    const g = ctx.createLinearGradient(x, y, x + w, y + h - leg);
    g.addColorStop(0, metal[0]);
    g.addColorStop(0.35, metal[1]);
    g.addColorStop(0.55, metal[2]);
    g.addColorStop(1, metal[3]);
    ctx.fillStyle = g;
  } else ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h - leg, Math.min(w, h) * (body === 'short' ? 0.5 : 0.3));
  ctx.fill();
  if (metal) {
    // The gleam: a bright slanted band crossing the body, then a pause (only the look moves).
    ctx.save();
    ctx.clip();
    const cycle = (performance.now() % 2400) / 1400;
    if (cycle < 1) {
      const bx = x - w + cycle * (w * 3);
      const shine = ctx.createLinearGradient(bx, y, bx + w * 0.6, y + h);
      shine.addColorStop(0, 'rgba(255,255,255,0)');
      shine.addColorStop(0.5, 'rgba(255,255,255,.75)');
      shine.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = shine;
      ctx.fillRect(x, y, w, h);
    }
    ctx.restore();
  }
  ctx.lineWidth = (outline ? 3 : 1.5) * scale;
  ctx.strokeStyle = outline ? '#ffffff' : 'rgba(0,0,0,.45)';
  ctx.stroke();
  if (body === 'heavy') {
    ctx.fillStyle = 'rgba(0,0,0,.18)';
    ctx.fillRect(x + 3 * scale, y + h * 0.45, w - 6 * scale, 5 * scale); // a belt
  }
  const ey = y + Math.min(12 * scale, h * 0.22);
  const ex = x + w / 2 + face * w * 0.18;
  for (const dx of [-5, 5]) {
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(ex + dx * scale, ey, 4 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1b1f27';
    ctx.beginPath();
    ctx.arc(ex + (dx + face * 1.5) * scale, ey, 2 * scale, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** A five-pointed star. */
function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + (k * Math.PI) / 5;
    const d = k % 2 ? r * 0.45 : r;
    ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
  }
  ctx.fill();
}

/** The icon of an item in a HUD slot. */
function itemIcon(ctx: CanvasRenderingContext2D, item: ItemId, x: number, y: number): void {
  switch (item) {
    case 'coins':
      ctx.fillStyle = '#ffd84d';
      for (const [dx, dy] of [
        [-5, 4],
        [5, 4],
        [0, -5],
      ] as const) {
        ctx.beginPath();
        ctx.arc(x + dx, y + dy, 6, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    case 'mine':
      ctx.fillStyle = '#2a2f3a';
      ctx.beginPath();
      ctx.arc(x, y + 4, 11, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = '#ff4040';
      ctx.fillRect(x - 2, y - 10, 4, 5);
      break;
    case 'double':
      ctx.fillStyle = '#ffffff';
      for (const dy of [-6, 4]) {
        ctx.beginPath();
        ctx.moveTo(x - 9, y + dy + 6);
        ctx.lineTo(x, y + dy - 4);
        ctx.lineTo(x + 9, y + dy + 6);
        ctx.fill();
      }
      break;
    case 'fireball':
      ctx.fillStyle = '#ff5a1f';
      ctx.beginPath();
      ctx.arc(x - 3, y, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffb020';
      ctx.beginPath();
      ctx.arc(x + 2, y, 6, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'turbo':
      // Two arrows forward.
      ctx.fillStyle = '#5ef0b4';
      for (const dx of [-7, 3]) {
        ctx.beginPath();
        ctx.moveTo(x + dx - 4, y - 11);
        ctx.lineTo(x + dx + 6, y);
        ctx.lineTo(x + dx - 4, y + 11);
        ctx.lineTo(x + dx - 1, y);
        ctx.fill();
      }
      break;
    case 'comet':
      // A ball of fire with its tail.
      ctx.fillStyle = 'rgba(255,200,90,.6)';
      ctx.beginPath();
      ctx.moveTo(x + 3, y - 9);
      ctx.lineTo(x - 13, y - 13);
      ctx.lineTo(x - 3, y + 9);
      ctx.fill();
      ctx.fillStyle = '#ff8a3c';
      ctx.beginPath();
      ctx.arc(x + 3, y + 3, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffe0a0';
      ctx.beginPath();
      ctx.arc(x + 5, y + 1, 4, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'star':
      ctx.fillStyle = '#ffe14d';
      star(ctx, x, y, 13);
      ctx.fillStyle = '#fff8d0'; // a shine
      star(ctx, x - 2, y - 2, 4);
      break;
    case 'bolt':
      ctx.fillStyle = '#fff36b';
      ctx.strokeStyle = '#c9a400';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x + 3, y - 14);
      ctx.lineTo(x - 8, y + 2);
      ctx.lineTo(x - 1, y + 2);
      ctx.lineTo(x - 4, y + 14);
      ctx.lineTo(x + 8, y - 3);
      ctx.lineTo(x + 1, y - 3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    case 'magnet':
      ctx.strokeStyle = '#e8384f';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(x, y - 1, 8, Math.PI, 0);
      ctx.moveTo(x - 8, y - 1);
      ctx.lineTo(x - 8, y + 8);
      ctx.moveTo(x + 8, y - 1);
      ctx.lineTo(x + 8, y + 8);
      ctx.stroke();
      ctx.fillStyle = '#e8edf5';
      ctx.fillRect(x - 11, y + 7, 6, 5);
      ctx.fillRect(x + 5, y + 7, 6, 5);
      break;
    case 'swap':
      // Two arrows, one each way.
      ctx.strokeStyle = '#7fd4ff';
      ctx.fillStyle = '#7fd4ff';
      ctx.lineWidth = 3;
      for (const [dy, dir] of [
        [-5, 1],
        [5, -1],
      ] as const) {
        ctx.beginPath();
        ctx.moveTo(x - 9 * dir, y + dy);
        ctx.lineTo(x + 5 * dir, y + dy);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x + 11 * dir, y + dy);
        ctx.lineTo(x + 4 * dir, y + dy - 5);
        ctx.lineTo(x + 4 * dir, y + dy + 5);
        ctx.fill();
      }
      break;
    case 'rocket':
      ctx.fillStyle = '#ff5a1f';
      ctx.beginPath();
      ctx.moveTo(x - 12, y + 5);
      ctx.lineTo(x - 18, y);
      ctx.lineTo(x - 12, y - 5);
      ctx.fill();
      ctx.fillStyle = '#d0d6e0';
      ctx.beginPath();
      ctx.moveTo(x - 12, y - 6);
      ctx.lineTo(x + 6, y - 6);
      ctx.lineTo(x + 14, y);
      ctx.lineTo(x + 6, y + 6);
      ctx.lineTo(x - 12, y + 6);
      ctx.fill();
      ctx.fillStyle = '#e8384f';
      ctx.fillRect(x - 12, y - 10, 5, 20);
      ctx.fillStyle = '#5ab0ff';
      ctx.beginPath();
      ctx.arc(x + 3, y, 3, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'shield':
      ctx.fillStyle = 'rgba(120,210,255,.3)';
      ctx.strokeStyle = '#96e1ff';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(x, y, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,.8)';
      ctx.beginPath();
      ctx.ellipse(x - 4, y - 5, 4, 2, -0.6, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'seeker':
      ctx.fillStyle = 'rgba(197,107,255,.35)';
      ctx.beginPath();
      ctx.arc(x, y, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#c56bff';
      ctx.beginPath();
      ctx.arc(x + 2, y, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(197,107,255,.6)';
      ctx.beginPath();
      ctx.arc(x - 9, y + 2, 4, 0, Math.PI * 2);
      ctx.fill();
      break;
  }
}
