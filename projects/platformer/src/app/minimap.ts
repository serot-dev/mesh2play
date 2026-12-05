// Mesh2Play — developed by Serot.Dev — MIT License
// A circuit in miniature for the vote and the time trial: its sky, the line of its ground with the
// hills and valleys, water and lava, and its platforms, all in its own colours.
import { Track, type TrackData } from '../rules/track';
import { THEMES } from './scenery';

/** Draws `data` into `canvas`, filling it. */
export function drawMinimap(canvas: HTMLCanvasElement, data: TrackData): void {
  const ctx = canvas.getContext('2d')!;
  const track = new Track(data);
  const th = THEMES[data.id] ?? THEMES.athletics!;
  const { width: W, height: H } = canvas;
  const cols = track.map.width;
  const rows = track.map.height;
  // Only the part of the circuit that is raced (from the start to the finish line).
  const x0 = Math.max(0, Math.floor(track.gates[0]!.x / 100) - 4);
  const x1 = Math.min(cols, Math.ceil(track.gates.at(-1)!.x / 100) + 4);
  const sx = W / (x1 - x0);
  const sy = H / rows;
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, th.sky[0]);
  sky.addColorStop(1, th.sky[1]);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);
  // One column of pixels at a time: the earth's top in the middle of the tiles it covers, filled
  // down in the ground's colour, or water and lava where the column is a pit. Small details (blocks,
  // hurdles, platforms) would only be noise at this size.
  const earthTop = (tx: number): { y: number; liquid: string | null } => {
    // The ground itself (earth, slopes, sand, springs) or a pit: not the crates and hurdles on it.
    const earth = (y: number) => '#jsiuUDd'.includes(track.char(tx, y)) || track.hazard(tx, y);
    if (!earth(rows - 1)) return { y: rows, liquid: null }; // a hole
    let ty = rows - 1;
    while (ty > 0 && earth(ty - 1)) ty--;
    const ch = track.char(tx, ty);
    return { y: ty, liquid: ch === '~' ? '#3f8fd8' : ch === 'l' ? '#e8642c' : null };
  };
  const line: [number, number][] = [];
  for (let px = 0; px < W; px++) {
    const tx = x0 + Math.floor(px / sx);
    const top = earthTop(tx);
    const y = top.y * sy;
    ctx.fillStyle = top.liquid ?? th.ground;
    ctx.fillRect(px, y, 1, H - y);
    line.push([px, y]);
  }
  // Hills with caves in them: the rock, and the passages through it.
  if (th.cave) {
    line.forEach(([px, y]) => {
      const tx = x0 + Math.floor(px / sx);
      if (track.char(tx, 0) !== '#') return;
      for (let ty = 0; ty * sy < y; ty++) {
        ctx.fillStyle = track.char(tx, ty) === '#' ? th.ground : th.cave!;
        ctx.fillRect(px, ty * sy, 1, sy + 0.5);
      }
    });
  }
  // The surface line, so the shape of the ground reads at a glance.
  ctx.strokeStyle = th.groundTop;
  ctx.lineWidth = 2;
  ctx.beginPath();
  line.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
}
