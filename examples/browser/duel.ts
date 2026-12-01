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
const TICK_MS = 50; // the game rules run at 20 ticks per second; the picture is drawn at the screen's rate
const es = new URLSearchParams(location.search).get('lang') === 'es';
const t = (en: string, sp: string) => (es ? sp : en);
if (es) {
  document.documentElement.lang = 'es';
  for (const el of document.querySelectorAll<HTMLElement>('[data-es]')) el.innerHTML = el.dataset.es!;
}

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
  /** Fighter positions before and after the last tick, to draw the moments in between. */
  before: Positions;
  after: Positions;
}
type Positions = Record<string, { x: number; y: number }>;
const positions = (s: DuelState): Positions =>
  Object.fromEntries(Object.entries(s.fighters).map(([id, f]) => [id, { x: f.x, y: f.y }]));
/** Where the opponent is drawn on each screen, so a rollback correction glides instead of jumping. */
const shown = new Map<string, { x: number; y: number }>();
let peers: Peer[] = [], relay: InputRelay<number>, now = 0, latency = 1, rollback = true;
let lastTickAt = performance.now();
// The confirmed state both screens must agree on, built step by step as ticks are confirmed.
let reference = new DuelSim(), confirmed: ConfirmedFrame<number>[] = [];

/** What a one-way latency usually means in real life. */
const latencyHint = (ms: number) =>
  ms === 0
    ? t('same machine', 'misma máquina')
    : ms <= 30
      ? t('same country', 'mismo país')
      : ms <= 60
        ? t('same continent', 'mismo continente')
        : ms <= 150
          ? t('another continent', 'otro continente')
          : t('very bad connection', 'conexión muy mala');

function newMatch() {
  latency = Number(($('latency') as HTMLInputElement).value) / TICK_MS;
  rollback = ($('mode') as HTMLInputElement).checked;
  relay = new InputRelay<number>({ emptyInput: 0, lateTicks: Math.ceil(latency * 2) + 4 });
  relay.join('a');
  relay.join('b');
  now = 0;
  reference = new DuelSim();
  confirmed = [];
  shown.clear();
  // Delay-based netcode = wait a full round trip before applying your own input.
  const inputDelay = rollback ? 0 : Math.ceil(latency * 2);
  peers = (['a', 'b'] as const).map((id) => {
    const sim = new DuelSim();
    const session = new RollbackSession(sim, { players: ['a', 'b'], local: id, emptyInput: 0, inputDelay, maxPrediction: 40 });
    return { id, sim, session, up: [], down: [], before: positions(sim.state), after: positions(sim.state) };
  });
  const ms = Math.round(latency * TICK_MS);
  $('latlabel').textContent = `${ms} ms · ${latencyHint(ms)}`;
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
    p.before = p.after;
    if (!rollback) {
      // Delay-based: only simulate ticks whose inputs are all confirmed.
      if (p.session.confirmedTick >= p.session.tick) p.session.advance();
    } else p.session.advance();
    p.after = positions(p.sim.state);
  }
  for (const p of peers) {
    for (const m of p.up.filter((u) => u.at <= now)) relay.submit(p.id, m.msg.tick, m.msg.input);
    p.up = p.up.filter((u) => u.at > now);
  }
  const frame = relay.confirmNext();
  if (frame) {
    confirmed.push(frame);
    for (const p of peers) p.down.push({ at: now + latency, msg: frame });
  }
  now++;
  lastTickAt = performance.now();
}, TICK_MS);

// ---------- Rendering ----------
/**
 * Draws one screen. The rules move in 50 ms steps, so each fighter is drawn part of the way between
 * its last two positions (`at`), which keeps the motion smooth at any screen rate. The opponent also
 * glides towards where it should be, so a rollback correction is not a visible jump. Only the
 * picture is smoothed: the game state is never changed.
 */
function draw(canvas: HTMLCanvasElement, p: Peer, at: number) {
  const s = p.sim.state, me = p.id;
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
    const from = p.before[id] ?? f, to = p.after[id] ?? f;
    let x = from.x + (to.x - from.x) * at, y = from.y + (to.y - from.y) * at;
    if (id !== me) {
      const key = me + id, g = shown.get(key) ?? { x, y };
      const far = Math.abs(x - g.x) + Math.abs(y - g.y) > 300; // a big jump (a restart): just go there
      g.x = far ? x : g.x + (x - g.x) * 0.35;
      g.y = far ? y : g.y + (y - g.y) * 0.35;
      shown.set(key, g);
      ({ x, y } = g);
    }
    x *= k;
    y *= k;
    ctx.beginPath();
    ctx.arc(x, y, 15, 0, Math.PI * 2);
    ctx.fillStyle = f.flash ? '#ffffff' : color;
    ctx.fill();
    if (id === me) {
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#ffd84d';
      ctx.stroke();
      ctx.lineWidth = 1;
    }
    ctx.fillStyle = '#222';
    ctx.fillRect(x - 22, y - 28, 44, 5);
    ctx.fillStyle = color;
    ctx.fillRect(x - 22, y - 28, (44 * f.hp) / 100, 5);
    ctx.fillStyle = '#c9d3e6';
    ctx.font = '11px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(id === 'a' ? t('blue', 'azul') : t('red', 'rojo'), x, y + 30);
  }
  if (s.winner) {
    ctx.fillStyle = 'rgba(0,0,0,.55)';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 22px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(s.winner === me ? t('Victory', 'Victoria') : t('Defeat', 'Derrota'), w / 2, h / 2);
  }
}

function frame() {
  const [a, b] = peers;
  const at = Math.min(1, (performance.now() - lastTickAt) / TICK_MS);
  draw($('screenA'), a!, at);
  draw($('screenB'), b!, at);
  // Step the reference only through the ticks both screens have confirmed (not the whole match again).
  const upTo = Math.min(a!.session.confirmedTick, b!.session.confirmedTick);
  while (confirmed.length && confirmed[0]!.tick <= upTo) reference.step(confirmed.shift()!.inputs);
  const lag = a!.session.tick - a!.session.confirmedTick;
  $('stats').textContent =
    `${t('rollbacks', 'rollbacks')} ${a!.session.stats.rollbacks} · ${t('re-simulated ticks', 'ticks rehechos')} ${a!.session.stats.resimulatedTicks} · ` +
    `${t('predicting', 'prediciendo')} ${Math.max(0, lag)} ${t('ticks ahead', 'ticks por delante')} · ${t('confirmed state', 'estado confirmado')} ${hashState(reference.state).toString(16)}`;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
