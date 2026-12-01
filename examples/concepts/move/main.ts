// Mesh2Play — developed by Serot.Dev — MIT License
// Move a player and see it on another screen: the "hello world" of online games.
// Each player sends its own position straight to the others (peer to peer); the hub only
// introduces them. Click or tap inside a panel to walk there, or use the arrow keys.
import { HubSignaler, PeerLinks } from '@mesh2play/mesh';
import { playground, type Player } from '../kit';

type Pos = { t: 'pos'; name: string; color: string; x: number; y: number };
// Never trust what arrives from another player: check its shape before using it.
const isPos = (m: unknown): m is Pos => {
  const v = m as Pos;
  return (
    v?.t === 'pos' &&
    typeof v.name === 'string' &&
    typeof v.color === 'string' &&
    Number.isFinite(v.x) &&
    Number.isFinite(v.y)
  );
};

playground(async (p: Player) => {
  // 1. Join a room on the hub. 2. Get the players already in it. 3. Connect directly to them.
  const signaler = new HubSignaler({ hub: p.game.hub!, room: p.room, peer: p.me });
  const links = new PeerLinks({ signaler, me: p.me });
  links.connectAll(await signaler.start());
  setInterval(
    () =>
      void signaler.start().then(
        (peers) => links.connectAll(peers),
        () => {},
      ),
    2000,
  ); // newcomers

  const W = 320,
    H = 220;
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H, tabIndex: 0 });
  p.view.appendChild(canvas);
  const me = { x: 60 + Math.random() * 200, y: 60 + Math.random() * 100 };
  const target = { ...me };
  const others = new Map<string, Pos & { drawX: number; drawY: number }>();

  // Input: click or tap to walk there (hold and drag to steer), or hold the arrow keys (two at
  // once go diagonally). Keys are tracked while held, so movement does not wait for key repeat.
  const held = new Set<string>();
  canvas.addEventListener('keydown', (e) => {
    if (!e.key.startsWith('Arrow')) return;
    held.add(e.key);
    e.preventDefault();
  });
  canvas.addEventListener('keyup', (e) => held.delete(e.key));
  canvas.addEventListener('blur', () => held.clear()); // a key released elsewhere must not stick
  let dragging = false;
  const aim = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    target.x = ((e.clientX - r.left) / r.width) * W;
    target.y = ((e.clientY - r.top) / r.height) * H;
  };
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    canvas.focus();
    dragging = true;
    aim(e);
  });
  canvas.addEventListener('pointermove', (e) => dragging && aim(e));
  canvas.addEventListener('pointerup', () => (dragging = false));

  // Receive: keep the latest position of each player.
  links.onMessage((from, msg) => {
    if (!isPos(msg)) return;
    const o = others.get(from);
    others.set(from, { ...msg, drawX: o?.drawX ?? msg.x, drawY: o?.drawY ?? msg.y });
  });
  links.onStatus((peer, status) => {
    if (status === 'open') p.log(p.t('connected to a player', 'conectado con un jugador'));
    if (status === 'closed') {
      others.delete(peer);
      p.log(p.t('a player left', 'un jugador se ha ido'));
    }
  });

  // Send: our position 15 times a second. `reliable: false` = like UDP: a lost packet is not
  // resent, the next one replaces it (right for positions, never for purchases).
  setInterval(
    () =>
      links.broadcast(
        { t: 'pos', name: p.name, color: p.color, x: Math.round(me.x), y: Math.round(me.y) } satisfies Pos,
        { reliable: false },
      ),
    1000 / 15,
  );

  // Draw 60 times a second; others glide towards their last known position (smooth, not jumpy).
  const ctx = canvas.getContext('2d')!;
  const draw = () => {
    const kx = (held.has('ArrowRight') ? 1 : 0) - (held.has('ArrowLeft') ? 1 : 0);
    const ky = (held.has('ArrowDown') ? 1 : 0) - (held.has('ArrowUp') ? 1 : 0);
    if (kx || ky) {
      // Keys win over a click target: move, and make the target follow so it does not pull back.
      me.x = Math.min(W - 10, Math.max(10, me.x + kx * 3));
      me.y = Math.min(H - 10, Math.max(10, me.y + ky * 3));
      target.x = me.x;
      target.y = me.y;
    } else {
      me.x += Math.sign(target.x - me.x) * Math.min(3, Math.abs(target.x - me.x));
      me.y += Math.sign(target.y - me.y) * Math.min(3, Math.abs(target.y - me.y));
    }
    ctx.fillStyle = '#0b0e14';
    ctx.fillRect(0, 0, W, H);
    for (const o of others.values()) {
      o.drawX += (o.x - o.drawX) * 0.25;
      o.drawY += (o.y - o.drawY) * 0.25;
      dot(ctx, o.drawX, o.drawY, o.color, o.name, false);
    }
    dot(ctx, me.x, me.y, p.color, p.name, true);
    requestAnimationFrame(draw);
  };
  draw();
});

function dot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  name: string,
  mine: boolean,
) {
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
