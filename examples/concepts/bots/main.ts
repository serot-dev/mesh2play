// Mesh2Play — developed by Serot.Dev — MIT License
// Bots with no server: the players move them. The pack is a shared thing, so a small committee of
// those present keeps it: one leads and the rest check. Whoever leaves, the bots go on where they were.
// Click or tap to walk; click a bot to knock it over. The button closes that player's page.
import { InterpolationBuffer, own, type WorldSharedOptions } from 'mesh2play';
import { playground, type Player } from '../kit';

const W = 320, H = 220, BOTS = 6, TICK = 100;
type Hero = { x: number; y: number };
const hero = own<Hero, Hero | null>({
  idle: null,
  spawn: (_id, ctx) => ({ x: 40 + ctx.random() * 240, y: 40 + ctx.random() * 140 }),
  step: (h, to, { dt }) => (to ? towards(h, to, 120 * dt) : h),
  isState: isPoint,
  isInput: (v): v is Hero | null => v === null || isPoint(v),
});

/** A bot, and the tick until which it is knocked over. */
type Bot = Hero & { out: number };
/** Where each bot stands round whom it chases. */
const PLACES = [[34, 0], [17, 29], [-17, 29], [-34, 0], [-17, -29], [17, -29]] as const;
/** The bots' rules. Every member of the committee runs them, so they use only what they are given. */
const pack: WorldSharedOptions<Bot[], number> = {
  tickMs: TICK,
  spawn: (_id, ctx) => Array.from({ length: BOTS }, () => ({ x: ctx.random() * W, y: ctx.random() * H, out: 0 })),
  step: (bots, hits, near, { tick }) =>
    bots.map((b, i) => {
      if (hits.some((h) => h.name === 'hit' && h.data === i)) return { ...b, out: tick + 3000 / TICK };
      if (tick < b.out) return b;
      const [prey] = [...near].sort((p, q) => gap(p, b) - gap(q, b));
      if (!prey) return b;
      const [dx, dy] = PLACES[i]!;
      return { ...b, ...towards(b, { x: prey.x + dx, y: prey.y + dy }, 5) };
    }),
};

playground(async (p: Player) => {
  const world = await p.world({ things: { hero }, room: { quick: { type: 'default', mode: p.room } } });
  const heroes = () => world.view<Hero>('hero');
  // The same id and rules on every screen. `near`: where the players are, for the bots to chase.
  const bots = world.shared<Bot[], number>('pack', { ...pack, near: () => [...heroes().values()].map(({ state: { x, y } }) => ({ x, y })) });

  // Ten states a second, drawn smoothly: a moment in the past, between the last two.
  const smooth = Array.from({ length: BOTS }, () => new InterpolationBuffer(150, { extrapolateMs: 150 }));
  bots.onState((all) => all.forEach((b, i) => smooth[i]!.push(performance.now(), b.x, b.y)));

  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const close = Object.assign(document.createElement('button'), { className: 'close', textContent: p.t('Close this page', 'Cerrar esta página') });
  p.view.append(canvas, close);
  const ctx = canvas.getContext('2d')!;
  canvas.onpointerdown = (e) => {
    const box = canvas.getBoundingClientRect();
    const at = { x: ((e.clientX - box.left) * W) / box.width, y: ((e.clientY - box.top) * H) / box.height };
    const hit = smooth.findIndex((s) => gap(s.sample(performance.now()), at) < 14);
    if (hit >= 0) bots.act('hit', hit);
    else world.move(at);
  };
  close.onclick = () => {
    close.disabled = true;
    canvas.style.opacity = '0.3';
    void world.leave();
    p.info(p.t('page closed', 'página cerrada'));
  };

  let leader: string | null = null;
  const draw = () => {
    if (close.disabled) return;
    ctx.fillStyle = '#0b0e14';
    ctx.fillRect(0, 0, W, H);
    for (const [id, { state }] of heroes()) dot(ctx, state, 10, id === p.me ? p.color : p.who(id).color);
    bots.state.forEach((b, i) => dot(ctx, smooth[i]!.sample(performance.now()), 7, bots.tick < b.out ? '#444b57' : '#ff6b6b'));
    if (bots.leader && bots.leader !== leader) {
      leader = bots.leader;
      const name = leader === p.me ? p.name : p.who(leader).name;
      p.log(p.t(`${name} leads the bots now`, `Ahora los bots los lleva ${name}`));
    }
    p.info(`${p.t('tick of the bots', 'paso de los bots')}: ${bots.tick}`);
    requestAnimationFrame(draw);
  };
  draw();
});

function gap(a: Hero, b: Hero): number {
  return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
}
/** From `a` towards `b`, `far` at most, inside the panel. */
function towards(a: Hero, b: Hero, far: number): Hero {
  const d = gap(a, b), k = d <= far ? 1 : far / d;
  return { x: clamp(a.x + (b.x - a.x) * k, W), y: clamp(a.y + (b.y - a.y) * k, H) };
}
function clamp(v: number, most: number): number {
  return Math.min(most - 8, Math.max(8, v));
}
function isPoint(v: unknown): v is Hero {
  return Number.isFinite((v as Hero | null)?.x) && Number.isFinite((v as Hero | null)?.y);
}
function dot(ctx: CanvasRenderingContext2D, { x, y }: Hero, r: number, color: string) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}
