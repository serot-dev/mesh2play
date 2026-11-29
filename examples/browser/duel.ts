/**
 * Playable browser demo: rollback netcode vs. classic delay-based netcode.
 * You are BLUE (keyboard WASD/arrows + Space, or the touch stick + button).
 * RED is a bot on the "other side" of a simulated laggy network.
 */
import { hashState } from '@mesh2play/core';
import { InputRelay, RollbackSession, type ConfirmedFrame } from '@mesh2play/sync';
import { KeyboardDirection, VirtualJoystick, type DirectionState } from '@mesh2play/client';
import { ARENA_H, ARENA_W, ATTACK, DOWN, DuelSim, LEFT, RIGHT, UP, botInput, type DuelState } from '../duel/game';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const TICK_MS = 50;

// ---------- Input (screen direction → bitmask) ----------
const DIR_BITS = [UP, UP | RIGHT, RIGHT, DOWN | RIGHT, DOWN, DOWN | LEFT, LEFT, UP | LEFT];
let moveBits = 0, attackHeld = false;
const onDir = (s: DirectionState) => (moveBits = s.dir < 0 ? 0 : DIR_BITS[s.dir]!);
new KeyboardDirection().onChange(onDir);
new VirtualJoystick($('stick')).onChange(onDir);
addEventListener('keydown', (e) => e.code === 'Space' && (attackHeld = true));
addEventListener('keyup', (e) => e.code === 'Space' && (attackHeld = false));
const atk = $('attack');
atk.addEventListener('pointerdown', (e) => {
  attackHeld = true;
  e.preventDefault();
});
addEventListener('pointerup', () => (attackHeld = false));

// ---------- Match setup ----------
type Packet<T> = { at: number; msg: T };
interface Peer {
  id: 'a' | 'b';
  sim: DuelSim;
  session: RollbackSession<DuelState, number>;
  up: Packet<{ tick: number; input: number }>[];
  down: Packet<ConfirmedFrame<number>>[];
}
let peers: Peer[] = [], relay: InputRelay<number>, now = 0, latency = 4, rollback = true;
const confirmedLog: ConfirmedFrame<number>[] = [];

function newMatch() {
  latency = Number(($('latency') as HTMLInputElement).value) / TICK_MS;
  rollback = ($('mode') as HTMLInputElement).checked;
  relay = new InputRelay<number>({ emptyInput: 0, lateTicks: Math.ceil(latency * 2) + 4 });
  relay.join('a');
  relay.join('b');
  now = 0;
  confirmedLog.length = 0;
  // Delay-based netcode = wait a full round trip before applying your own input.
  const inputDelay = rollback ? 0 : Math.ceil(latency * 2);
  peers = (['a', 'b'] as const).map((id) => {
    const sim = new DuelSim();
    return { id, sim, session: new RollbackSession(sim, { players: ['a', 'b'], local: id, emptyInput: 0, inputDelay, maxPrediction: 40 }), up: [], down: [] };
  });
  $('latlabel').textContent = `${Math.round(latency * TICK_MS)} ms`;
}
$('latency').addEventListener('input', newMatch);
$('mode').addEventListener('change', newMatch);
$('restart').addEventListener('click', newMatch);
newMatch();

// ---------- Network + simulation tick ----------
setInterval(() => {
  for (const p of peers) {
    const input = p.id === 'a' ? moveBits | (attackHeld ? ATTACK : 0) : botInput(p.sim.state, 'b', 'a', now);
    const sent = p.session.addLocalInput(input);
    p.up.push({ at: now + latency, msg: sent });
    for (const f of p.down.filter((d) => d.at <= now)) p.session.addConfirmedFrame(f.msg.tick, f.msg.inputs);
    p.down = p.down.filter((d) => d.at > now);
    if (!rollback) {
      // Delay-based: only simulate ticks whose inputs are all confirmed.
      if (p.session.confirmedTick >= p.session.tick) p.session.advance();
    } else p.session.advance();
  }
  for (const p of peers) {
    for (const m of p.up.filter((u) => u.at <= now)) relay.submit(p.id, m.msg.tick, m.msg.input);
    p.up = p.up.filter((u) => u.at > now);
  }
  const frame = relay.confirmNext();
  if (frame) {
    confirmedLog.push(frame);
    for (const p of peers) p.down.push({ at: now + latency, msg: frame });
  }
  now++;
}, TICK_MS);

// ---------- Rendering ----------
function draw(canvas: HTMLCanvasElement, s: DuelState, me: 'a' | 'b') {
  const ctx = canvas.getContext('2d')!;
  const w = canvas.width, h = canvas.height, k = w / ARENA_W;
  ctx.fillStyle = '#0f1420';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#1e2a40';
  ctx.beginPath();
  for (let x = 0; x <= ARENA_W; x += 100) {
    ctx.moveTo(x * k, 0);
    ctx.lineTo(x * k, h);
  }
  for (let y = 0; y <= ARENA_H; y += 100) {
    ctx.moveTo(0, y * k);
    ctx.lineTo(w, y * k);
  }
  ctx.stroke();
  for (const [id, f] of Object.entries(s.fighters)) {
    const color = id === 'a' ? '#4da3ff' : '#ff5a5a';
    ctx.beginPath();
    ctx.arc(f.x * k, f.y * k, 15, 0, Math.PI * 2);
    ctx.fillStyle = f.flash ? '#ffffff' : color;
    ctx.fill();
    if (id === me) {
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#ffd84d';
      ctx.stroke();
      ctx.lineWidth = 1;
    }
    ctx.fillStyle = '#222';
    ctx.fillRect(f.x * k - 22, f.y * k - 28, 44, 5);
    ctx.fillStyle = color;
    ctx.fillRect(f.x * k - 22, f.y * k - 28, (44 * f.hp) / 100, 5);
    ctx.fillStyle = '#c9d3e6';
    ctx.font = '11px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(id === 'a' ? 'blue' : 'red', f.x * k, f.y * k + 30);
  }
  if (s.winner) {
    ctx.fillStyle = 'rgba(0,0,0,.55)';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 22px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(s.winner === me ? 'Victory' : 'Defeat', w / 2, h / 2);
  }
}

function frame() {
  const [a, b] = peers;
  draw($('screenA'), a!.sim.state, 'a');
  draw($('screenB'), b!.sim.state, 'b');
  // Compare both screens at the last tick confirmed by both.
  const upTo = Math.min(a!.session.confirmedTick, b!.session.confirmedTick);
  const ref = new DuelSim();
  for (const f of confirmedLog) if (f.tick <= upTo) ref.step(f.inputs);
  const lag = a!.session.tick - a!.session.confirmedTick;
  $('stats').textContent =
    `rollbacks ${a!.session.stats.rollbacks} · re-simulated ticks ${a!.session.stats.resimulatedTicks} · ` +
    `predicting ${Math.max(0, lag)} ticks ahead · confirmed state ${hashState(ref.state).toString(16)}`;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
