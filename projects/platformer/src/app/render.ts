// Mesh2Play — developed by Serot.Dev — MIT License
// Draws one player's screen. Only the picture is smoothed here (in-between ticks, corrections that
// glide, a camera that follows): the race state itself is never changed.
import { BODIES, type BodyId } from '../rules/bodies';
import { COUNTDOWN, HZ, type RaceSim, type RaceState, standings } from '../rules/race';
import { TILE } from '../rules/track';
import { ordinal, seconds, t } from './i18n';

/** Canvas size in pixels; the track (12 tiles) fits its height. */
export const VIEW_W = 800;
export const VIEW_H = 450;
const PX = 36 / TILE; // 36 px per tile
const TOP = VIEW_H - 12 * 36; // the track is drawn against the bottom of the canvas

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
}

/** Per-screen memory of the picture: where each runner is drawn and where the camera is. */
export class Painter {
  private readonly shown = new Map<string, { x: number; y: number }>();
  private camera = 0;

  constructor(private readonly ctx: CanvasRenderingContext2D) {}

  /** Forget the picture (a new race). */
  reset(): void {
    this.shown.clear();
    this.camera = 0;
  }

  draw(f: Frame): void {
    const s = f.sim.state;
    const track = f.sim.track;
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
        // A small correction glides (faster for your own runner); a big one (a fall) is a cut.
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

    this.background(cam);
    this.tiles(f.sim, cam);
    this.gates(f.sim, cam, me?.gate ?? 0);
    for (const id of s.order) {
      const r = s.runners[id]!;
      const p = at.get(id)!;
      this.runner(
        r.body,
        p.x * PX - cam,
        TOP + p.y * PX,
        f.looks.get(id) ?? { name: '?', color: '#aaa' },
        r.face,
        id === f.me,
        r.respawn > 0 && s.tick % 8 < 4,
        r.ground ? p.x : null,
      );
    }
    this.bar(f, at);
    if (!f.preview) this.hud(f);
  }

  private background(cam: number): void {
    const { ctx } = this;
    const sky = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    sky.addColorStop(0, '#7cc4f2');
    sky.addColorStop(1, '#d9f0ff');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    // Stands far away: they move slower than the track (parallax).
    const far = cam * 0.3;
    ctx.fillStyle = '#9fb4c8';
    for (let i = Math.floor(far / 220) - 1; i < far / 220 + 5; i++) {
      const x = i * 220 - far;
      ctx.fillRect(x, 150, 200, 140);
      ctx.fillStyle = '#b6c8d9';
      for (let row = 0; row < 5; row++) ctx.fillRect(x + 6, 160 + row * 26, 188, 6);
      ctx.fillStyle = '#9fb4c8';
    }
  }

  private tiles(sim: RaceSim, cam: number): void {
    const { ctx } = this;
    const track = sim.track;
    const size = TILE * PX;
    const from = Math.floor(cam / size);
    const to = Math.ceil((cam + VIEW_W) / size);
    for (let ty = 0; ty < track.map.height; ty++) {
      for (let tx = from; tx <= to; tx++) {
        const ch = track.char(tx, ty);
        const x = tx * size - cam;
        const y = TOP + ty * size;
        if (ch === '#') {
          // The running surface: ground with no ground above it (a hurdle or crate standing on it still counts).
          const surface = ty >= 10 && track.char(tx, ty - 1) !== '#' && track.char(tx, ty - 1) !== '~';
          ctx.fillStyle = ty >= 10 ? (surface ? '#c8553d' : '#8c3b2b') : '#5b6573';
          ctx.fillRect(x, y, size + 1, size + 1);
          if (surface) {
            ctx.fillStyle = '#f3e9e2';
            ctx.fillRect(x, y + 6, size + 1, 2);
          } else if (ty < 10) {
            ctx.fillStyle = '#6c7787';
            ctx.fillRect(x, y + size - 8, size + 1, 4); // grandstand seats
          }
        } else if (ch === 'h') {
          ctx.fillStyle = '#e8e8e8';
          ctx.fillRect(x + 4, y + 4, size - 8, 7);
          ctx.fillStyle = '#d6453d';
          for (let k = 0; k < 3; k++) ctx.fillRect(x + 6 + k * 10, y + 4, 5, 7);
          ctx.fillStyle = '#bdbdbd';
          ctx.fillRect(x + 5, y + 11, 3, size - 11);
          ctx.fillRect(x + size - 8, y + 11, 3, size - 11);
        } else if (ch === '=') {
          ctx.fillStyle = '#b08d57';
          ctx.fillRect(x, y, size + 1, 9);
          ctx.fillStyle = '#8a6c3f';
          ctx.fillRect(x, y + 9, size + 1, 2);
        } else if (ch === '~') {
          ctx.fillStyle = ty === 10 ? '#4d9be0' : '#2f74b5';
          ctx.fillRect(x, y, size + 1, size + 1);
          if (ty === 10) {
            ctx.fillStyle = '#a9d4f7';
            ctx.fillRect(x + ((sim.state.tick >> 2) % 12), y + 3, 12, 2);
          }
        } else if (ch === 's') {
          ctx.fillStyle = '#e2c27a';
          ctx.fillRect(x, y, size + 1, size + 1);
          ctx.fillStyle = '#c9a65c';
          for (let k = 0; k < 4; k++) ctx.fillRect(x + ((k * 11 + tx * 7) % 30) + 2, y + 6 + k * 7, 3, 2);
        } else if (ch === 'b' && sim.solidAt(tx, ty)) {
          ctx.fillStyle = '#9a6a3a';
          ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
          ctx.strokeStyle = '#6e4a26';
          ctx.lineWidth = 3;
          ctx.strokeRect(x + 3, y + 3, size - 6, size - 6);
          ctx.beginPath();
          ctx.moveTo(x + 4, y + 4);
          ctx.lineTo(x + size - 4, y + size - 4);
          ctx.moveTo(x + size - 4, y + 4);
          ctx.lineTo(x + 4, y + size - 4);
          ctx.stroke();
        }
      }
    }
  }

  private gates(sim: RaceSim, cam: number, passed: number): void {
    const { ctx } = this;
    sim.track.gates.forEach((g, i) => {
      const x = g.x * PX - cam;
      if (x < -60 || x > VIEW_W + 60) return;
      const foot = TOP + g.spawnY * PX;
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
    body: BodyId,
    x: number,
    y: number,
    look: Look,
    face: number,
    mine: boolean,
    blink: boolean,
    stride: number | null,
  ): void {
    const { ctx } = this;
    const b = BODIES[body];
    const w = b.w * PX;
    const h = b.h * PX;
    if (x < -w - 80 || x > VIEW_W + 80) return;
    ctx.save();
    if (blink) ctx.globalAlpha = 0.35;
    // Legs: two strokes that swing with the distance run.
    const leg = Math.min(8, h * 0.2);
    const swing = stride === null ? 3 : Math.sin(stride / 18) * 4;
    ctx.strokeStyle = '#2a2f3a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x + w * 0.35, y + h - leg);
    ctx.lineTo(x + w * 0.35 + swing, y + h);
    ctx.moveTo(x + w * 0.65, y + h - leg);
    ctx.lineTo(x + w * 0.65 - swing, y + h);
    ctx.stroke();
    // Body.
    const r = Math.min(w, h) * (body === 'short' ? 0.5 : 0.3);
    ctx.fillStyle = look.color;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h - leg, r);
    ctx.fill();
    ctx.lineWidth = mine ? 3 : 1.5;
    ctx.strokeStyle = mine ? '#ffffff' : 'rgba(0,0,0,.45)';
    ctx.stroke();
    if (body === 'heavy') {
      ctx.fillStyle = 'rgba(0,0,0,.18)';
      ctx.fillRect(x + 3, y + h * 0.45, w - 6, 5); // a belt
    }
    // Eyes, towards where it is facing.
    const ey = y + Math.min(12, h * 0.22);
    const ex = x + w / 2 + face * w * 0.18;
    for (const dx of [-5, 5]) {
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(ex + dx, ey, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1b1f27';
      ctx.beginPath();
      ctx.arc(ex + dx + face * 1.5, ey, 2, 0, Math.PI * 2);
      ctx.fill();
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

  private hud(f: Frame): void {
    const { ctx } = this;
    const s = f.sim.state;
    const order = standings(s);
    const place = order.indexOf(f.me) + 1;
    const me = s.runners[f.me];
    const time =
      s.phase === 'countdown'
        ? 0
        : (me && me.finish >= 0 ? me.finish : s.end >= 0 ? s.end : s.tick) - s.start;
    // Position and time, top left under the race bar (the bottom corners are for touch buttons).
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(10,14,22,.6)';
    ctx.fillRect(14, 38, 200, 44);
    ctx.fillStyle = '#fff';
    ctx.font = '800 30px system-ui, sans-serif';
    if (place > 0) ctx.fillText(ordinal(place), 24, 71);
    ctx.font = '600 14px system-ui, sans-serif';
    ctx.fillStyle = '#cfd8e6';
    ctx.fillText(`/ ${s.order.length}`, 88, 71);
    ctx.fillText(seconds(Math.max(0, time), HZ), 130, 71);
    // Countdown and start.
    if (s.phase === 'countdown' || (s.phase === 'race' && s.tick - s.start < 40)) {
      const left = Math.ceil((COUNTDOWN - s.tick) / HZ);
      const text = s.phase === 'countdown' ? String(Math.max(1, left)) : t('GO!', '¡YA!');
      ctx.textAlign = 'center';
      ctx.font = '900 96px system-ui, sans-serif';
      ctx.lineWidth = 8;
      ctx.strokeStyle = 'rgba(0,0,0,.45)';
      ctx.strokeText(text, VIEW_W / 2, VIEW_H / 2);
      ctx.fillStyle = s.phase === 'countdown' ? '#ffffff' : '#ffd84d';
      ctx.fillText(text, VIEW_W / 2, VIEW_H / 2);
    }
    if (me && me.finish >= 0 && s.phase !== 'done') {
      ctx.textAlign = 'center';
      ctx.font = '800 34px system-ui, sans-serif';
      ctx.fillStyle = '#ffd84d';
      ctx.fillText(t('Finished!', '¡Meta!'), VIEW_W / 2, 90);
    }
  }
}
