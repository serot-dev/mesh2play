// Mesh2Play — developed by Serot.Dev — MIT License
// Rollback netcode: your own moves apply at once; the other player's are predicted, and when the
// real ones arrive late the game rewinds and replays the few frames that changed. Both screens
// always end up with the same state, because the game is deterministic (integers, no clock, no
// Math.random) and only inputs travel.
import { Netplay, type NetplayLinks } from '@mesh2play/mesh';
import { playground, type Player } from '../kit';
import { PointerTarget, StepPlanner } from '../../shared/pointer';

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
      <input type="range" min="0" max="250" step="10" value="0" style="width:100%"></label>
    <label style="display:block">${p.t("While the other player's input is on its way", 'Mientras la entrada del otro jugador viene de camino')}:
      <select class="mode" style="width:100%">
        <option value="repeat">${p.t('guess: keep doing the same (overshoots by the whole lag)', 'inventar: sigue haciendo lo mismo (se pasa toda la latencia)')}</option>
        <option value="bit">${p.t('guess a little (0.1 s), then assume a stop', 'inventar un poco (0,1 s) y después suponer que se para')}</option>
        <option value="stop">${p.t('assume a stop (never overshoots, starts late)', 'suponer que se para (nunca se pasa, arranca tarde)')}</option>
        <option value="real" selected>${p.t('show only what really happened (arrives late)', 'mostrar solo lo que pasó de verdad (llega con retraso)')}</option>
      </select></label>
    <label style="display:block"><input type="checkbox" class="smooth" checked> ${p.t('Smooth corrections on screen', 'Suavizar las correcciones en pantalla')}</label>`;
  const canvas = p.view.querySelector('canvas')!;
  const lag = { ms: 0 };
  // How to show the other player while their input travels, and on-screen smoothing: change them to
  // compare (see the page for what each does).
  type Mode = 'repeat' | 'bit' | 'stop' | 'real';
  // Default: the other player as they really were. Never wrong, so nothing to correct; late by the lag.
  const opt = { mode: 'real' as Mode, smooth: true };
  p.view.querySelector<HTMLSelectElement>('.mode')!.onchange = (e) =>
    (opt.mode = (e.target as HTMLSelectElement).value as Mode);
  p.view.querySelector<HTMLInputElement>('.smooth')!.onchange = (e) =>
    (opt.smooth = (e.target as HTMLInputElement).checked);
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

  // Input: click or tap to walk there (hold and drag to steer), or hold the arrow keys.
  const held = new Set<string>();
  canvas.addEventListener('keydown', (e) => {
    held.add(e.key);
    if (e.key.startsWith('Arrow')) e.preventDefault();
  });
  canvas.addEventListener('keyup', (e) => held.delete(e.key));
  canvas.addEventListener('blur', () => held.clear()); // a key released elsewhere must not stick
  const pointer = new PointerTarget(canvas, W, H);
  // Steps of 4 px inside the walls, as in Game.step; it plans ahead of the input delay.
  const planner = new StepPlanner(4, { x: R, y: R }, { x: W - R, y: H - R });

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
    // Input not here yet. `ahead` = ticks since that player's last real input (6 ticks = 0.1 s).
    predict: (_player, last, ahead) =>
      opt.mode === 'stop' || (opt.mode === 'bit' && ahead > 6) ? { dx: 0, dy: 0 } : last,
  });
  p.log(p.t('match started', 'partida empezada'));

  const ctx = canvas.getContext('2d')!;
  const shown = new Map<string, { x: number; y: number }>(); // where each square is drawn
  setInterval(() => {
    // The game's input is a direction (deterministic, the same on every screen): towards the point
    // clicked, in the closest of 8 directions, until it is reached. Keys win over a click.
    const keys: Input = {
      dx: held.has('ArrowLeft') ? -1 : held.has('ArrowRight') ? 1 : 0,
      dy: held.has('ArrowUp') ? -1 : held.has('ArrowDown') ? 1 : 0,
    };
    if (keys.dx || keys.dy) pointer.clear();
    let input = keys;
    if (pointer.target) {
      const { dx, dy, arrived } = planner.next(pointer.target, sim.s.players[p.me]!);
      input = { dx, dy };
      if (arrived) pointer.clear();
    } else planner.next(null, sim.s.players[p.me]!);
    play.tick(input); // send my input, predict the other's, roll back if a prediction was wrong
    draw(ctx, sim, p, opt.smooth ? shown : null, opt.mode === 'real' ? settled(play) : null);
    const st = play.stats;
    p.info(
      `tick ${sim.s.tick} · ${p.t('rollbacks', 'rollbacks')} ${st.rollbacks} · ${p.t('frames replayed', 'fotogramas rehechos')} ${st.resimulatedTicks} · ${p.t('waits', 'esperas')} ${st.stalls}`,
    );
  }, 1000 / 60);
});

/**
 * The state built only from inputs that really arrived (every screen agrees on it). It runs behind
 * the present by the lag: drawing the other player from it never guesses, but shows them late.
 */
function settled(play: Netplay<Input>): Game['s'] | null {
  const s = play.session;
  if (s.confirmedTick + 1 >= s.tick) return null; // nothing is guessed right now: the present is real
  return (s.settledState(s.confirmedTick + 1) as Game['s'] | undefined) ?? null;
}

/**
 * Draws the game. With `past`, the other player is drawn from the settled state. With `shown`, its square glides to where the simulation says it
 * is instead of jumping there when a rollback corrects it (your own square is always exact).
 * Only the picture is smoothed: the game state itself is never changed.
 */
function draw(
  ctx: CanvasRenderingContext2D,
  sim: Game,
  p: Player,
  shown: Map<string, { x: number; y: number }> | null,
  past: Game['s'] | null,
) {
  ctx.fillStyle = '#0b0e14';
  ctx.fillRect(0, 0, W, H);
  for (const [id, now] of Object.entries(sim.s.players)) {
    const real = id !== p.me && past ? past.players[id]! : now; // with `past`, the other as it really was
    let pos = real;
    if (shown && id !== p.me) {
      const s = shown.get(id) ?? { ...real };
      const far = Math.abs(real.x - s.x) + Math.abs(real.y - s.y) > 80; // a big jump: just go there
      s.x = far ? real.x : s.x + (real.x - s.x) * 0.3;
      s.y = far ? real.y : s.y + (real.y - s.y) * 0.3;
      shown.set(id, s);
      pos = s;
    }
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
