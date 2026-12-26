// Mesh2Play — developed by Serot.Dev — MIT License
// Move a player and see it on another screen: the "hello world" of online games.
// Each player runs its own hero, at once; the others run it too, with the same rules and the input
// it sends when it changes, so they see it where it is. There is no game server.
// Click or tap inside a panel to walk there, or hold the arrow keys.
import { own } from 'mesh2play';
import { playground, type Player } from '../kit';
import { PointerTarget } from '../../shared/pointer';

const W = 320, H = 220, SPEED = 180; // pixels per second
type Hero = { x: number; y: number };
/** What a player asks for: a direction (keys), a place to walk to (a click), or neither. */
type Go = { dx: number; dy: number } | { to: Hero };

const isPoint = (v: unknown): v is Hero => Number.isFinite((v as Hero)?.x) && Number.isFinite((v as Hero)?.y);
const hero = own<Hero, Go>({
  spawn: (_id, ctx) => ({ x: 60 + ctx.random() * 200, y: 60 + ctx.random() * 100 }),
  idle: { dx: 0, dy: 0 },
  // The rules, one tick at a time: every screen runs them, so they use only what they are given.
  step: (h, go, { dt }) => {
    const [dx, dy] = 'to' in go ? [go.to.x - h.x, go.to.y - h.y] : [go.dx, go.dy];
    const far = Math.sqrt(dx * dx + dy * dy), step = SPEED * dt;
    if (!far) return h;
    if ('to' in go && far <= step) return go.to;
    return { x: clamp(h.x + (dx / far) * step, W), y: clamp(h.y + (dy / far) * step, H) };
  },
  // Never trust what arrives from another player: check its shape before using it.
  isState: isPoint,
  isInput: (v): v is Go => isPoint((v as { to?: unknown })?.to) || [-1, 0, 1].includes((v as { dx: number })?.dx) && [-1, 0, 1].includes((v as { dy: number })?.dy),
});
const clamp = (v: number, max: number) => Math.min(max - 10, Math.max(10, v));

playground(async (p: Player) => {
  // Everyone on this page, in one room: the hub introduces them, and from there they talk directly.
  const world = await p.world({ things: { hero }, room: { quick: { type: 'default', mode: p.room } } });
  world.on('join', () => p.log(p.t('connected to a player', 'conectado con un jugador')));
  world.on('leave', () => p.log(p.t('a player left', 'un jugador se ha ido')));

  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H, tabIndex: 0 });
  p.view.appendChild(canvas);
  const ctx = canvas.getContext('2d')!;
  const go = controls(canvas);

  const draw = () => {
    world.move(go()); // sent only when it changes
    ctx.fillStyle = '#0b0e14';
    ctx.fillRect(0, 0, W, H);
    // Everyone's hero, this player's too: where it is now, its corrections smoothed.
    for (const [id, { state }] of world.view<Hero>('hero')) {
      const mine = id === p.me;
      dot(ctx, state, mine ? p : p.who(id), mine);
    }
    requestAnimationFrame(draw);
  };
  draw();
});

/** What the player asks for now: held arrow keys (two at once go diagonally), or the last place clicked. */
function controls(canvas: HTMLCanvasElement): () => Go {
  const held = new Set<string>();
  canvas.addEventListener('keydown', (e) => {
    if (!e.key.startsWith('Arrow')) return;
    held.add(e.key);
    e.preventDefault();
  });
  canvas.addEventListener('keyup', (e) => held.delete(e.key));
  canvas.addEventListener('blur', () => held.clear()); // a key released elsewhere must not stick
  const pointer = new PointerTarget(canvas, W, H);
  const pair = (more: string, less: string) => (held.has(more) ? 1 : 0) - (held.has(less) ? 1 : 0);
  return () => {
    const dx = pair('ArrowRight', 'ArrowLeft'), dy = pair('ArrowDown', 'ArrowUp');
    if (dx || dy) pointer.clear(); // keys win over a click
    return pointer.target ? { to: { x: clamp(pointer.target.x, W), y: clamp(pointer.target.y, H) } } : { dx, dy };
  };
}

function dot(ctx: CanvasRenderingContext2D, { x, y }: Hero, { name, color }: { name: string; color: string }, mine: boolean) {
  ctx.beginPath();
  ctx.arc(x, y, 10, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  if (mine) {
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
  }
  ctx.fillStyle = '#e8e8e8';
  ctx.font = '12px system-ui';
  ctx.textAlign = 'center';
  ctx.fillText(name, x, y - 16);
}
