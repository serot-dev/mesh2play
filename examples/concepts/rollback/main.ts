// Mesh2Play — developed by Serot.Dev — MIT License
// Rollback netcode: your own moves apply at once; the other player's are predicted, and when the
// real ones arrive late the game rewinds and replays the few frames that changed. Both screens
// always end up with the same state, because the game is deterministic (integers, no clock, no
// Math.random) and only inputs travel.
import { Netplay, type NetplayLinks } from '@mesh2play/mesh';
import { playground, type Player } from '../kit';

type Input = { dx: -1 | 0 | 1; dy: -1 | 0 | 1 };
const isInput = (v: unknown): v is Input =>
  [-1, 0, 1].includes((v as Input)?.dx) && [-1, 0, 1].includes((v as Input)?.dy);
const W = 320,
  H = 220,
  R = 14,
  BALL = 7;

/** The whole game: integer positions, one ball that bounces off the walls and off the players. */
class Game {
  s = {
    players: {} as Record<string, { x: number; y: number }>,
    ball: { x: 160, y: 110, vx: 3, vy: 2 },
    tick: 0,
  };
  constructor(ids: string[]) {
    ids.forEach((id, i) => (this.s.players[id] = { x: 60 + i * 200, y: 110 }));
  }
  snapshot() {
    return structuredClone(this.s);
  }
  restore(s: typeof this.s) {
    this.s = structuredClone(s);
  }
  step(inputs: Readonly<Record<string, Input>>) {
    for (const [id, i] of Object.entries(inputs)) {
      const p = this.s.players[id]!;
      p.x = Math.min(W - R, Math.max(R, p.x + i.dx * 4));
      p.y = Math.min(H - R, Math.max(R, p.y + i.dy * 4));
    }
    const b = this.s.ball;
    b.x += b.vx;
    b.y += b.vy;
    if (b.x < BALL || b.x > W - BALL) b.vx = -b.vx;
    if (b.y < BALL || b.y > H - BALL) b.vy = -b.vy;
    for (const p of Object.values(this.s.players)) {
      const dx = b.x - p.x,
        dy = b.y - p.y;
      if (dx * dx + dy * dy < (R + BALL) ** 2) {
        b.vx = Math.sign(dx || 1) * 3; // bounce away from the player
        b.vy = Math.sign(dy || 1) * 2;
      }
    }
    this.s.tick++;
  }
}

playground(async (p: Player) => {
  const links = await p.join(); // the 3 connection steps of the first example
  p.view.innerHTML = `<canvas width="${W}" height="${H}" tabindex="0"></canvas>
    <label style="display:block;margin-top:6px">${p.t('Simulated lag', 'Latencia simulada')}: <b>0</b> ms
      <input type="range" min="0" max="250" step="10" value="0" style="width:100%"></label>`;
  const canvas = p.view.querySelector('canvas')!;
  const lag = { ms: 0 };
  p.view.querySelector('input')!.addEventListener('input', (e) => {
    lag.ms = Number((e.target as HTMLInputElement).value);
    p.view.querySelector('label b')!.textContent = String(lag.ms);
  });
  // The lag slider: deliver what arrives a bit later, as on a slow connection. Only for the demo.
  const slow: NetplayLinks = {
    broadcast: (msg, opts) => links.broadcast(msg, opts),
    onMessage: (fn) =>
      links.onMessage((from, msg) => (lag.ms ? setTimeout(() => fn(from, msg), lag.ms) : fn(from, msg))),
  };

  // Input: hold a pointer on the canvas to move towards it, or hold the arrow keys.
  const held = new Set<string>();
  let aim: { x: number; y: number } | null = null;
  canvas.addEventListener('keydown', (e) => {
    held.add(e.key);
    if (e.key.startsWith('Arrow')) e.preventDefault();
  });
  canvas.addEventListener('keyup', (e) => held.delete(e.key));
  const point = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    aim = { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    canvas.focus();
    point(e);
  });
  canvas.addEventListener('pointermove', (e) => aim && point(e));
  canvas.addEventListener('pointerup', () => (aim = null));

  // Wait for the other player, then both start the same match with the same, sorted player list.
  p.log(p.t('waiting for the other player…', 'esperando al otro jugador…'));
  while (links.open.length === 0) await new Promise((r) => setTimeout(r, 200));
  const players = [p.me, links.open[0]!].sort();
  const sim = new Game(players);
  const play = new Netplay<Input>({
    links: slow,
    me: p.me,
    players,
    sim,
    emptyInput: { dx: 0, dy: 0 },
    isInput,
  });
  p.log(p.t('match started', 'partida empezada'));

  const ctx = canvas.getContext('2d')!;
  setInterval(() => {
    const mine = sim.s.players[p.me]!;
    const sign = (v: number) => (Math.abs(v) < 4 ? 0 : (Math.sign(v) as -1 | 1));
    const input: Input = aim
      ? { dx: sign(aim.x - mine.x), dy: sign(aim.y - mine.y) }
      : {
          dx: held.has('ArrowLeft') ? -1 : held.has('ArrowRight') ? 1 : 0,
          dy: held.has('ArrowUp') ? -1 : held.has('ArrowDown') ? 1 : 0,
        };
    play.tick(input); // send my input, predict the other's, roll back if a prediction was wrong
    draw(ctx, sim, p);
    const st = play.stats;
    p.info(
      `tick ${sim.s.tick} · ${p.t('rollbacks', 'rollbacks')} ${st.rollbacks} · ${p.t('frames replayed', 'fotogramas rehechos')} ${st.resimulatedTicks} · ${p.t('waits', 'esperas')} ${st.stalls}`,
    );
  }, 1000 / 60);
});

function draw(ctx: CanvasRenderingContext2D, sim: Game, p: Player) {
  ctx.fillStyle = '#0b0e14';
  ctx.fillRect(0, 0, W, H);
  for (const [id, pos] of Object.entries(sim.s.players)) {
    const look = id === p.me ? { color: p.color } : p.who(id);
    ctx.fillStyle = look.color;
    ctx.fillRect(pos.x - R, pos.y - R, R * 2, R * 2);
    if (id === p.me) {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.strokeRect(pos.x - R, pos.y - R, R * 2, R * 2);
    }
  }
  ctx.beginPath();
  ctx.arc(sim.s.ball.x, sim.s.ball.y, BALL, 0, Math.PI * 2);
  ctx.fillStyle = '#f5f5f5';
  ctx.fill();
}
