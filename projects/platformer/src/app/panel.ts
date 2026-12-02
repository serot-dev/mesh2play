// Mesh2Play — developed by Serot.Dev — MIT License
// One player's screen: joins the room, waits for the others, races, shows the results. Several
// panels can share the page (each one a complete client with its own account and links).
import { Netplay } from '@mesh2play/mesh';
import type { ActionInput } from '@mesh2play/client';
import { BODY_IDS, isBodyId, type BodyId } from '../rules/bodies';
import { HZ, JUMP, RaceSim, isInput, raceTime, standings } from '../rules/race';
import { autopilot } from '../rules/autopilot';
import { ATHLETICS } from '../tracks/athletics';
import { connect, withLag, type Connection, type HubAccess } from './net';
import { Painter, VIEW_H, VIEW_W, type Look } from './render';
import { controlsScreen, createControls, touchButtons, type Action } from './controls';
import { ordinal, seconds, t } from './i18n';

const TICK_MS = 1000 / HZ;
/** Input delay never goes above 3 ticks (50 ms): beyond that the game feels slow; rollback covers the rest. */
const MAX_DELAY = 3;

/** Body names in the page language. */
export const bodyName = (b: BodyId): string =>
  ({ short: t('Short', 'Bajo'), tall: t('Tall', 'Alto'), heavy: t('Heavy', 'Pesado') })[b];

/** Messages between players before and after a race (the race itself is Netplay's). */
type Msg =
  | { t: 'pf.hi'; name: string; color: string; body: BodyId }
  | { t: 'pf.ping'; n: number }
  | { t: 'pf.pong'; n: number }
  | { t: 'pf.start'; match: string; players: { id: string; body: BodyId }[]; delay: number };

/** Checks a message from another player before using it: anything else is ignored. */
function parse(m: unknown): Msg | null {
  const v = m as Record<string, unknown>;
  if (!v || typeof v !== 'object') return null;
  if (v.t === 'pf.hi' && typeof v.name === 'string' && typeof v.color === 'string' && isBodyId(v.body))
    return {
      t: 'pf.hi',
      name: v.name.slice(0, 16),
      color: /^#[0-9a-f]{6}$/i.test(v.color) ? v.color : '#aaaaaa',
      body: v.body,
    };
  if ((v.t === 'pf.ping' || v.t === 'pf.pong') && Number.isSafeInteger(v.n))
    return { t: v.t, n: v.n as number };
  if (
    v.t === 'pf.start' &&
    typeof v.match === 'string' &&
    v.match.length <= 64 &&
    Array.isArray(v.players) &&
    v.players.length >= 1 &&
    v.players.length <= 8 &&
    Number.isInteger(v.delay) &&
    (v.delay as number) >= 0 &&
    (v.delay as number) <= MAX_DELAY
  ) {
    const players = (v.players as { id?: unknown; body?: unknown }[]).filter(
      (p) => typeof p?.id === 'string' && p.id.length <= 128 && isBodyId(p.body),
    ) as { id: string; body: BodyId }[];
    if (players.length === v.players.length && new Set(players.map((p) => p.id)).size === players.length)
      return { t: 'pf.start', match: v.match, players, delay: v.delay as number };
  }
  return null;
}

/** Settings shared by every panel of the page. */
export interface PanelOptions {
  hub: HubAccess;
  room: string;
  name: string;
  color: string;
  body: BodyId;
  /** Which gamepad is this player's (several players on one page), or 'any'. */
  pad: number | 'any';
  /** Keep the account in localStorage (one player per device) instead of in memory (several per page). */
  keep: boolean;
  /** Show the on-screen buttons. */
  touch: boolean;
}

/** One player: its panel on the page and everything behind it. */
export class RacePanel {
  readonly el: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly painter: Painter;
  private readonly input: ActionInput<Action>;
  private conn: Connection | null = null;
  private readonly looks = new Map<string, Look>();
  private readonly bodies = new Map<string, BodyId>();
  private body: BodyId;
  private race: {
    sim: RaceSim;
    play: Netplay<number>;
    startedAt: number;
    ticks: number;
    prev: Map<string, { x: number; y: number }>;
  } | null = null;
  private readonly lag = { ms: 0 };
  private preview: { key: string; sim: RaceSim } | null = null;
  private auto = false;
  private real = false;
  private pings = new Map<string, number[]>();
  private readonly status: HTMLElement;
  private readonly info: HTMLElement;
  private readonly overlay: HTMLElement;

  constructor(private readonly o: PanelOptions) {
    this.body = o.body;
    this.el = document.createElement('section');
    this.el.className = 'player';
    this.el.tabIndex = 0; // keys go to the panel you clicked: several players can share one keyboard
    this.el.innerHTML = `<header><span class="dot" style="background:${o.color}"></span><b></b><small>${t('connecting…', 'conectando…')}</small></header>
      <div class="stage"><canvas width="${VIEW_W}" height="${VIEW_H}"></canvas><div class="overlay"></div></div>
      <div class="bar">
        <label>${t('Body', 'Cuerpo')} <select class="body">${BODY_IDS.map((b) => `<option value="${b}"${b === o.body ? ' selected' : ''}>${bodyName(b)}</option>`).join('')}</select></label>
        <button class="start main" disabled>${t('Start race', 'Empezar carrera')}</button>
        <button class="controls">${t('Controls', 'Controles')}</button>
        <details><summary>${t('Test', 'Pruebas')}</summary>
          <label><input type="checkbox" class="auto"> ${t('Automatic runner', 'Corredor automático')}</label>
          <label><input type="checkbox" class="real"> ${t('Show the others only as they really were (late by the lag)', 'Ver a los demás solo como estaban de verdad (con el retraso de la latencia)')}</label>
          <label>${t('Simulated lag', 'Latencia simulada')}: <b class="lagv">0</b> ms <input type="range" class="lag" min="0" max="250" step="10" value="0"></label>
        </details>
      </div>
      <div class="info"></div><pre class="log"></pre>`;
    this.el.querySelector('b')!.textContent = o.name;
    this.status = this.el.querySelector('header small')!;
    this.info = this.el.querySelector('.info')!;
    this.overlay = this.el.querySelector('.overlay')!;
    this.canvas = this.el.querySelector('canvas')!;
    this.painter = new Painter(this.canvas.getContext('2d')!);
    this.input = createControls(this.el, o.pad);
    if (o.touch) touchButtons(this.el.querySelector('.stage')!, this.input);
    this.looks.set('', { name: o.name, color: o.color });
    this.wire();
    this.message(t('Connecting to the hub…', 'Conectando con el hub…'));
  }

  private wire(): void {
    const q = <T extends HTMLElement>(s: string) => this.el.querySelector<T>(s)!;
    this.canvas.addEventListener('pointerdown', () => this.el.focus());
    q<HTMLSelectElement>('.body').onchange = (e) => {
      this.body = (e.target as HTMLSelectElement).value as BodyId;
      this.hello();
      this.el.focus();
    };
    q<HTMLButtonElement>('.start').onclick = () => {
      this.el.focus();
      void this.start();
    };
    q<HTMLButtonElement>('.controls').onclick = () =>
      controlsScreen(this.el.querySelector('.stage')!, this.input, () => this.el.focus());
    q<HTMLInputElement>('.auto').onchange = (e) => (this.auto = (e.target as HTMLInputElement).checked);
    q<HTMLInputElement>('.real').onchange = (e) => (this.real = (e.target as HTMLInputElement).checked);
    q<HTMLInputElement>('.lag').oninput = (e) => {
      this.lag.ms = Number((e.target as HTMLInputElement).value);
      q('.lagv').textContent = String(this.lag.ms);
    };
  }

  /** Joins the room and starts listening to the other players. */
  async join(): Promise<void> {
    const conn = await connect(this.o.hub, this.o.room, this.o.name, this.o.keep);
    this.conn = conn;
    this.looks.set(conn.me, { name: this.o.name, color: this.o.color });
    this.bodies.set(conn.me, this.body);
    conn.links.onStatus((peer, status) => {
      if (status === 'open') this.hello(peer);
      if (status === 'closed') {
        this.looks.delete(peer);
        this.bodies.delete(peer);
      }
      this.lobby();
    });
    // The simulated lag (a test option) applies to these messages too, so the host measures it.
    conn.links.onMessage((from, raw) =>
      this.lag.ms > 0 ? setTimeout(() => this.receive(from, raw), this.lag.ms) : this.receive(from, raw),
    );
    this.lobby();
  }

  /** A message from another player in the room. */
  private receive(from: string, raw: unknown): void {
    const conn = this.conn;
    const m = parse(raw);
    if (!conn || !m) return;
    if (m.t === 'pf.hi') {
      this.looks.set(from, { name: m.name, color: m.color });
      this.bodies.set(from, m.body);
      this.lobby();
    } else if (m.t === 'pf.ping') conn.links.send(from, { t: 'pf.pong', n: m.n });
    else if (m.t === 'pf.pong') this.pings.get(from)?.push(performance.now() - m.n);
    else if (m.t === 'pf.start' && this.isHost(from)) this.begin(m);
  }

  /** Tells the others (or one of them) who this player is and which body it runs with. */
  private hello(to?: string): void {
    if (!this.conn) return;
    this.bodies.set(this.conn.me, this.body);
    const msg: Msg = { t: 'pf.hi', name: this.o.name, color: this.o.color, body: this.body };
    if (to) this.conn.links.send(to, msg);
    else this.conn.links.broadcast(msg);
  }

  /** Players known in the room (this one included), sorted. */
  private roster(): string[] {
    if (!this.conn) return [];
    return [this.conn.me, ...this.conn.links.open.filter((p) => this.bodies.has(p))].sort();
  }

  /** The room's host starts the races: the player with the lowest id, the same answer on every screen. */
  private isHost(id: string): boolean {
    return this.roster()[0] === id;
  }

  /** Updates the panel between races. */
  private lobby(): void {
    if (!this.conn) return;
    const players = this.roster();
    const host = this.isHost(this.conn.me);
    this.status.textContent = `${t('players in the room', 'jugadores en la sala')}: ${players.length}`;
    const racing = this.race && this.race.sim.state.phase !== 'done';
    const start = this.el.querySelector<HTMLButtonElement>('.start')!;
    start.disabled = !host || !!racing;
    start.hidden = !host;
    this.el.querySelector<HTMLSelectElement>('.body')!.disabled = !!racing;
    if (racing) return;
    if (!this.race) {
      const names = players.map((p) => this.looks.get(p)?.name ?? '?').join(', ');
      this.message(
        host
          ? t(
              `In the room: ${names}. Choose your body and start the race when everyone is here.`,
              `En la sala: ${names}. Elige tu cuerpo y empieza la carrera cuando estén todos.`,
            )
          : t(
              `In the room: ${names}. Choose your body; the race starts when ${this.looks.get(players[0]!)?.name ?? '?'} starts it.`,
              `En la sala: ${names}. Elige tu cuerpo; la carrera empieza cuando ${this.looks.get(players[0]!)?.name ?? '?'} la inicie.`,
            ),
      );
    }
  }

  /**
   * The host measures the round trip to each player and picks the input delay from the slowest one:
   * about the one-way time, at most 3 ticks (50 ms). Rollback hides the rest.
   */
  private async start(): Promise<void> {
    if (!this.conn) return;
    const players = this.roster();
    const others = players.filter((p) => p !== this.conn!.me);
    this.pings = new Map(others.map((p) => [p, []]));
    for (let i = 0; i < 3 && others.length; i++) {
      for (const p of others) this.conn.links.send(p, { t: 'pf.ping', n: performance.now() });
      await new Promise((r) => setTimeout(r, 120 + this.lag.ms * 2));
    }
    const rtt = Math.max(
      0,
      ...[...this.pings.values()].map((v) => (v.length ? [...v].sort((a, b) => a - b)[v.length >> 1]! : 0)),
    );
    const delay = Math.max(1, Math.min(MAX_DELAY, Math.ceil(rtt / 2 / TICK_MS)));
    const msg: Msg = {
      t: 'pf.start',
      match: crypto.randomUUID(),
      players: players.map((id) => ({ id, body: this.bodies.get(id)! })),
      delay,
    };
    this.conn.links.broadcast(msg);
    this.begin(msg);
  }

  /** Starts a race on this screen, the same setup as on every other screen. */
  private begin(m: Extract<Msg, { t: 'pf.start' }>): void {
    if (!this.conn) return;
    this.race?.play.dispose();
    this.race = null;
    this.painter.reset();
    const me = this.conn.me;
    if (!m.players.some((p) => p.id === me)) {
      this.message(
        t(
          'A race is on. You will run in the next one.',
          'Hay una carrera en marcha. Correrás en la siguiente.',
        ),
      );
      return;
    }
    const sim = new RaceSim({ track: ATHLETICS, players: m.players });
    const play = new Netplay<number>({
      links: withLag(this.conn.links, this.lag),
      me,
      players: m.players.map((p) => p.id),
      sim,
      emptyInput: 0,
      isInput,
      inputDelay: m.delay,
      match: m.match,
      // While another runner's input is on its way: keep pressing what it pressed for a few ticks
      // (0.13 s), then assume it let go. A runner never runs on for the whole lag.
      predict: (_p, last, ahead) => (ahead <= 8 ? last : 0),
      onDrop: (p) =>
        this.log(
          `${this.looks.get(p)?.name ?? '?'} ${t('lost the connection and left the race.', 'perdió la conexión y ha salido de la carrera.')}`,
        ),
      onLeftBehind: () =>
        this.message(
          t(
            'Your connection was lost and the race went on without you. You will run in the next one.',
            'Se perdió tu conexión y la carrera siguió sin ti. Correrás en la siguiente.',
          ),
        ),
    });
    this.race = { sim, play, startedAt: performance.now(), ticks: 0, prev: new Map() };
    this.message('');
    this.log(
      t(
        `Race started (input delay ${Math.round(m.delay * TICK_MS)} ms).`,
        `Carrera empezada (retardo de entrada ${Math.round(m.delay * TICK_MS)} ms).`,
      ),
    );
    this.lobby();
  }

  /** Called every animation frame: runs the ticks that are due by the clock, then draws. */
  frame(now: number): void {
    const race = this.race;
    if (!race) return this.idle();
    const { sim, play } = race;
    const due = Math.floor((now - race.startedAt) / TICK_MS);
    if (due - race.ticks > 10) race.startedAt = now - race.ticks * TICK_MS; // the tab slept: do not rush to catch up
    let steps = 0;
    while (race.ticks < due && steps++ < 4) {
      race.prev = new Map(
        sim.state.order.map((id) => [id, { x: sim.state.runners[id]!.x, y: sim.state.runners[id]!.y }]),
      );
      const input = this.auto ? autopilot(sim, this.conn!.me) : this.input.read();
      play.tick(input & ~(sim.state.phase === 'done' ? JUMP : 0));
      race.ticks++;
    }
    const alpha = Math.min(1, (now - race.startedAt) / TICK_MS - race.ticks + 1);
    const session = play.session;
    const settled =
      this.real && session.confirmedTick + 1 < session.tick
        ? (session.settledState(session.confirmedTick + 1) ?? null)
        : null;
    this.painter.draw({
      sim,
      me: this.conn!.me,
      looks: this.looks,
      prev: race.prev,
      alpha,
      settled: settled as typeof sim.state | null,
    });
    // What the browser check reads: this runner's position and the race phase.
    const mine = sim.state.runners[this.conn!.me];
    if (mine) Object.assign(this.el.dataset, { x: String(mine.x), phase: sim.state.phase });
    const st = play.stats;
    this.info.textContent = `tick ${sim.state.tick} · ${t('rollbacks', 'rollbacks')} ${st.rollbacks} · ${t('ticks replayed', 'ticks rehechos')} ${st.resimulatedTicks} · ${t('waits', 'esperas')} ${st.stalls}`;
    if (sim.state.phase === 'done' && !this.overlay.dataset.done) this.results(sim);
  }

  /** Before the first race: the runners in the room on the starting grid, with the bodies they chose. */
  private idle(): void {
    const ids = this.roster();
    if (!this.conn || ids.length === 0) return;
    const key = ids.map((id) => `${id}:${this.bodies.get(id)}`).join();
    if (this.preview?.key !== key)
      this.preview = {
        key,
        sim: new RaceSim({
          track: ATHLETICS,
          players: ids.map((id) => ({ id, body: this.bodies.get(id)! })),
        }),
      };
    this.painter.draw({
      sim: this.preview.sim,
      me: this.conn.me,
      looks: this.looks,
      prev: new Map(),
      alpha: 1,
      settled: null,
      preview: true,
    });
  }

  private results(sim: RaceSim): void {
    const order = standings(sim.state);
    this.overlay.dataset.done = '1';
    this.overlay.hidden = false;
    this.overlay.innerHTML = `<div class="sheet"><h3>${t('Results', 'Resultados')}</h3><table><tbody>${order
      .map((id, i) => {
        const look = this.looks.get(id) ?? { name: '?', color: '#aaa' };
        const time = raceTime(sim.state, id);
        return `<tr${id === this.conn?.me ? ' class="me"' : ''}><td>${ordinal(i + 1)}</td><td><span class="dot" style="background:${look.color}"></span> ${escape(look.name)}</td><td>${bodyName(sim.state.runners[id]!.body)}</td><td>${time >= 0 ? seconds(time, HZ) : t('did not finish', 'no llegó')}</td></tr>`;
      })
      .join(
        '',
      )}</tbody></table><p class="hint">${this.isHost(this.conn!.me) ? t('Start another race when you are ready.', 'Empieza otra carrera cuando quieras.') : t('Waiting for the next race.', 'Esperando a la siguiente carrera.')}</p></div>`;
    this.lobby();
  }

  /** A message over the canvas (empty hides it). */
  private message(text: string): void {
    delete this.overlay.dataset.done;
    this.overlay.hidden = !text;
    this.overlay.innerHTML = text ? `<div class="sheet"><p>${escape(text)}</p></div>` : '';
  }

  /** A line in this player's log (newest first). */
  log(text: string): void {
    const el = this.el.querySelector('.log')!;
    el.textContent = `${text}\n${el.textContent}`.split('\n').slice(0, 6).join('\n').trim();
  }

  /** Shows a failure on the panel. */
  fail(e: unknown): void {
    this.status.textContent = t('error', 'error');
    this.message(String(e));
  }
}

const escape = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
