// Mesh2Play — developed by Serot.Dev — MIT License
// The scenery behind each circuit: three layers at different depths (far, middle, near), each a row
// of shapes standing on the ground, of different sizes and spacing. They are laid out once per
// circuit from a seed, so every player sees the same scenery. Nothing here touches the race.
import { Rng, seedFrom } from '@mesh2play/core';

/** The colours and the kind of scenery of a circuit. */
export interface Theme {
  sky: [string, string];
  /** One colour per layer, far to near, and a lighter one for details on it. */
  layers: [string, string, string];
  details: [string, string, string];
  ground: string;
  groundTop: string;
  line: string;
  block: string;
  blockEdge: string;
  /** The slow ground (sand, rubble, mud) and its specks. */
  slow: [string, string];
  /** A hole: its colour at the top and far down (the castle's lava glows at the bottom). */
  hole: [string, string];
  /** Platforms over holes (beams, stones, logs, planks) and their light edge. */
  ledge: [string, string];
  /** The creatures on patrol: body and eyes. */
  enemy?: [string, string];
  /** Walls and rocks drawn as the circuit's own rock (the earth's colours) instead of blocks. */
  rock?: boolean;
  /** The back wall of a cave: drawn behind the air under the rock. */
  cave?: string;
  kind: 'stadium' | 'castle' | 'jungle' | 'mountain' | 'mushroom';
}

export const THEMES: Record<string, Theme> = {
  athletics: {
    sky: ['#6fb8ee', '#d6eeff'],
    layers: ['#a9c3da', '#8ea6bf', '#4f8f5a'],
    details: ['#bfd3e6', '#b5c7da', '#6aab6f'],
    ground: '#8c3b2b',
    groundTop: '#c8553d',
    line: '#f3e9e2',
    block: '#5b6573',
    blockEdge: '#6c7787',
    slow: ['#e2c27a', '#c9a65c'],
    hole: ['#2b1b16', '#050407'],
    ledge: ['#3f5f8a', '#7f9ec4'],
    kind: 'stadium',
  },
  castle: {
    sky: ['#262a4a', '#7d7aa0'],
    layers: ['#3b3e5e', '#4d4f6e', '#3a3a4c'],
    details: ['#4a4d70', '#f2c45a', '#c9553a'],
    ground: '#4b4a52',
    groundTop: '#7b7a85',
    line: '#9d9ca6',
    block: '#6d6c78',
    blockEdge: '#8b8a96',
    slow: ['#8f8a80', '#6f6a62'],
    hole: ['#16141f', '#8a2a0e'],
    ledge: ['#77757f', '#a3a1ab'],
    kind: 'castle',
  },
  jungle: {
    sky: ['#7fcfa6', '#e3f6d6'],
    layers: ['#8fc3a4', '#4e9468', '#2f6e45'],
    details: ['#a6d3b6', '#66b07f', '#4a9a5e'],
    ground: '#6b4a2e',
    groundTop: '#4f9a3c',
    line: '#8fd16d',
    block: '#7a5a3a',
    blockEdge: '#93704b',
    slow: ['#7a5532', '#5e3f22'],
    hole: ['#1c2618', '#030503'],
    ledge: ['#7a4e26', '#a8743f'],
    kind: 'jungle',
  },
  mountain: {
    sky: ['#86b3dd', '#eef6fd'],
    layers: ['#c4d4e6', '#4f6f80', '#6f8597'],
    details: ['#ffffff', '#e4eef6', '#f2f7fb'],
    ground: '#665a54',
    groundTop: '#f3f8fc',
    line: '#c9dceb',
    block: '#7d8b99',
    blockEdge: '#9aa8b5',
    slow: ['#e6eef6', '#c3d3e2'],
    hole: ['#3d4d60', '#0b1018'],
    ledge: ['#8a6a44', '#c09a64'],
    enemy: ['#e3ecf5', '#2c4660'],
    rock: true,
    kind: 'mountain',
  },
  caves: {
    sky: ['#3a2a5e', '#c48cb6'],
    layers: ['#5d4c80', '#5b3f66', '#35503a'],
    details: ['#7b6aa0', '#e2dccd', '#8fe0c6'],
    ground: '#4b3828',
    groundTop: '#5c9a46',
    line: '#9bd26e',
    block: '#5e5468',
    blockEdge: '#766c82',
    slow: ['#5a3e26', '#3f2a18'],
    hole: ['#1c1528', '#05030a'],
    ledge: ['#8a5a32', '#b88452'],
    enemy: ['#c8486a', '#ffffff'],
    rock: true,
    cave: '#261d30',
    kind: 'mushroom',
  },
};

/** One shape of the scenery: where it stands (x, px on its layer), how big, and which variant. */
interface Piece {
  x: number;
  w: number;
  h: number;
  v: number;
}

/** Where the camera keeps the runner's feet: this far down the screen. */
export const REST = 0.68;
/** How deep each layer is: how much it moves with the camera (1 = like the track). */
const DEPTH = [0.15, 0.35, 0.6] as const;
/** Sizes per layer and kind: [min width, max width, min height, max height, min gap, max gap]. */
const SIZES: Record<Theme['kind'], [number, number, number, number, number, number][]> = {
  stadium: [
    [160, 320, 40, 90, 0, 40], // far hills
    [120, 260, 70, 150, 20, 120], // stands, floodlights, scoreboard
    [30, 90, 30, 110, 40, 220], // trees, bushes, flags
  ],
  castle: [
    [120, 260, 80, 170, 0, 30], // mountains
    [50, 130, 90, 220, 10, 90], // towers and walls
    [16, 60, 40, 120, 60, 240], // banners, torches, rocks
  ],
  jungle: [
    [180, 340, 50, 110, 0, 30], // misty hills
    [60, 140, 120, 230, 0, 60], // big trees
    [30, 100, 30, 100, 20, 140], // ferns, bushes, rocks
  ],
  mountain: [
    [200, 380, 110, 220, 0, 20], // snowy peaks
    [34, 70, 70, 160, 0, 50], // pines
    [24, 70, 24, 80, 30, 180], // small pines, rocks in the snow
  ],
  mushroom: [
    [180, 340, 40, 100, 0, 30], // misty hills
    [70, 160, 120, 250, 10, 90], // giant mushrooms
    [16, 60, 16, 60, 20, 120], // small glowing mushrooms, ferns
  ],
};

/** The scenery of one circuit, laid out once. */
export class Scenery {
  private readonly layers: Piece[][];
  private readonly clouds: Piece[];

  /**
   * @param id the circuit's id: the seed of the layout.
   * @param width the circuit's width in pixels at the track's scale.
   * @param viewW the width of the view in pixels.
   */
  constructor(
    readonly theme: Theme,
    readonly id: string,
    width: number,
    viewW: number,
  ) {
    const rng = new Rng(seedFrom('scenery', id));
    this.layers = DEPTH.map((d, i) => {
      const [w0, w1, h0, h1, g0, g1] = SIZES[theme.kind][i]!;
      const pieces: Piece[] = [];
      for (let x = -rng.int(0, w1); x < width * d + viewW * 2;) {
        const w = rng.int(w0, w1);
        pieces.push({ x, w, h: rng.int(h0, h1), v: rng.int(0, 99) });
        x += w + rng.int(g0, g1);
      }
      return pieces;
    });
    this.clouds = [];
    for (let x = rng.int(0, 200); x < width * 0.08 + viewW * 2; x += rng.int(180, 420))
      this.clouds.push({ x, w: rng.int(60, 140), h: rng.int(20, 110), v: rng.int(0, 99) });
  }

  /**
   * Draws the sky and the three layers. `camX`/`camY` are the camera (px). `horizon` is the circuit's
   * ground at the start (px), where the layers stand when the camera rests on it: they sit on the
   * ground, not in the air, and sink slowly (more slowly the farther they are) as the runner climbs.
   */
  draw(
    ctx: CanvasRenderingContext2D,
    camX: number,
    camY: number,
    viewW: number,
    viewH: number,
    horizon: number,
    tick: number,
  ): void {
    const th = this.theme;
    const sky = ctx.createLinearGradient(0, 0, 0, viewH);
    sky.addColorStop(0, th.sky[0]);
    sky.addColorStop(1, th.sky[1]);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, viewW, viewH);
    if (th.kind === 'mushroom') {
      // Fireflies drifting over the forest.
      for (const c of this.clouds) {
        const x =
          (((c.x - camX * 0.06 + Math.sin(tick / 40 + c.v) * 20) % (viewW + 40)) + viewW + 40) % (viewW + 40);
        const y = 40 + c.h * 2 - camY * 0.05 + Math.cos(tick / 30 + c.v) * 10;
        ctx.fillStyle = 'rgba(214,255,150,.25)';
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#eaffb0';
        ctx.fillRect(x - 1, y - 1, 3, 3);
      }
    } else if (th.kind === 'castle') {
      // Moon and a few stars.
      ctx.fillStyle = '#f3efd6';
      ctx.beginPath();
      ctx.arc(viewW - 120 - camX * 0.02, 70 - camY * 0.05, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.7)';
      for (const c of this.clouds) {
        const x = (((c.x - camX * 0.04) % (viewW + 40)) + viewW + 40) % (viewW + 40);
        ctx.fillRect(x, c.h * 1.3 - camY * 0.05, 2, 2);
      }
    } else {
      ctx.fillStyle = 'rgba(255,255,255,.75)';
      for (const c of this.clouds) {
        const x = c.x - camX * 0.08 - ((tick * 0.05) % 4000);
        if (x < -c.w * 2 || x > viewW + c.w) continue;
        const y = c.h - camY * 0.05;
        ctx.beginPath();
        ctx.ellipse(x, y, c.w / 2, 13, 0, 0, Math.PI * 2);
        ctx.ellipse(x - c.w / 5, y - 9, c.w / 4, 12, 0, 0, Math.PI * 2);
        ctx.ellipse(x + c.w / 6, y - 11, c.w / 5, 13, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    this.layers.forEach((pieces, i) => {
      const d = DEPTH[i]!;
      // The layer's ground line on screen: it moves less than the track (depth), but never stands
      // higher than the circuit's own ground at the start, so it never passes for the ground under
      // a runner who is up on a platform.
      const rest = viewH * REST;
      const base = Math.max(rest + (horizon - rest - camY) * d, horizon - camY);
      const off = camX * d;
      ctx.fillStyle = th.layers[i]!;
      ctx.fillRect(0, base, viewW, viewH - base + 1); // the layer's ground: nothing floats
      for (const p of pieces) {
        const x = p.x - off;
        if (x + p.w < -40 || x > viewW + 40) continue;
        this.piece(ctx, i, p, x, base, tick);
      }
    });
    if (th.kind === 'mountain') {
      // Snow falling in front of the scenery (behind the track).
      ctx.fillStyle = 'rgba(255,255,255,.8)';
      for (let k = 0; k < 70; k++) {
        const fall = tick * (0.5 + (k % 3) * 0.25);
        const x = (((k * 97 + Math.sin((tick + k * 40) / 50) * 18 - camX * 0.3) % viewW) + viewW) % viewW;
        const y = (((k * 53 + fall - camY * 0.3) % viewH) + viewH) % viewH;
        ctx.fillRect(x, y, 2 + (k % 2), 2 + (k % 2));
      }
    }
  }

  /** One shape, standing on `base`. */
  private piece(
    ctx: CanvasRenderingContext2D,
    layer: number,
    p: Piece,
    x: number,
    base: number,
    tick: number,
  ): void {
    const th = this.theme;
    const fill = th.layers[layer]!;
    const light = th.details[layer]!;
    const top = base - p.h;
    ctx.fillStyle = fill;
    switch (th.kind) {
      case 'stadium':
        if (layer === 0) hump(ctx, x, base, p.w, p.h);
        else if (layer === 1) {
          if (p.v < 18) {
            // A floodlight tower.
            ctx.fillRect(x + p.w / 2 - 3, top - 30, 6, p.h + 30);
            ctx.fillStyle = light;
            ctx.fillRect(x + p.w / 2 - 22, top - 44, 44, 16);
            ctx.fillStyle = '#fff8d0';
            for (let k = 0; k < 4; k++) ctx.fillRect(x + p.w / 2 - 19 + k * 10, top - 41, 7, 10);
          } else if (p.v < 30) {
            // The scoreboard.
            ctx.fillRect(x + 10, top + 20, p.w - 20, p.h - 20);
            ctx.fillStyle = '#273040';
            ctx.fillRect(x + 18, top + 28, p.w - 36, Math.min(50, p.h - 40));
            ctx.fillStyle = '#ffcf4d';
            // Six lights 8 wide every 14, centred on the scoreboard.
            for (let k = 0; k < 6; k++) ctx.fillRect(x + p.w / 2 - 39 + k * 14, top + 40, 8, 12);
          } else {
            // A grandstand: a sloping block with rows of seats and a roof.
            ctx.beginPath();
            ctx.moveTo(x, base);
            ctx.lineTo(x, top + p.h * 0.35);
            ctx.lineTo(x + p.w, top);
            ctx.lineTo(x + p.w, base);
            ctx.fill();
            ctx.fillStyle = light;
            for (let k = 1; k < 7; k++) {
              const yy = top + (p.h * k) / 7;
              ctx.fillRect(x + 4, yy, p.w - 8, 3);
            }
            ctx.fillStyle = fill;
            ctx.fillRect(x - 6, top - 10, p.w + 12, 8);
          }
        } else if (p.v < 55) tree(ctx, x, base, p.w, p.h, fill, light, p.v);
        else if (p.v < 80) bush(ctx, x, base, p.w, Math.min(p.h, 40), fill, light);
        else flag(ctx, x, base, p.h, p.v % 2 ? '#e05a4f' : '#4f7fe0', tick);
        break;
      case 'castle':
        if (layer === 0) peak(ctx, x, base, p.w, p.h);
        else if (layer === 1) {
          if (p.v < 60) {
            // A tower: battlements, a lit window or two, sometimes a pointed roof.
            ctx.fillRect(x, top, p.w, p.h);
            // An odd number of parts, so the battlements start and end with a merlon: centred.
            const n = Math.max(3, Math.floor(p.w / 16)) | 1;
            for (let k = 0; k < n; k += 2) ctx.fillRect(x + (k * p.w) / n, top - 12, p.w / n, 12);
            if (p.v < 20) {
              ctx.beginPath();
              ctx.moveTo(x - 6, top);
              ctx.lineTo(x + p.w / 2, top - p.w * 0.9);
              ctx.lineTo(x + p.w + 6, top);
              ctx.fill();
            }
            ctx.fillStyle = light;
            ctx.fillRect(x + p.w / 2 - 5, top + 24, 10, 16);
            if (p.h > 150) ctx.fillRect(x + p.w / 2 - 5, top + 80, 10, 16);
          } else {
            // A stretch of wall between towers.
            const h = p.h * 0.55;
            ctx.fillRect(x, base - h, p.w, h);
            // Merlons 10 wide every 18, the row centred on the wall.
            const merlons = Math.max(1, Math.floor((p.w + 8) / 18));
            const from = x + (p.w - (merlons * 18 - 8)) / 2;
            for (let k = 0; k < merlons; k++) ctx.fillRect(from + k * 18, base - h - 10, 10, 10);
          }
        } else if (p.v < 45) torch(ctx, x, base, p.h, fill, tick + p.v * 7);
        else if (p.v < 75) banner(ctx, x, base, p.h, p.v % 2 ? '#a8323a' : '#3a4fa8');
        else rock(ctx, x, base, p.w, Math.min(p.h, 40), fill, light);
        break;
      case 'mountain':
        if (layer === 0) {
          peak(ctx, x, base, p.w, p.h);
          // Its snow cap.
          ctx.fillStyle = light;
          ctx.beginPath();
          ctx.moveTo(x + p.w * 0.17, base - p.h * 0.62);
          ctx.lineTo(x + p.w * 0.45, base - p.h);
          ctx.lineTo(x + p.w * 0.6, base - p.h * 0.85);
          ctx.lineTo(x + p.w * 0.78, base - p.h * 0.58);
          ctx.lineTo(x + p.w * 0.6, base - p.h * 0.64);
          ctx.lineTo(x + p.w * 0.45, base - p.h * 0.56);
          ctx.lineTo(x + p.w * 0.3, base - p.h * 0.66);
          ctx.fill();
        } else if (layer === 1) pine(ctx, x, base, p.w, p.h, fill, light);
        else if (p.v < 55) pine(ctx, x, base, p.w * 0.7, Math.min(p.h, 60), fill, light);
        else {
          rock(ctx, x, base, p.w, Math.min(p.h, 36), fill, light);
          ctx.fillStyle = light;
          ctx.beginPath();
          ctx.ellipse(x + p.w * 0.5, base - Math.min(p.h, 36) * 0.92, p.w * 0.28, 5, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      case 'mushroom':
        if (layer === 0) hump(ctx, x, base, p.w, p.h);
        else if (layer === 1)
          mushroom(ctx, x, base, p.w, p.h, light, ['#9a4a64', '#6a4a9a', '#a0643a'][p.v % 3]!, false);
        else if (p.v < 60) mushroom(ctx, x, base, p.w, p.h, '#cfe7dc', '#5fd0b0', true);
        else fern(ctx, x, base, p.w, Math.min(p.h, 50), fill);
        break;
      case 'jungle':
        if (layer === 0) hump(ctx, x, base, p.w, p.h);
        else if (layer === 1) {
          if (p.v < 30) palm(ctx, x, base, p.w, p.h, fill);
          else tree(ctx, x, base, p.w, p.h, fill, light, p.v);
        } else if (p.v < 50) fern(ctx, x, base, p.w, Math.min(p.h, 70), fill);
        else if (p.v < 80) bush(ctx, x, base, p.w, Math.min(p.h, 50), fill, light);
        else rock(ctx, x, base, p.w, Math.min(p.h, 40), fill, light);
        break;
    }
  }
}

function hump(ctx: CanvasRenderingContext2D, x: number, base: number, w: number, h: number): void {
  ctx.beginPath();
  ctx.moveTo(x - w * 0.2, base);
  ctx.quadraticCurveTo(x + w / 2, base - h * 2, x + w * 1.2, base);
  ctx.fill();
}

/** A pine: three tiers of branches with snow on them, on a short trunk. */
function pine(
  ctx: CanvasRenderingContext2D,
  x: number,
  base: number,
  w: number,
  h: number,
  fill: string,
  snow: string,
): void {
  const cx = x + w / 2;
  ctx.fillStyle = fill;
  ctx.fillRect(cx - 3, base - h * 0.2, 6, h * 0.2);
  for (let k = 0; k < 3; k++) {
    const top = base - h + (k * h) / 4;
    const bottom = top + h * 0.45;
    const half = (w / 2) * (0.55 + k * 0.22);
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(cx, top);
    ctx.lineTo(cx + half, bottom);
    ctx.lineTo(cx - half, bottom);
    ctx.fill();
    ctx.fillStyle = snow;
    ctx.beginPath();
    ctx.moveTo(cx, top);
    ctx.lineTo(cx + half * 0.45, top + h * 0.2);
    ctx.lineTo(cx, top + h * 0.15);
    ctx.lineTo(cx - half * 0.45, top + h * 0.2);
    ctx.fill();
  }
}

/** A mushroom: a stalk and a round cap with spots; a small one glows. */
function mushroom(
  ctx: CanvasRenderingContext2D,
  x: number,
  base: number,
  w: number,
  h: number,
  stalk: string,
  cap: string,
  glow: boolean,
): void {
  const cx = x + w / 2;
  const capH = Math.min(h * 0.4, w * 0.5);
  if (glow) {
    ctx.fillStyle = 'rgba(120,255,210,.18)';
    ctx.beginPath();
    ctx.arc(cx, base - h + capH * 0.6, w * 0.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = stalk;
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.12, base);
  ctx.quadraticCurveTo(cx - w * 0.05, base - h * 0.5, cx - w * 0.09, base - h + capH * 0.5);
  ctx.lineTo(cx + w * 0.09, base - h + capH * 0.5);
  ctx.quadraticCurveTo(cx + w * 0.05, base - h * 0.5, cx + w * 0.12, base);
  ctx.fill();
  ctx.fillStyle = cap;
  ctx.beginPath();
  ctx.ellipse(cx, base - h + capH, w / 2, capH, 0, Math.PI, 0);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.55)';
  for (let k = 0; k < 3; k++) {
    ctx.beginPath();
    ctx.arc(
      cx + (k - 1) * w * 0.22,
      base - h + capH * (k === 1 ? 0.35 : 0.65),
      Math.max(2, w * 0.05),
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
}

function peak(ctx: CanvasRenderingContext2D, x: number, base: number, w: number, h: number): void {
  ctx.beginPath();
  ctx.moveTo(x - w * 0.2, base);
  ctx.lineTo(x + w * 0.45, base - h);
  ctx.lineTo(x + w * 0.6, base - h * 0.85);
  ctx.lineTo(x + w * 1.2, base);
  ctx.fill();
}

/** A round tree: a trunk and a crown of three to five circles (how many, from the variant). */
function tree(
  ctx: CanvasRenderingContext2D,
  x: number,
  base: number,
  w: number,
  h: number,
  fill: string,
  light: string,
  v: number,
): void {
  const cx = x + w / 2;
  ctx.fillRect(cx - w * 0.07, base - h * 0.55, w * 0.14, h * 0.55);
  const r = w * 0.32;
  const crown = 3 + (v % 3);
  for (let k = 0; k < crown; k++) {
    const a = (k / crown) * Math.PI * 2;
    ctx.fillStyle = k % 2 ? light : fill;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * r * 0.7, base - h * 0.7 + Math.sin(a) * r * 0.5, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(cx, base - h * 0.72, r * 1.05, 0, Math.PI * 2);
  ctx.fill();
}

function palm(
  ctx: CanvasRenderingContext2D,
  x: number,
  base: number,
  w: number,
  h: number,
  fill: string,
): void {
  const cx = x + w / 2;
  ctx.strokeStyle = fill;
  ctx.lineWidth = Math.max(6, w * 0.1);
  ctx.beginPath();
  ctx.moveTo(cx, base);
  ctx.quadraticCurveTo(cx - w * 0.3, base - h * 0.5, cx + w * 0.05, base - h);
  ctx.stroke();
  for (let k = 0; k < 6; k++) {
    const a = Math.PI + (k / 5) * Math.PI;
    ctx.beginPath();
    ctx.ellipse(
      cx + 5 + Math.cos(a) * w * 0.35,
      base - h + Math.sin(a) * 16 + 10,
      w * 0.38,
      8,
      a,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
}

function bush(
  ctx: CanvasRenderingContext2D,
  x: number,
  base: number,
  w: number,
  h: number,
  fill: string,
  light: string,
): void {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.ellipse(x + w / 2, base, w / 2, h, 0, Math.PI, 0);
  ctx.fill();
  ctx.fillStyle = light;
  ctx.beginPath();
  ctx.ellipse(x + w * 0.35, base - h * 0.45, w * 0.18, h * 0.3, 0, 0, Math.PI * 2);
  ctx.fill();
}

function fern(
  ctx: CanvasRenderingContext2D,
  x: number,
  base: number,
  w: number,
  h: number,
  fill: string,
): void {
  ctx.strokeStyle = fill;
  ctx.lineWidth = 5;
  for (let k = 0; k < 5; k++) {
    const dx = (k - 2) * (w / 5);
    ctx.beginPath();
    ctx.moveTo(x + w / 2, base);
    ctx.quadraticCurveTo(x + w / 2 + dx * 0.5, base - h, x + w / 2 + dx * 1.4, base - h * 0.6);
    ctx.stroke();
  }
}

function rock(
  ctx: CanvasRenderingContext2D,
  x: number,
  base: number,
  w: number,
  h: number,
  fill: string,
  light: string,
): void {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(x, base);
  ctx.lineTo(x + w * 0.15, base - h * 0.8);
  ctx.lineTo(x + w * 0.55, base - h);
  ctx.lineTo(x + w * 0.9, base - h * 0.6);
  ctx.lineTo(x + w, base);
  ctx.fill();
  ctx.fillStyle = light;
  ctx.fillRect(x + w * 0.3, base - h * 0.75, w * 0.2, 3);
}

function flag(
  ctx: CanvasRenderingContext2D,
  x: number,
  base: number,
  h: number,
  color: string,
  tick: number,
): void {
  ctx.fillStyle = '#d9dde3';
  ctx.fillRect(x, base - h, 3, h);
  ctx.fillStyle = color;
  const wave = Math.sin(tick / 10 + x) * 3;
  ctx.beginPath();
  ctx.moveTo(x + 3, base - h);
  ctx.lineTo(x + 30, base - h + 8 + wave);
  ctx.lineTo(x + 3, base - h + 18);
  ctx.fill();
}

function torch(
  ctx: CanvasRenderingContext2D,
  x: number,
  base: number,
  h: number,
  fill: string,
  tick: number,
): void {
  const hh = Math.min(h, 70);
  ctx.fillStyle = fill;
  ctx.fillRect(x, base - hh, 5, hh);
  const flicker = 3 + Math.abs(Math.sin(tick / 5)) * 4;
  ctx.fillStyle = '#ffb347';
  ctx.beginPath();
  ctx.ellipse(x + 2.5, base - hh - 6, 5, 6 + flicker, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff1a8';
  ctx.beginPath();
  ctx.ellipse(x + 2.5, base - hh - 4, 2.5, 3 + flicker / 2, 0, 0, Math.PI * 2);
  ctx.fill();
}

function banner(ctx: CanvasRenderingContext2D, x: number, base: number, h: number, color: string): void {
  ctx.fillStyle = '#5a5a66';
  ctx.fillRect(x, base - h, 4, h);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x + 4, base - h + 4);
  ctx.lineTo(x + 26, base - h + 4);
  ctx.lineTo(x + 26, base - h + 44);
  ctx.lineTo(x + 15, base - h + 36);
  ctx.lineTo(x + 4, base - h + 44);
  ctx.fill();
}
