// Mesh2Play — developed by Serot.Dev — MIT License
// A room, as the player goes through it: choose a runner, the waiting room (who is in, who is
// ready, the code to invite), the vote for the circuit, the race (with a pause menu), the results,
// and back to the waiting room. The vote opens by itself once everyone in the room is ready, public
// or private. Each race starts from how the last one finished; coins for the places. The host can
// add bots (three levels): the race drives them on every screen alike, so they need no network.
import { Netplay, weaveCanBridge } from '@mesh2play/mesh';
import type { HubClock } from '@mesh2play/hub';
import { BODIES, BODY_IDS, type BodyId } from '../rules/bodies';
import { GONE, HZ, RaceSim, coinsOf, coinsWon, isInput, raceTime, seedOf, standings } from '../rules/race';
import { BOT_LEVELS, isBotLevel, type BotLevel } from '../rules/bots';
import {
  MAX_PLAYERS,
  NAME_MAX,
  VOTE_MS,
  checkBots,
  checkLoadout,
  drawTrack,
  isBotId,
  isTrackId,
  newBot,
  pickHost,
  type Bot,
  type Loadout,
} from '../rules/room';
import { autopilot } from '../rules/autopilot';
import { TRACKS, trackById } from '../tracks';
import { SPRINT } from '../tracks/sprint';
import type { TrackData } from '../rules/track';
import { inviteLink, roomCode, withLag, type Connection } from './net';
import { FIGURE, drawFigure, paletteColor, type Look } from './render';
import { drawMinimap } from './minimap';
import { bodyName, selectScreen } from './select';
import { Stage, TICK_MS } from './stage';
import { runDue } from './pace';
import { escape, navigable } from './ui';
import type { RaceOutcome } from './profile';
import { lang, ordinal, seconds, t } from './i18n';
import { audio, musicFor } from './audio';
import { RaceSounds } from './sounds';
import { placeBadge } from './shop';

/** Input delay never goes above 3 ticks (50 ms): beyond that the game feels slow; rollback covers the rest. */
const MAX_DELAY = 3;
/** Everyone has to stay ready this long before the vote opens (a last-moment change of mind fits). */
const READY_MS = 2000;
/** Runners needed for a race in a room (a person and a bot will do; alone, there is the time trial). */
const MIN_PLAYERS = 2;

/** A bot level's name in the page language. */
const levelName = (l: BotLevel): string =>
  ({
    beginner: t('Beginner', 'Principiante'),
    veryEasy: t('Very easy', 'Muy fácil'),
    easy: t('Easy', 'Fácil'),
    normal: t('Normal', 'Normal'),
    hard: t('Hard', 'Difícil'),
  })[l];

/** A bot's name. */
const botName = (b: Bot): string => `Bot ${b.n}`;

/** A circuit's name in the page language. */
const trackName = (id: string): string =>
  (trackById(id) ?? (id === SPRINT.id ? SPRINT : TRACKS[0]!)).name[lang];

/** Messages between players around the races (the race itself is Netplay's). */
type Msg =
  /** `pc`: a computer (it hosts before phones and tablets, which sleep and change networks). */
  | { t: 'pf.hi'; name: string; look: Loadout; racing: boolean; ready: boolean; pc: boolean }
  | { t: 'pf.ping'; n: number }
  | { t: 'pf.pong'; n: number }
  | { t: 'pf.vote'; round: string; ends: number }
  | { t: 'pf.cancel'; round: string }
  | { t: 'pf.pick'; round: string; track: string }
  /** The host's bots, all of them (sent on every change and to whoever arrives). */
  | { t: 'pf.bots'; bots: Bot[] }
  | {
      t: 'pf.start';
      match: string;
      track: string;
      players: { id: string; body: BodyId }[];
      delay: number;
      /** The starting order the host chose (how the last race finished), front first. */
      grid: string[];
      /** Which of `players` are bots, and how well each runs. */
      bots: { id: string; level: BotLevel }[];
    };

const isId = (v: unknown, max = 128): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;

/** Checks a message from another player before using it: anything else is ignored. */
function parse(m: unknown): Msg | null {
  const v = m as Record<string, unknown>;
  if (!v || typeof v !== 'object') return null;
  switch (v.t) {
    case 'pf.hi': {
      const look = checkLoadout(v.look);
      return isId(v.name, 96) && look
        ? {
            t: 'pf.hi',
            name: v.name.slice(0, NAME_MAX),
            look,
            racing: v.racing === true,
            ready: v.ready === true,
            pc: v.pc === true,
          }
        : null;
    }
    case 'pf.ping':
    case 'pf.pong':
      return Number.isFinite(v.n) ? { t: v.t, n: v.n as number } : null;
    case 'pf.vote':
      return isId(v.round, 64) && Number.isSafeInteger(v.ends)
        ? { t: 'pf.vote', round: v.round, ends: v.ends as number }
        : null;
    case 'pf.cancel':
      return isId(v.round, 64) ? { t: 'pf.cancel', round: v.round } : null;
    case 'pf.pick':
      return isId(v.round, 64) && isTrackId(v.track)
        ? { t: 'pf.pick', round: v.round, track: v.track }
        : null;
    case 'pf.bots': {
      const bots = checkBots(v.bots);
      return bots ? { t: 'pf.bots', bots } : null;
    }
    case 'pf.start': {
      if (!isId(v.match, 64) || !(isTrackId(v.track) || v.track === SPRINT.id) || !Array.isArray(v.players))
        return null;
      if (v.players.length < 1 || v.players.length > MAX_PLAYERS) return null;
      if (!Number.isInteger(v.delay) || (v.delay as number) < 0 || (v.delay as number) > MAX_DELAY)
        return null;
      const players = (v.players as { id?: unknown; body?: unknown }[]).filter(
        (p) => isId(p?.id) && BODY_IDS.includes(p.body as BodyId),
      ) as { id: string; body: BodyId }[];
      if (players.length !== v.players.length || new Set(players.map((p) => p.id)).size !== players.length)
        return null;
      const ids = players.map((p) => p.id);
      const grid = Array.isArray(v.grid)
        ? (v.grid as unknown[]).filter((id): id is string => isId(id) && ids.includes(id))
        : [];
      if (!Array.isArray(v.grid) || grid.length !== v.grid.length || new Set(grid).size !== grid.length)
        return null;
      // Bots: some of the players, each once, with a bot id and a level; at least one person runs.
      if (!Array.isArray(v.bots)) return null;
      const bots = (v.bots as { id?: unknown; level?: unknown }[])
        .filter((b) => isBotId(b?.id) && ids.includes(b.id) && isBotLevel(b.level))
        .map((b) => ({ id: b.id as string, level: b.level as BotLevel }));
      if (bots.length !== v.bots.length || new Set(bots.map((b) => b.id)).size !== bots.length) return null;
      if (bots.length >= players.length) return null;
      return {
        t: 'pf.start',
        match: v.match,
        track: v.track as string,
        players,
        delay: v.delay as number,
        grid,
        bots,
      };
    }
  }
  return null;
}

/** Hidden options of the test page (several players side by side, for the browser check). */
export interface TestOptions {
  /** Race on this circuit at once, with no vote. */
  track?: string;
}

export interface RoomOptions {
  conn: Connection;
  clock: HubClock;
  name: string;
  look: Loadout;
  /** Which gamepad is this player's, or 'any'. */
  pad: number | 'any';
  touch: boolean;
  /** The runner or its colour was changed: keep it in the profile. */
  onLook: (look: Loadout) => void;
  /**
   * A race this player took part in has ended. It may answer with news to show on the results (the
   * medal colours this race unlocked), one line each.
   */
  onRace: (r: RaceOutcome) => Promise<string[]> | void;
  /** The player left the room. */
  onLeave: () => void;
  /** The colours this player has for a body (bought and earned ones included). */
  palettes?: (body: BodyId) => number[];
  /**
   * The shop, shown in `host` from the waiting room; `back` returns to the room with the runner the
   * player wears now (it may have put on another colour there).
   */
  shop?: (host: HTMLElement, back: (worn: Loadout) => void) => void;
  /** The best place this player has reached per body and circuit (for the medals on the circuit cards). */
  podium?: () => Partial<Record<BodyId, Record<string, number>>>;
  /** The runner is already chosen (a quick race, the test page): straight to the waiting room, ready. */
  chosen?: boolean;
  /** The test page: test options under the screen. */
  test?: TestOptions;
}

interface Race {
  sim: RaceSim;
  play: Netplay<number>;
  track: string;
  /** Input delay of the race, in ticks. */
  delay: number;
  startedAt: number;
  ticks: number;
  /** The tick of the last time sync. */
  synced: number;
  prev: Map<string, { x: number; y: number }>;
  recorded: boolean;
}

/** Another player as this screen knows it. */
interface Peer {
  look: Loadout;
  racing: boolean;
  ready: boolean;
  pc: boolean;
}

/** One player in a room: its screen and everything behind it. */
export class RoomView {
  readonly el: HTMLElement;
  private readonly stage: Stage;
  /** Names and colours of everyone met in the room (kept after they leave: a race may still name them). */
  private readonly looks = new Map<string, Look>();
  private readonly peers = new Map<string, Peer>();
  private look: Loadout;
  /** Ready: has chosen a runner and is waiting in the room. */
  private ready = false;
  /** The room's bots (the host adds and removes them; the others keep the host's list). */
  private bots: Bot[] = [];
  /** The level the host's "Add a bot" button gives. */
  private botLevel: BotLevel = 'normal';
  /** How the last race in this room finished (ids, first to last): the next starting grid. */
  private lastFinish: string[] = [];
  private race: Race | null = null;
  /** The open vote; `players`: who was ready when it opened (the host's screen only). */
  private vote: { round: string; ends: number; picks: Map<string, string>; players?: string[] } | null = null;
  /** Since when everyone in the room has been ready (the host's screen), or null. */
  private allReadySince: number | null = null;
  private starting = false;
  private gone = false;
  private preview: { key: string; sim: RaceSim } | null = null;
  private pings = new Map<string, number[]>();
  /** The sounds of the race on this screen. */
  private readonly sounds = new RaceSounds();
  /** Test page only: run automatically, add lag, draw the others as they really were. */
  private readonly lab = { auto: false, real: false, lag: { ms: 0 } };
  private readonly info: HTMLElement | null = null;
  /** The network readout (`?net` in the address, or the test page): how each link goes, waits, guesses. */
  private readonly netStats: HTMLElement | null = null;
  private netAt = 0;
  private netPrev = { stalls: 0, rollbacks: 0 };

  constructor(private readonly o: RoomOptions) {
    this.look = o.look;
    this.stage = new Stage(o.pad, o.touch);
    this.el = document.createElement('section');
    this.el.className = 'player';
    this.el.dataset.invite = inviteLink(o.conn.room);
    this.el.appendChild(this.stage.el);
    if (o.test) {
      const bar = document.createElement('div');
      bar.className = 'bar';
      bar.innerHTML = `<b>${escape(o.name)}</b>
        <label><input type="checkbox" class="auto"> ${t('Automatic runner', 'Corredor automático')}</label>
        <label><input type="checkbox" class="real"> ${t('Others as they really were', 'Los demás como estaban de verdad')}</label>
        <label>${t('Lag', 'Latencia')} <b class="lagv">0</b> ms <input type="range" class="lag" min="0" max="250" step="10" value="0"></label>
        <span class="info"></span>`;
      this.el.appendChild(bar);
      this.info = bar.querySelector('.info');
      bar.querySelector<HTMLInputElement>('.auto')!.onchange = (e) =>
        (this.lab.auto = (e.target as HTMLInputElement).checked);
      bar.querySelector<HTMLInputElement>('.real')!.onchange = (e) =>
        (this.lab.real = (e.target as HTMLInputElement).checked);
      bar.querySelector<HTMLInputElement>('.lag')!.oninput = (e) => {
        this.lab.lag.ms = Number((e.target as HTMLInputElement).value);
        bar.querySelector('.lagv')!.textContent = String(this.lab.lag.ms);
      };
    }
    if (o.test || new URLSearchParams(location.search).has('net')) {
      this.netStats = document.createElement('div');
      this.netStats.className = 'netstats';
      this.stage.el.appendChild(this.netStats);
    }
    this.looks.set(o.conn.me, { name: o.name, color: paletteColor(this.look.body, this.look.palette) });
    this.stage.onPause(
      () => this.racingNow && !this.stage.layer.childElementCount,
      () => this.stage.pause({ label: t('Leave the race', 'Abandonar carrera'), run: () => this.quitRace() }),
    );
    this.listen();
    // Nobody comes in ready: each player presses Ready in the waiting room (the test page excepted).
    if (o.chosen) {
      this.ready = !!o.test;
      this.hello();
      this.lobby();
    } else this.choose();
  }

  // ---- The players in the room

  private listen(): void {
    const { links } = this.o.conn;
    links.onStatus((peer, status) => {
      if (status === 'open') {
        this.hello(peer);
        if (this.bots.length && this.isHost(this.o.conn.me))
          links.send(peer, { t: 'pf.bots', bots: this.bots } satisfies Msg);
        // Someone arriving during the vote gets to vote too.
        if (this.vote && this.isHost(this.o.conn.me))
          links.send(peer, { t: 'pf.vote', round: this.vote.round, ends: this.vote.ends } satisfies Msg);
      }
      if (status === 'closed') {
        this.peers.delete(peer);
        this.race?.play.suspect(peer); // if it stays silent, out of the race in a second, not five
      }
      this.refresh();
    });
    // A player reachable only through the hub is in the room, but cannot race with this one. Said
    // once (the way can switch back and forth while a bridge is found), and again only if the player
    // was reachable for racing in between.
    const told = new Set<string>();
    links.onRoute((peer, route) => {
      if (route === 'none') this.race?.play.suspect(peer); // if it stays silent, out in a second
      if (route === 'direct' || route === 'bridge' || route === 'network') told.delete(peer);
      else if ((route === 'hub' || route === 'none') && this.peers.has(peer) && !told.has(peer)) {
        told.add(peer);
        this.note(
          `${this.looks.get(peer)?.name ?? '?'}: ${t('cannot connect to you for races (your networks do not let you meet, and nobody could carry it).', 'no puede conectarse contigo para correr (vuestras redes no os dejan, y nadie ha podido hacer de puente).')}`,
        );
      }
      this.refresh();
    });
    // The simulated lag (a test option) applies to these messages too, so the host measures it.
    links.onMessage((from, raw) =>
      this.lab.lag.ms > 0
        ? setTimeout(() => this.receive(from, raw), this.lab.lag.ms)
        : this.receive(from, raw),
    );
  }

  /** A message from another player in the room. */
  private receive(from: string, raw: unknown): void {
    const m = parse(raw);
    if (!m || this.gone) return;
    const { links } = this.o.conn;
    switch (m.t) {
      case 'pf.hi':
        this.looks.set(from, { name: m.name, color: paletteColor(m.look.body, m.look.palette) });
        this.peers.set(from, { look: m.look, racing: m.racing, ready: m.ready, pc: m.pc });
        this.refresh();
        break;
      case 'pf.ping':
        links.send(from, { t: 'pf.pong', n: m.n });
        break;
      case 'pf.pong':
        this.pings.get(from)?.push(performance.now() - m.n);
        break;
      case 'pf.vote':
        // Only the host opens votes; a vote too far in the future is not believed.
        if (this.isHost(from) && m.ends < this.o.clock.now() + VOTE_MS * 2 && this.vote?.round !== m.round) {
          this.vote = { round: m.round, ends: m.ends, picks: new Map() };
          this.showVote();
        }
        break;
      case 'pf.cancel':
        // Someone stopped being ready before the vote closed: no race without them, back to the room.
        if (this.isHost(from) && this.vote?.round === m.round) {
          this.vote = null;
          if (this.ready) this.lobby();
        }
        break;
      case 'pf.pick':
        if (this.vote?.round === m.round && this.o.clock.now() < this.vote.ends) {
          this.vote.picks.set(from, m.track);
          this.updateVote();
        }
        break;
      case 'pf.bots':
        if (this.isHost(from)) {
          this.bots = m.bots;
          this.lookBots();
          this.refresh();
        }
        break;
      case 'pf.start':
        // The short test circuit is only raced on the test page.
        if (this.isHost(from) && (m.track !== SPRINT.id || this.o.test)) this.begin(m);
        break;
    }
  }

  /** Tells the others (or one of them) who this player is, what it races with, whether it is ready or racing. */
  private hello(to?: string): void {
    const msg: Msg = {
      t: 'pf.hi',
      name: this.o.name,
      look: this.look,
      racing: this.racingNow,
      ready: this.ready,
      pc: this.pc,
    };
    if (to) this.o.conn.links.send(to, msg);
    else this.o.conn.links.broadcast(msg);
  }

  /** Everyone this screen can race with (this player included), sorted: reachable for live play. */
  private roster(): string[] {
    const { me, links } = this.o.conn;
    return [me, ...links.live.filter((p) => this.peers.has(p))].sort();
  }

  /** Everyone in the room this screen knows (this player included), sorted, those it cannot race with too. */
  private members(): string[] {
    const { me, links } = this.o.conn;
    return [me, ...links.open.filter((p) => this.peers.has(p))].sort();
  }

  /** Everyone in the room and its bots: people first (sorted), then the bots in the host's order. */
  private field(): string[] {
    return [...this.roster(), ...this.bots.map((b) => b.id)];
  }

  /** Whether `id` is ready for the next race (bots always are). */
  private isReady(id: string): boolean {
    if (id === this.o.conn.me) return this.ready;
    return isBotId(id) ? this.bots.some((b) => b.id === id) : !!this.peers.get(id)?.ready;
  }

  private loadoutOf(id: string): Loadout {
    if (id === this.o.conn.me) return this.look;
    return this.peers.get(id)?.look ?? this.bots.find((b) => b.id === id) ?? this.look;
  }

  /** Names and colours of the bots, for the waiting room, the race and the results. */
  private lookBots(): void {
    for (const b of this.bots)
      this.looks.set(b.id, { name: botName(b), color: paletteColor(b.body, b.palette) });
  }

  /** The host changes the bots: keeps the new list and sends it to everyone. */
  private setBots(bots: Bot[]): void {
    if (!this.isHost(this.o.conn.me)) return;
    this.bots = bots;
    this.lookBots();
    this.o.conn.links.broadcast({ t: 'pf.bots', bots } satisfies Msg);
    this.refresh();
  }

  /** The host makes room for people: while the room and its bots are more than a race holds, the last bot goes. */
  private fitBots(): void {
    const room = MAX_PLAYERS - this.roster().length;
    if (this.isHost(this.o.conn.me) && this.bots.length > Math.max(0, room))
      this.setBots(this.bots.slice(0, Math.max(0, room)));
  }

  /** This device is a computer (see `pf.hi`). */
  private readonly pc = weaveCanBridge();

  /**
   * The room's host opens the votes and starts the races: a computer before a phone or a tablet
   * (they sleep when locked and change networks), then the lowest id; the same answer on every
   * screen. The races themselves need no host: every runner sends its own inputs to the others.
   */
  private isHost(id: string): boolean {
    return pickHost(this.roster(), (p) => (p === this.o.conn.me ? this.pc : !!this.peers.get(p)?.pc)) === id;
  }

  private get racingNow(): boolean {
    return !!this.race && this.race.sim.state.phase !== 'done';
  }

  /** Whether someone in the room is in a race this player is not in (it arrived late). */
  private get busy(): boolean {
    return !this.racingNow && [...this.peers.values()].some((p) => p.racing);
  }

  /** Something about the room changed: update what is on screen. */
  private refresh(): void {
    this.fitBots();
    this.el.dataset.players = String(this.roster().length);
    this.el.dataset.bots = String(this.bots.length);
    if (this.stage.layer.querySelector('.lobby')) this.updateLobby();
  }

  // ---- Choosing a runner and the waiting room

  /**
   * The shop from the waiting room. The player is not ready while in it; back in the room, it wears
   * whatever it put on there.
   */
  private openShop(): void {
    const shop = this.o.shop;
    if (!shop) return;
    this.ready = false;
    this.hello();
    this.stage.sheet('');
    shop(this.stage.layer, (worn) => {
      if (this.gone) return;
      if (worn.body !== this.look.body || worn.palette !== this.look.palette) {
        this.look = worn;
        this.looks.set(this.o.conn.me, { name: this.o.name, color: paletteColor(worn.body, worn.palette) });
        this.o.onLook(worn);
        this.hello();
      }
      this.lobby();
    });
  }

  /** The "choose your runner" screen; confirming it makes this player ready. */
  private choose(): void {
    this.ready = false;
    audio.music('menu');
    this.hello();
    this.stage.sheet('');
    selectScreen(this.stage.layer, {
      look: this.look,
      palettes: this.o.palettes,
      confirm: t('Choose', 'Elegir'),
      back: () => (this.race ? this.lobby() : this.leave()),
      done: (look) => {
        this.look = look;
        this.looks.set(this.o.conn.me, { name: this.o.name, color: paletteColor(look.body, look.palette) });
        this.o.onLook(look);
        // Back in the waiting room, not ready yet: the player presses Ready there.
        this.ready = !!this.o.test;
        this.hello();
        this.lobby();
      },
    });
  }

  /** Ready, or not ready any more (the button in the waiting room). */
  private setReady(ready: boolean): void {
    this.ready = ready;
    this.hello();
    this.updateLobby();
  }

  /**
   * The waiting room: eight places, who is ready, the code (private rooms) and the invite link, and
   * the Ready button. The vote opens by itself when everyone is ready. The test page keeps a Start
   * button for its host.
   */
  private lobby(): void {
    if (this.gone) return;
    audio.music('menu');
    this.stage.sheet('');
    const code = roomCode(this.o.conn.room);
    this.stage.layer.innerHTML = `<div class="screen lobby">
      <header class="top">
        <h2>${code ? `${t('Private room', 'Sala privada')} <span class="code">${code}</span>` : t('Public room', 'Sala pública')}</h2>
        <span class="row">${this.race?.sim.state.phase === 'done' ? `<button data-results>${t('Results', 'Resultados')}</button>` : ''}<button data-invite>${t('Copy invite link', 'Copiar enlace')}</button></span>
      </header>
      <div class="slots">${Array.from({ length: MAX_PLAYERS }, () => '<div class="slot"><canvas width="90" height="80"></canvas><b></b><small></small><span class="bot-tools"></span></div>').join('')}</div>
      <div class="row bots" data-bots>
        <label>${t('Level', 'Nivel')} <select data-bot-level>${BOT_LEVELS.map((l) => `<option value="${l}"${l === this.botLevel ? ' selected' : ''}>${levelName(l)}</option>`).join('')}</select></label>
        <button data-add-bot>${t('Add a bot', 'Añadir bot')}</button>
      </div>
      <p class="hint" data-hint></p>
      <div class="row bottom">
        <button data-leave>${t('Leave the room', 'Salir de la sala')}</button>
        <button data-change>${t('Change runner', 'Cambiar corredor')}</button>
        ${this.o.shop ? `<button data-shop>${t('Shop', 'Tienda')}</button>` : ''}
        <button data-ready class="main" autofocus></button>
        ${this.o.test ? `<button data-start class="start">${t('Start', 'Empezar')}</button>` : ''}
      </div>
    </div>`;
    const el = this.stage.layer.firstElementChild as HTMLElement;
    const invite = el.querySelector<HTMLButtonElement>('[data-invite]')!;
    invite.onclick = () =>
      void navigator.clipboard?.writeText(inviteLink(this.o.conn.room)).then(
        () => (invite.textContent = t('Link copied', 'Enlace copiado')),
        () => prompt(t('Invite link', 'Enlace de invitación'), inviteLink(this.o.conn.room)),
      );
    el.querySelector<HTMLButtonElement>('[data-leave]')!.onclick = () => this.leave();
    el.querySelector<HTMLButtonElement>('[data-change]')!.onclick = () => this.choose();
    const shop = el.querySelector<HTMLButtonElement>('[data-shop]');
    if (shop) shop.onclick = () => this.openShop();
    const again = el.querySelector<HTMLButtonElement>('[data-results]');
    if (again && this.race) {
      const race = this.race;
      again.onclick = () => this.showResults(race);
    }
    el.querySelector<HTMLButtonElement>('[data-ready]')!.onclick = () => this.setReady(!this.ready);
    el.querySelector<HTMLButtonElement>('[data-add-bot]')!.onclick = () => {
      if (this.field().length < MAX_PLAYERS) this.setBots([...this.bots, newBot(this.bots, this.botLevel)]);
    };
    el.querySelector<HTMLSelectElement>('[data-bot-level]')!.onchange = (e) => {
      const v = (e.target as HTMLSelectElement).value;
      if (isBotLevel(v)) this.botLevel = v;
    };
    // A bot's own buttons (the host's screen): its level, one step at a time, and taking it out.
    el.querySelector<HTMLElement>('.slots')!.onclick = (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-bot]');
      if (!b) return;
      const id = b.dataset.bot!;
      if (b.dataset.do === 'remove') this.setBots(this.bots.filter((x) => x.id !== id));
      else
        this.setBots(
          this.bots.map((x) =>
            x.id === id
              ? { ...x, level: BOT_LEVELS[(BOT_LEVELS.indexOf(x.level) + 1) % BOT_LEVELS.length]! }
              : x,
          ),
        );
    };
    const start = el.querySelector<HTMLButtonElement>('[data-start]');
    if (start)
      start.onclick = () => {
        if (this.o.test?.track) void this.start(this.o.test.track);
        else this.openVote();
      };
    navigable(el, { back: () => this.leave() });
    this.updateLobby();
  }

  /** Fills the waiting room's places and buttons from what is known now. */
  private updateLobby(): void {
    const el = this.stage.layer.querySelector<HTMLElement>('.lobby');
    if (!el) return;
    const ids = [...this.members(), ...this.bots.map((b) => b.id)].slice(0, MAX_PLAYERS);
    const people = this.roster();
    const me = this.o.conn.me;
    const host = this.isHost(me);
    this.o.conn.role = host ? 'host' : 'client';
    el.querySelectorAll<HTMLElement>('.slot').forEach((slot, i) => {
      const id = ids[i];
      const canvas = slot.querySelector('canvas')!;
      const ctx = canvas.getContext('2d')!;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      slot.classList.toggle('empty', !id);
      slot.classList.toggle('me', id === me);
      const bot = this.bots.find((b) => b.id === id);
      slot.classList.toggle('bot', !!bot);
      const tools = slot.querySelector<HTMLElement>('.bot-tools')!;
      const toolsHtml =
        bot && host
          ? `<button data-bot="${bot.id}" data-do="level">${t('Level', 'Nivel')}</button><button data-bot="${bot.id}" data-do="remove" aria-label="${t('Remove', 'Quitar')}">✕</button>`
          : '';
      if (tools.innerHTML !== toolsHtml) tools.innerHTML = toolsHtml;
      if (!id) {
        slot.querySelector('b')!.textContent = t('Free', 'Libre');
        slot.querySelector('small')!.textContent = '';
        return;
      }
      const look = this.loadoutOf(id);
      const scale = Math.min(1.3, (canvas.height - 8) / (BODIES[look.body].h * FIGURE));
      const w = BODIES[look.body].w * FIGURE * scale;
      const h = BODIES[look.body].h * FIGURE * scale;
      drawFigure(
        ctx,
        look.body,
        paletteColor(look.body, look.palette),
        canvas.width / 2 - w / 2,
        canvas.height - 4 - h,
        scale,
        1,
        null,
        id === me,
      );
      slot.querySelector('b')!.textContent =
        `${this.isHost(id) ? '♛ ' : ''}${this.looks.get(id)?.name ?? '?'}`;
      const racing = id !== me && this.peers.get(id)?.racing;
      const unreachable = id !== me && !bot && !people.includes(id);
      slot.querySelector('small')!.textContent = bot
        ? `🤖 ${levelName(bot.level)}`
        : unreachable
          ? t('Cannot connect', 'No se puede conectar')
          : racing
          ? t('Racing', 'Corriendo')
          : this.isReady(id)
            ? `✓ ${t('Ready', 'Listo')}`
            : t('Choosing…', 'Eligiendo…');
    });
    const everyone = people.every((id) => this.isReady(id));
    // Only the host adds bots, while there is room for one.
    el.querySelector<HTMLElement>('[data-bots]')!.hidden = !host;
    el.querySelector<HTMLButtonElement>('[data-add-bot]')!.disabled = ids.length >= MAX_PLAYERS;
    const ready = el.querySelector<HTMLButtonElement>('[data-ready]')!;
    ready.textContent = this.ready ? t('Not ready', 'No estoy listo') : t('Ready', 'Listo');
    ready.classList.toggle('on', this.ready);
    const start = el.querySelector<HTMLButtonElement>('[data-start]');
    if (start) {
      start.hidden = !host;
      start.disabled = !everyone || this.busy || !!this.vote;
    }
    const waiting = people.filter((id) => !this.isReady(id)).map((id) => this.looks.get(id)?.name ?? '?');
    const hint = el.querySelector<HTMLElement>('[data-hint]')!;
    hint.textContent = this.busy
      ? t(
          'A race is on. You will run in the next one.',
          'Hay una carrera en marcha. Correrás en la siguiente.',
        )
      : ids.length < MIN_PLAYERS
        ? t(
            'Waiting for more runners. Friends can join with the invite link (or the host can add bots).',
            'Esperando a más corredores. Tus amigos pueden entrar con el enlace (o el anfitrión puede añadir bots).',
          )
        : everyone
          ? t('Everyone is ready: the vote opens now.', 'Todos están listos: ahora se abre la votación.')
          : t(
              `The vote opens when everyone is ready. Waiting for: ${waiting.join(', ')}.`,
              `La votación se abre cuando todos estén listos. Falta: ${waiting.join(', ')}.`,
            );
  }

  /**
   * The host opens the vote once everyone in the room has been ready for a moment and no race is on.
   * At least two runners: two people, or one person and a bot. Called every frame.
   */
  private maybeOpenVote(): void {
    const ids = this.roster();
    const can =
      this.isHost(this.o.conn.me) &&
      !this.vote &&
      !this.racingNow &&
      !this.busy &&
      !this.starting &&
      !this.o.test?.track &&
      ids.length + this.bots.length >= MIN_PLAYERS &&
      ids.every((id) => this.isReady(id));
    if (!can) {
      this.allReadySince = null;
      return;
    }
    const now = performance.now();
    this.allReadySince ??= now;
    if (now - this.allReadySince >= READY_MS) {
      this.allReadySince = null;
      this.openVote();
    }
  }

  // ---- The vote

  /** The host opens the vote for the next circuit; it closes at the same hub time on every screen. */
  private openVote(): void {
    if (this.gone || !this.isHost(this.o.conn.me) || this.vote || this.racingNow) return;
    const msg: Msg = {
      t: 'pf.vote',
      round: crypto.randomUUID(),
      ends: Math.round(this.o.clock.now() + VOTE_MS),
    };
    this.vote = {
      round: msg.round,
      ends: msg.ends,
      picks: new Map(),
      players: this.roster().filter((id) => this.isReady(id)),
    };
    this.o.conn.links.broadcast(msg);
    this.showVote();
  }

  /** The vote sheet: a card per circuit, with its miniature and its votes so far, and the time left. */
  private showVote(): void {
    if (!this.ready) return; // still choosing a runner: this race goes on without us
    this.stage.layer.innerHTML = '';
    const box = this.stage.sheet(
      `<h3>${t('Vote for the circuit', 'Vota el circuito')} <small class="hint" data-left></small></h3>
       <div class="vote">${TRACKS.map(
         (tr) =>
           `<button data-track="${tr.id}"><canvas width="220" height="70"></canvas><b>${escape(tr.name[lang])}</b><small data-votes></small>${placeBadge(this.o.podium?.()[this.look.body]?.[tr.id], this.look.body)}</button>`,
       ).join('')}</div>
       <p class="hint">${t('The more votes a circuit has, the more likely it is.', 'Cuantos más votos tenga un circuito, más probable es.')}</p>`,
      {},
    );
    for (const b of box.querySelectorAll<HTMLButtonElement>('button[data-track]')) {
      drawMinimap(b.querySelector('canvas')!, trackById(b.dataset.track!)!);
      b.onclick = () => this.pick(b.dataset.track!);
    }
    this.updateVote();
  }

  private updateVote(): void {
    const v = this.vote;
    if (!v) return;
    const box = this.stage.el.querySelector('.overlay .sheet')!;
    const mine = v.picks.get(this.o.conn.me);
    for (const b of box.querySelectorAll<HTMLButtonElement>('button[data-track]')) {
      const n = [...v.picks.values()].filter((p) => p === b.dataset.track).length;
      b.classList.toggle('on', mine === b.dataset.track);
      b.querySelector('[data-votes]')!.textContent = n ? '●'.repeat(n) : t('no votes', 'sin votos');
    }
    this.tickClock();
  }

  /** This player votes for a circuit (it can change its mind until the vote closes). */
  private pick(track: string): void {
    if (!this.vote || this.o.clock.now() >= this.vote.ends) return;
    this.vote.picks.set(this.o.conn.me, track);
    this.o.conn.links.broadcast({ t: 'pf.pick', round: this.vote.round, track } satisfies Msg);
    this.updateVote();
  }

  // ---- The race

  /**
   * The host measures the round trip to each player and picks the input delay from the slowest one:
   * about the one-way time, at most 3 ticks (50 ms). Rollback hides the rest. The starting grid is
   * drawn from the match id, so it is random and the same on every screen. Only players who are
   * ready run.
   */
  private async start(track: string): Promise<void> {
    if (this.starting) return;
    this.starting = true;
    try {
      const { me, links } = this.o.conn;
      // The starting grid is how the last race finished: the winner in front. Players who did not run
      // it go behind (the race draws their order).
      // People first, then bots while there is room.
      let players = [
        ...this.roster().filter((id) => this.isReady(id) && !(id !== me && this.peers.get(id)?.racing)),
        ...this.bots.map((b) => b.id),
      ].slice(0, MAX_PLAYERS);
      const rank = (id: string) => {
        const i = this.lastFinish.indexOf(id);
        return i < 0 ? MAX_PLAYERS : i;
      };
      players.sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1));
      const others = players.filter((p) => p !== me);
      this.pings = new Map(others.map((p) => [p, []]));
      for (let i = 0; i < 3 && others.length; i++) {
        for (const p of others) links.send(p, { t: 'pf.ping', n: performance.now() } satisfies Msg);
        await new Promise((r) => setTimeout(r, 120 + this.lab.lag.ms * 2));
      }
      // Only players who answer run: a link that looks open but carries nothing (a phone that just
      // changed networks) used to put a runner in the race who never got the start, and the others
      // waited for it, then raced against it standing still. A slow one gets up to a second more.
      const silent = (): string[] => others.filter((p) => !this.bots.some((b) => b.id === p) && !this.pings.get(p)?.length);
      for (let waited = 0; silent().length && waited < 1000; waited += 100) await new Promise((r) => setTimeout(r, 100));
      const out = new Set(silent());
      if (out.size) players = players.filter((p) => !out.has(p));
      if (players.length < MIN_PLAYERS) {
        // Nobody left to race with: back to the room, where the vote opens again when all are ready.
        if (this.vote) links.broadcast({ t: 'pf.cancel', round: this.vote.round } satisfies Msg);
        this.vote = null;
        if (this.ready) this.lobby();
        return;
      }
      const rtt = Math.max(
        0,
        ...[...this.pings.values()].map((v) => (v.length ? [...v].sort((a, b) => a - b)[v.length >> 1]! : 0)),
      );
      const msg: Msg = {
        t: 'pf.start',
        match: crypto.randomUUID(),
        track,
        players: players.map((id) => ({ id, body: this.loadoutOf(id).body })),
        delay: Math.max(1, Math.min(MAX_DELAY, Math.ceil(rtt / 2 / TICK_MS))),
        grid: players.filter((id) => this.lastFinish.includes(id)),
        bots: this.bots.filter((b) => players.includes(b.id)).map((b) => ({ id: b.id, level: b.level })),
      };
      links.broadcast(msg);
      this.begin(msg);
    } finally {
      this.starting = false;
    }
  }

  /** Starts a race on this screen, the same setup as on every other screen. */
  private begin(m: Extract<Msg, { t: 'pf.start' }>): void {
    const { me } = this.o.conn;
    this.vote = null;
    if (!m.players.some((p) => p.id === me)) {
      // Not in this one (still choosing, or arrived as the vote closed): wait in the room.
      for (const p of m.players) {
        const peer = this.peers.get(p.id);
        if (peer) peer.racing = true;
      }
      if (this.ready) this.lobby();
      return;
    }
    this.race?.play.dispose();
    this.stage.painter.reset();
    this.sounds.reset();
    this.stage.layer.innerHTML = '';
    audio.music(musicFor(m.track));
    const track: TrackData = trackById(m.track) ?? SPRINT;
    const sim = new RaceSim({
      track,
      players: m.players,
      seed: seedOf(m.match),
      grid: m.grid, // the host's, so every screen starts the same grid
      bots: m.bots, // driven by the race itself, the same on every screen
    });
    const play = new Netplay<number>({
      links: withLag(this.o.conn.links, this.lab.lag),
      me,
      // Only people send inputs; the bots' come from the race.
      players: m.players.filter((p) => !isBotId(p.id)).map((p) => p.id),
      sim,
      emptyInput: 0,
      isInput,
      inputDelay: m.delay,
      match: m.match,
      // While another runner's input is on its way: keep pressing what it pressed for a few ticks
      // (0.13 s), then assume it let go. A runner never runs on for the whole lag.
      predict: (_p, last, ahead) => (ahead <= 8 ? last : 0),
      // A runner heard from nobody for 5 s is dropped (the default, 3 s, dropped players on phones
      // and relayed connections after a short hiccup).
      dropAfter: 300,
      // Up to 0.27 s guessed before waiting: a phone on Wi-Fi often has hiccups of 0.1-0.2 s, and
      // waiting is what makes the race stutter; a guess is corrected without stopping.
      maxPrediction: 16,
      // A runner who left stops on every screen at the same tick, and the race no longer waits for it.
      leftInput: GONE,
      onDrop: (p) => {
        // Not racing any more for this screen either: its room would wait for that race to end
        // (until the player came back and said so) before the next vote.
        const peer = this.peers.get(p);
        if (peer) peer.racing = false;
        this.note(`${this.looks.get(p)?.name ?? '?'} ${t('left the race.', 'ha salido de la carrera.')}`);
      },
      onLeftBehind: () => {
        this.race?.play.dispose();
        this.race = null;
        this.ready = !!this.o.test; // back in the room, it presses Ready for the next race
        this.hello(); // not racing any more: the others' rooms must not wait for this player
        this.lobby();
        this.stage.message(
          t(
            'You were disconnected (or the game was in the background) and the race went on without you. You will run in the next one.',
            'Te desconectaste (o el juego quedó en segundo plano) y la carrera siguió sin ti. Correrás en la siguiente.',
          ),
        );
      },
    });
    this.race = {
      sim,
      play,
      track: m.track,
      delay: m.delay,
      startedAt: performance.now(),
      ticks: 0,
      synced: -1,
      prev: new Map(),
      recorded: false,
    };
    this.stage.sheet('');
    this.hello();
    this.stage.el.focus();
  }

  /**
   * Leaves the race in the middle (the pause menu): the others go on; this player waits in the room,
   * not ready, until it presses Ready for the next one. It stayed ready, and alone with bots (or as
   * the host once the others had finished) the vote for the next circuit opened at once.
   */
  private quitRace(): void {
    this.race?.play.leave(); // the others drop this runner at once instead of waiting for its silence
    this.race = null;
    this.ready = !!this.o.test;
    this.stage.sheet('');
    this.hello();
    this.lobby();
  }

  /**
   * The network readout, once a second: per player, the way its link goes (TURN shows how this
   * player reaches the server: over TCP it is choppy) and the round trip; in a race, the input delay,
   * how far ahead of the others this screen runs, and the waits and corrections of the last second.
   */
  private async showNet(): Promise<void> {
    const { links, direct } = this.o.conn;
    const lines: string[] = [];
    const race = this.race;
    if (race) {
      const s = race.play.session.stats;
      lines.push(
        `delay ${race.delay} · ahead ${race.play.advantage.toFixed(1)} · waits ${s.stalls - this.netPrev.stalls}/s · fixes ${s.rollbacks - this.netPrev.rollbacks}/s`,
      );
      this.netPrev = { stalls: s.stalls, rollbacks: s.rollbacks };
    }
    for (const peer of links.peers) {
      const route = links.route(peer);
      const st = route === 'direct' ? await direct?.stats(peer) : undefined;
      const way = st ? (st.path === 'turn' ? `TURN/${st.relay ?? '?'}` : st.path) : route;
      lines.push(`${(this.looks.get(peer)?.name ?? peer.slice(0, 6)).slice(0, 12)}: ${way}${st?.rtt !== undefined ? ` ${st.rtt} ms` : ''}`);
    }
    if (this.netStats) this.netStats.textContent = lines.join('\n');
  }

  /** Called every animation frame: runs the ticks that are due by the clock, then draws. */
  frame(now: number): void {
    if (this.gone) return;
    this.maybeOpenVote();
    // The vote has closed: the host (whoever it is by then) draws the circuit and starts, unless someone
    // who was in the vote is no longer ready (changing runner): then no race goes on without them.
    if (this.vote && this.o.clock.now() >= this.vote.ends) {
      if (this.isHost(this.o.conn.me)) {
        const ids = this.roster();
        const dropped = (this.vote.players ?? ids).some((id) => ids.includes(id) && !this.isReady(id));
        if (dropped) {
          this.o.conn.links.broadcast({ t: 'pf.cancel', round: this.vote.round } satisfies Msg);
          this.vote = null;
          if (this.ready) this.lobby();
        } else if (!this.starting)
          void this.start(drawTrack(Object.fromEntries(this.vote.picks), this.vote.round));
      } else if (this.o.clock.now() > this.vote.ends + 10_000) {
        this.vote = null; // no race came: the host left; the next host opens a new vote
        this.lobby();
      }
    }
    if (this.netStats && now - this.netAt >= 1000) {
      this.netAt = now;
      void this.showNet();
    }
    const race = this.race;
    if (!race) return this.idle();
    const { sim, play } = race;
    runDue(
      race,
      now,
      () => {
        race.prev = new Map(
          sim.state.order.map((id) => [id, { x: sim.state.runners[id]!.x, y: sim.state.runners[id]!.y }]),
        );
        const input = this.lab.auto ? autopilot(sim, this.o.conn.me) : this.stage.read();
        return play.tick(sim.state.phase === 'done' ? 0 : input);
      },
      () => play.advantage,
    );
    for (const e of this.sounds.update(sim, this.o.conn.me)) audio.play(e.id, e.gain);
    const alpha = Math.min(1, (now - race.startedAt) / TICK_MS - race.ticks + 1);
    const session = play.session;
    const settled =
      this.lab.real && session.confirmedTick + 1 < session.tick
        ? (session.settledState(session.confirmedTick + 1) ?? null)
        : null;
    this.stage.painter.draw({
      sim,
      me: this.o.conn.me,
      looks: this.looks,
      prev: race.prev,
      alpha,
      settled: settled as typeof sim.state | null,
      actionKey: this.stage.actionKey,
      preview: sim.state.phase === 'done', // over: the picture alone behind the results and the room
    });
    // What the browser check reads: this runner's position, the race phase and how many run.
    const mine = sim.state.runners[this.o.conn.me];
    if (mine)
      Object.assign(this.el.dataset, {
        x: String(mine.x),
        phase: sim.state.phase,
        runners: String(sim.state.order.length),
      });
    if (this.info) {
      const st = play.stats;
      this.info.textContent = `tick ${sim.state.tick} · rollbacks ${st.rollbacks} · ${t('replayed', 'rehechos')} ${st.resimulatedTicks} · ${t('waits', 'esperas')} ${st.stalls}`;
    }
    if (sim.state.phase === 'done' && !race.recorded) this.finished(race);
  }

  /**
   * The race is over on this screen: the results and the record. Everyone is not ready again: each
   * presses Ready (or changes runner first) and the next vote opens when all are.
   */
  private finished(race: Race): void {
    race.recorded = true;
    const s = race.sim.state;
    const me = this.o.conn.me;
    this.lastFinish = standings(s);
    const news = this.o.onRace({
      track: race.track,
      body: s.runners[me]?.body ?? this.look.body,
      place: standings(s).indexOf(me) + 1,
      players: s.order.length,
      time: raceTime(s, me),
      coins: coinsWon(s, me),
    });
    void Promise.resolve(news).then((lines) => lines && this.news(race, lines));
    this.ready = !!this.o.test; // the test page races again at once
    this.hello();
    // The results on their own, over the race picture (without its HUD); from them, the waiting room,
    // where players arrive and leave, the host adds bots, anyone changes runner or colour, and
    // everyone presses Ready for the next race.
    this.showResults(race);
  }

  /** The results of a race on their own (the room's "Results" opens them again); closing goes to the room. */
  private showResults(race: Race): void {
    this.stage.layer.innerHTML = '';
    const box = this.stage.sheet(
      `${this.results(race)}
       <p class="hint">${t('Press Ready in the room when you want the next race: the vote opens when everyone is.', 'Pulsa Listo en la sala cuando quieras la siguiente carrera: la votación se abre cuando todos lo estén.')}</p>
       <div class="row center"><button data-close class="main" autofocus>${t('Continue to the room', 'Continuar a la sala')}</button></div>`,
      { back: () => this.closeResults() },
    );
    box.querySelector<HTMLButtonElement>('[data-close]')!.onclick = () => this.closeResults();
  }

  private closeResults(): void {
    this.stage.sheet('');
    this.lobby();
  }

  /**
   * Good news after a race (medal colours unlocked): one line each on the results while they are
   * showing, with a fanfare; once they are gone, as notes over the screen.
   */
  private news(race: Race, lines: string[]): void {
    if (!lines.length || this.gone) return;
    audio.play('powerUp');
    const box = this.race === race ? this.stage.el.querySelector('.overlay:not([hidden]) .sheet') : null;
    if (box) {
      const list = document.createElement('div');
      list.className = 'unlocked';
      list.setAttribute('role', 'status');
      for (const line of lines) {
        const p = document.createElement('p');
        p.textContent = line;
        list.appendChild(p);
      }
      box.querySelector('table')?.after(list);
    } else for (const line of lines) this.note(line);
  }

  /** The results table of the last race. */
  private results(race: Race): string {
    const s = race.sim.state;
    const rows = standings(s)
      .map((id, i) => {
        const look = this.looks.get(id) ?? { name: '?', color: '#aaa' };
        const time = raceTime(s, id);
        // Coins: those for the place, then those picked up on the way ("5 +12").
        const c = coinsOf(s, id);
        return `<tr${id === this.o.conn.me ? ' class="me"' : ''}><td>${ordinal(i + 1)}</td><td><span class="dot" style="background:${look.color}"></span> ${escape(look.name)}</td><td>${bodyName(s.runners[id]!.body)}</td><td>${time >= 0 ? seconds(time, HZ) : t('did not finish', 'no llegó')}</td><td class="coins" data-coins="${c.place + c.picked}"><span data-place-coins>${c.place}</span> <span class="picked" data-picked-coins>+${c.picked}</span></td></tr>`;
      })
      .join('');
    return `<h3>${t('Results', 'Resultados')} · ${escape(trackName(race.track))}</h3><table class="results"><thead><tr><th></th><th>${t('Runner', 'Corredor')}</th><th></th><th>${t('Time', 'Tiempo')}</th><th class="coins">${t('Coins: place +picked up', 'Monedas: puesto +recogidas')}</th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  /** No race on this screen: the runners in the room on the starting grid, behind the screens. */
  private idle(): void {
    const ids = this.field();
    const key = ids.map((id) => `${id}:${this.loadoutOf(id).body}`).join();
    if (this.preview?.key !== key)
      this.preview = {
        key,
        sim: new RaceSim({
          track: TRACKS[0]!,
          players: ids.map((id) => ({ id, body: this.loadoutOf(id).body })),
          seed: 0,
        }),
      };
    this.stage.painter.draw({
      sim: this.preview.sim,
      me: this.o.conn.me,
      looks: this.looks,
      prev: new Map(),
      alpha: 1,
      settled: null,
      preview: true,
    });
  }

  /** A short note over the race for a few seconds (and under the screen on the test page). */
  private note(text: string): void {
    this.stage.toast(text);
    if (this.info) this.info.textContent = text;
  }

  /** Called once a second: the vote's countdown. */
  tickClock(): void {
    const el = this.stage.el.querySelector('[data-left]');
    if (el && this.vote)
      el.textContent = `${Math.max(0, Math.ceil((this.vote.ends - this.o.clock.now()) / 1000))} s`;
  }

  /** Leaves the room (the race goes on without this player on the other screens). */
  leave(): void {
    if (this.gone) return;
    this.gone = true;
    this.race?.play.leave();
    this.race = null;
    this.o.conn.close();
    this.stage.destroy();
    this.el.remove();
    this.o.onLeave();
  }
}
