// Mesh2Play — developed by Serot.Dev — MIT License
// A room, as the player goes through it: choose a runner, the waiting room (who is in, who is
// ready, the code to invite), the vote for the circuit, the race (with a pause menu), the results,
// and back to the waiting room. The vote opens by itself once everyone in the room is ready, public
// or private. Each race starts from how the last one finished; coins for the places. Anyone in the
// room adds or takes out bots (five levels); in a race the host's screen runs them, predicted alike
// everywhere else.
//
// Online, nobody waits for anybody: each runner runs on its own screen, the others are predicted
// from what they send (OnlineRace), and a runner whose player is not there stands still. A player who
// closes the game and comes back during the race goes on with it where its runner was.
import { canCarry } from '@mesh2play/weave';
import type { World } from 'mesh2play';
import { BODIES, BODY_IDS, type BodyId } from '../rules/bodies';
import { HZ, RaceSim, coinsOf, coinsWon, raceTime, seedOf, standings, type RaceState } from '../rules/race';
import { START_MARGIN_MS, isRace } from '../rules/online';
import { WITNESSES } from '../rules/result';
import { BOT_LEVELS, isBotLevel, type BotLevel } from '../rules/bots';
import {
  MAX_PLAYERS,
  NAME_MAX,
  VOTE_MS,
  botNumber,
  botOf,
  changeBot,
  checkBotBook,
  checkLoadout,
  drawTrack,
  fitBots,
  isBotId,
  isTrackId,
  liveBots,
  mergeBots,
  newBot,
  pickHost,
  type Bot,
  type BotEntry,
  type Loadout,
} from '../rules/room';
import { TRACKS, trackById } from '../tracks';
import { SPRINT } from '../tracks/sprint';
import { Track, type TrackData } from '../rules/track';
import { OnlineRace, type RaceHolder } from './online-race';
import { FIGURE, drawFigure, paletteColor, type Look } from './render';
import { drawMinimap } from './minimap';
import { bodyName, selectScreen } from './select';
import { Stage, TICK_MS } from './stage';
import { escape, navigable } from './ui';
import type { RaceOutcome } from './profile';
import { lang, ordinal, seconds, t } from './i18n';
import { audio, musicFor } from './audio';
import { RaceSounds } from './sounds';
import { placeBadge } from './shop';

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

/** Messages between players around the races (the race itself goes through the world's runners). */
type Msg =
  /** `pc`: a computer (it hosts before phones and tablets, which sleep and change networks). `guest`: not for the rankings. */
  | { t: 'pf.hi'; name: string; look: Loadout; racing: boolean; ready: boolean; pc: boolean; guest: boolean }
  /** Just in the room: is there a race that this player was in? (It closed the game, or reloaded the page.) */
  | { t: 'pf.back' }
  /** The answer: that race, and its runner as it was. */
  | { t: 'pf.yours'; start: Start; state: RaceState }
  | { t: 'pf.ping'; n: number }
  | { t: 'pf.pong'; n: number }
  | { t: 'pf.vote'; round: string; ends: number }
  | { t: 'pf.cancel'; round: string }
  | { t: 'pf.pick'; round: string; track: string }
  /** The room's bots, every change to them (sent on each change and to whoever arrives). */
  | { t: 'pf.bots'; bots: BotEntry[] }
  | Start;

/** How a race starts, the same on every screen. */
interface Start {
  t: 'pf.start';
  match: string;
  track: string;
  players: { id: string; body: BodyId }[];
  /** The hub's time of tick 0: the countdown starts then on every screen. */
  at: number;
  /** The starting order the host chose (how the last race finished), front first. */
  grid: string[];
  /** Which of `players` are bots, and how well each runs. */
  bots: { id: string; level: BotLevel }[];
}

/** No race goes on for this long. */
const LONGEST_MS = 30 * 60_000;
/** A player who comes back asks for its race during this time in the room. */
const BACK_MS = 20_000;
/** Asking the others what it missed is said only if it takes this long. */
const ASKING_MS = 1500;

const isId = (v: unknown, max = 128): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;

/** Checks a message from another player before using it (`now`: the hub's time): anything else is ignored. */
function parse(m: unknown, now: number): Msg | null {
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
            guest: v.guest !== false,
          }
        : null;
    }
    case 'pf.back':
      return { t: 'pf.back' };
    case 'pf.yours': {
      const start = parse(v.start, now);
      return start?.t === 'pf.start' && isRace(v.state, new Track(trackById(start.track) ?? SPRINT)) ? { t: 'pf.yours', start, state: v.state } : null;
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
      const bots = checkBotBook(v.bots, now);
      return bots ? { t: 'pf.bots', bots } : null;
    }
    case 'pf.start': {
      if (!isId(v.match, 64) || !(isTrackId(v.track) || v.track === SPRINT.id) || !Array.isArray(v.players))
        return null;
      if (v.players.length < 1 || v.players.length > MAX_PLAYERS || !Number.isSafeInteger(v.at)) return null;
      if ((v.at as number) > now + VOTE_MS || (v.at as number) < now - LONGEST_MS) return null;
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
        at: v.at as number,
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
  /** This player's world, in the room. */
  world: World;
  /** The race the world's runner kind steps. */
  holder: RaceHolder;
  /** The test page: what arrives from the others is delayed by this many ms (its lag slider). */
  lag?: { ms: number };
  name: string;
  /** A guest: its results do not count for the rankings. */
  guest: boolean;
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
  /** The player left the room (`note`: why, when it was not its choice: kicked, the room closed). */
  onLeave: (note?: string) => void;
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
  online: OnlineRace;
  start: Start;
  /** People in it with an account: the rankings take the word of two besides the runner. */
  accounts: number;
  track: string;
  /** Where each runner was at the tick before the last one and at the last one, and when that ran (to draw in between). */
  prev: Map<string, { x: number; y: number }>;
  cur: Map<string, { x: number; y: number }>;
  tick: number;
  tickAt: number;
  recorded: boolean;
  /** Since when it has been asking the others what this player missed (0: it is not; Infinity: it is, and said so). */
  asking: number;
}

/** Another player as this screen knows it. */
interface Peer {
  look: Loadout;
  racing: boolean;
  ready: boolean;
  pc: boolean;
  guest: boolean;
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
  /** Every change to the room's bots (anyone in the room makes them; the latest of each bot wins). */
  private book: BotEntry[] = [];
  /** The room's bots now, by number (from `book`). */
  private bots: Bot[] = [];
  /** The level this screen's "Add a bot" button gives. */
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
  /** Until when this player, just in, asks whether a race it was in goes on. */
  private asksUntil = performance.now() + BACK_MS;
  private preview: { key: string; sim: RaceSim } | null = null;
  private pings = new Map<string, number[]>();
  /** The sounds of the race on this screen. */
  private readonly sounds = new RaceSounds();
  /** Test page only: run automatically. */
  private readonly lab = { auto: false };
  private readonly info: HTMLElement | null = null;
  /** The network readout (`?net` in the address, or the test page): how each link goes, Echoes, corrections. */
  private readonly netStats: HTMLElement | null = null;
  private netAt = 0;
  private netPrev = { corrections: 0 };
  /** Players reachable for racing (directly or through a bridge), checked twice a second. */
  private live: { at: number; ids: string[] } = { at: -Infinity, ids: [] };
  /** Players told "cannot connect" already (said once), or who could: one that drops later is only away. */
  private readonly told = new Set<string>();
  private readonly offs: (() => void)[] = [];

  constructor(private readonly o: RoomOptions) {
    this.look = o.look;
    this.stage = new Stage(o.pad, o.touch);
    this.el = document.createElement('section');
    this.el.className = 'player';
    // The room and its invite link (kept on the element for the browser check too).
    this.el.dataset.room = o.world.room?.id ?? '';
    void o.world.room?.link().then((l) => (this.el.dataset.invite = l), () => {});
    this.el.appendChild(this.stage.el);
    if (o.test) {
      const bar = document.createElement('div');
      bar.className = 'bar';
      bar.innerHTML = `<b>${escape(o.name)}</b>
        <label><input type="checkbox" class="auto"> ${t('Automatic runner', 'Corredor automático')}</label>
        ${o.lag ? `<label>${t('Lag', 'Latencia')} <b class="lagv">0</b> ms <input type="range" class="lag" min="0" max="250" step="10" value="0"></label>` : ''}
        <span class="info"></span>`;
      this.el.appendChild(bar);
      this.info = bar.querySelector('.info');
      bar.querySelector<HTMLInputElement>('.auto')!.onchange = (e) =>
        (this.lab.auto = (e.target as HTMLInputElement).checked);
      const lag = bar.querySelector<HTMLInputElement>('.lag');
      if (lag && o.lag)
        lag.oninput = () => {
          o.lag!.ms = Number(lag.value);
          bar.querySelector('.lagv')!.textContent = String(o.lag!.ms);
        };
    }
    if (o.test || new URLSearchParams(location.search).has('net')) {
      this.netStats = document.createElement('div');
      this.netStats.className = 'netstats';
      this.stage.el.appendChild(this.netStats);
    }
    this.looks.set(o.world.me, { name: o.name, color: paletteColor(this.look.body, this.look.palette) });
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
    const { world } = this.o;
    this.offs.push(
      world.on('join', (peer) => {
        this.hello(peer);
        if (!this.race && performance.now() < this.asksUntil) world.send({ t: 'pf.back' } satisfies Msg, peer);
        // Everyone tells whoever arrives what it knows of the bots (the same answer twice changes nothing).
        if (this.book.length) world.send({ t: 'pf.bots', bots: this.book } satisfies Msg, peer);
        // Someone arriving during the vote gets to vote too.
        if (this.vote && this.isHost(this.me)) world.send({ t: 'pf.vote', round: this.vote.round, ends: this.vote.ends } satisfies Msg, peer);
        this.refresh();
      }),
      world.on('leave', (peer) => {
        this.peers.delete(peer);
        this.refresh();
      }),
      world.on('message', (from, raw) => this.receive(from, raw)),
      // Kicked, or the room closed: back to the menu, saying why.
      world.on('room', (room, why) => {
        if (room || this.gone) return;
        const note = {
          kicked: t('You were removed from the room.', 'Te han sacado de la sala.'),
          closed: t('The room was closed.', 'La sala se ha cerrado.'),
          lapsed: t('Your connection was gone too long and someone else took your place.', 'Tu conexión estuvo caída demasiado tiempo y otro ocupó tu sitio.'),
          elsewhere: t('You are in the room on another device now.', 'Ahora estás en la sala en otro dispositivo.'),
          left: undefined,
        }[why ?? 'left'];
        this.leave(note, false);
      }),
    );
  }

  /** This player's id: its key. */
  private get me(): string {
    return this.o.world.me;
  }

  /**
   * Players reachable for racing: directly or through a bridge. One reachable only through the hub
   * is in the room but cannot race with this one: said once.
   */
  private reachable(): string[] {
    const now = performance.now();
    if (now - this.live.at < 500) return this.live.ids;
    const ids: string[] = [];
    const net = this.o.world.net();
    this.el.dataset.neighbours = String(net.neighbours); // for the browser check
    for (const l of net.links) {
      if (l.route === 'direct' || l.route === 'bridge') {
        ids.push(l.peer);
        this.told.add(l.peer);
      } else if ((l.route === 'hub' || l.route === 'none') && this.peers.has(l.peer) && !this.told.has(l.peer)) {
        this.told.add(l.peer);
        this.note(
          `${this.looks.get(l.peer)?.name ?? '?'}: ${t('cannot connect to you for races (your networks do not let you meet, and nobody could carry it).', 'no puede conectarse contigo para correr (vuestras redes no os dejan, y nadie ha podido hacer de puente).')}`,
        );
      }
    }
    const changed = ids.join() !== this.live.ids.join();
    this.live = { at: now, ids };
    if (changed) queueMicrotask(() => this.refresh()); // someone became reachable (or not): the room changed
    return ids;
  }

  /** A message from another player in the room. */
  private receive(from: string, raw: unknown): void {
    const { world } = this.o;
    const m = parse(raw, world.now());
    if (!m || this.gone) return;
    switch (m.t) {
      case 'pf.hi':
        this.looks.set(from, { name: m.name, color: paletteColor(m.look.body, m.look.palette) });
        this.peers.set(from, { look: m.look, racing: m.racing, ready: m.ready, pc: m.pc, guest: m.guest });
        this.refresh();
        break;
      case 'pf.back': {
        // (It may be here again without having left: a page that closed with no goodbye.)
        this.hello(from);
        const state = this.race?.online.runnerFor(from);
        if (state) world.send({ t: 'pf.yours', start: this.race!.start, state } satisfies Msg, from);
        break;
      }
      case 'pf.yours':
        if (!this.race && performance.now() < this.asksUntil && m.state.order[0] === this.me && m.start.players.some((p) => p.id === this.me) && (m.start.track !== SPRINT.id || this.o.test))
          this.begin(m.start, { back: m.state });
        break;
      case 'pf.ping':
        world.send({ t: 'pf.pong', n: m.n } satisfies Msg, from);
        break;
      case 'pf.pong':
        this.pings.get(from)?.push(performance.now() - m.n);
        break;
      case 'pf.vote':
        // Only the host opens votes; a vote too far in the future is not believed.
        if (this.isHost(from) && m.ends < world.now() + VOTE_MS * 2 && this.vote?.round !== m.round) {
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
        if (this.vote?.round === m.round && world.now() < this.vote.ends) {
          this.vote.picks.set(from, m.track);
          this.updateVote();
        }
        break;
      case 'pf.bots':
        this.setBots(mergeBots(this.book, m.bots), false);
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
      guest: this.o.guest,
    };
    this.o.world.send(msg, to);
  }

  /** Everyone this screen can race with (this player included), sorted: reachable for live play. */
  private roster(): string[] {
    return [this.me, ...this.reachable().filter((p) => this.peers.has(p))].sort();
  }

  /** Everyone in the room this screen knows (this player included), sorted, those it cannot race with too. */
  private members(): string[] {
    return [this.me, ...this.o.world.players.filter((p) => this.peers.has(p))].sort();
  }

  /** Everyone in the room and its bots: people first (sorted), then the bots in the host's order. */
  private field(): string[] {
    return [...this.roster(), ...this.bots.map((b) => b.id)];
  }

  /** Whether `id` is ready for the next race (bots always are). */
  private isReady(id: string): boolean {
    if (id === this.me) return this.ready;
    return isBotId(id) ? this.bots.some((b) => b.id === id) : !!this.peers.get(id)?.ready;
  }

  private loadoutOf(id: string): Loadout {
    if (id === this.me) return this.look;
    return this.peers.get(id)?.look ?? (isBotId(id) ? botOf(botNumber(id), 'normal') : this.look);
  }

  /** Names and colours of bots (by number: every screen draws a bot alike), for the room, the race and the results. */
  private lookBots(bots: readonly Bot[]): void {
    for (const b of bots) this.looks.set(b.id, { name: botName(b), color: paletteColor(b.body, b.palette) });
  }

  /**
   * The room's bots change (here: `send` them to everyone; or from another player): keeps every
   * change and shows the bots that are in.
   */
  private setBots(book: BotEntry[], send: boolean): void {
    if (JSON.stringify(book) === JSON.stringify(this.book)) return;
    this.book = book;
    this.bots = liveBots(book);
    this.lookBots(this.bots);
    if (send) this.o.world.send({ t: 'pf.bots', bots: book } satisfies Msg);
    this.refresh();
  }

  /** A change to bot `n` made on this screen. */
  private changeBot(n: number, change: { level: BotLevel; on: boolean }): void {
    this.setBots(changeBot(this.book, n, change, this.me, this.o.world.now()), true);
  }

  /** Makes room for people: while the people in the room and its bots are more than a race holds, the last bots go. */
  private fitBots(): void {
    const room = MAX_PLAYERS - this.members().length;
    if (this.bots.length > Math.max(0, room)) this.setBots(fitBots(this.book, room, this.me, this.o.world.now()), true);
  }

  /** This device is a computer (see `pf.hi`). */
  private readonly pc = canCarry();

  /**
   * The room's host opens the votes and starts the races: a computer before a phone or a tablet
   * (they sleep when locked and change networks), then the lowest id; the same answer on every
   * screen. The races themselves need no host: every runner sends its own inputs to the others.
   */
  private isHost(id: string): boolean {
    return pickHost(this.roster(), (p) => (p === this.me ? this.pc : !!this.peers.get(p)?.pc)) === id;
  }

  private get racingNow(): boolean {
    return !!this.race && this.race.online.state?.phase !== 'done';
  }

  /** Whether someone in the room is in a race this player is not in (it arrived late). */
  private get busy(): boolean {
    return !this.racingNow && [...this.peers.values()].some((p) => p.racing);
  }

  /** Something about the room changed: update what is on screen. */
  private refresh(): void {
    if (this.gone) return;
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
        this.looks.set(this.me, { name: this.o.name, color: paletteColor(worn.body, worn.palette) });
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
        this.looks.set(this.me, { name: this.o.name, color: paletteColor(look.body, look.palette) });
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
    const room = this.o.world.room;
    const code = room && room.visibility !== 'public' ? room.code : '';
    this.stage.layer.innerHTML = `<div class="screen lobby">
      <header class="top">
        <h2>${code ? `${t('Private room', 'Sala privada')} <span class="code">${code}</span>` : t('Public room', 'Sala pública')}</h2>
        <span class="row">${this.race?.online.state?.phase === 'done' && !this.race.online.lost ? `<button data-results>${t('Results', 'Resultados')}</button>` : ''}<button data-invite>${t('Copy invite link', 'Copiar enlace')}</button></span>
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
      void (this.o.world.room?.link() ?? Promise.reject(new Error('no room'))).then((link) =>
        navigator.clipboard?.writeText(link).then(
          () => (invite.textContent = t('Link copied', 'Enlace copiado')),
          () => prompt(t('Invite link', 'Enlace de invitación'), link),
        ),
      ).catch(() => this.note(t('Could not make an invite link.', 'No se pudo crear el enlace.')));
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
      if (this.members().length + this.bots.length < MAX_PLAYERS) this.changeBot(newBot(this.bots, this.botLevel).n, { level: this.botLevel, on: true });
    };
    el.querySelector<HTMLSelectElement>('[data-bot-level]')!.onchange = (e) => {
      const v = (e.target as HTMLSelectElement).value;
      if (isBotLevel(v)) this.botLevel = v;
    };
    // A bot's own buttons (on every screen): its level, one step at a time, and taking it out.
    el.querySelector<HTMLElement>('.slots')!.onclick = (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-bot]');
      const bot = b && this.bots.find((x) => x.id === b.dataset.bot);
      if (!b || !bot) return;
      if (b.dataset.do === 'remove') this.changeBot(bot.n, { level: bot.level, on: false });
      else this.changeBot(bot.n, { level: BOT_LEVELS[(BOT_LEVELS.indexOf(bot.level) + 1) % BOT_LEVELS.length]!, on: true });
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
    const me = this.me;
    const host = this.isHost(me);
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
        bot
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
    // Anyone adds bots, while there is room for one.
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
            'Waiting for more runners. Friends can join with the invite link, or add a bot.',
            'Esperando a más corredores. Tus amigos pueden entrar con el enlace, o añade un bot.',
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
      this.isHost(this.me) &&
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
    if (this.gone || !this.isHost(this.me) || this.vote || this.racingNow) return;
    const msg: Msg = {
      t: 'pf.vote',
      round: crypto.randomUUID(),
      ends: Math.round(this.o.world.now() + VOTE_MS),
    };
    this.vote = {
      round: msg.round,
      ends: msg.ends,
      picks: new Map(),
      players: this.roster().filter((id) => this.isReady(id)),
    };
    this.o.world.send(msg);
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
    const mine = v.picks.get(this.me);
    for (const b of box.querySelectorAll<HTMLButtonElement>('button[data-track]')) {
      const n = [...v.picks.values()].filter((p) => p === b.dataset.track).length;
      b.classList.toggle('on', mine === b.dataset.track);
      b.querySelector('[data-votes]')!.textContent = n ? '●'.repeat(n) : t('no votes', 'sin votos');
    }
    this.tickClock();
  }

  /** This player votes for a circuit (it can change its mind until the vote closes). */
  private pick(track: string): void {
    if (!this.vote || this.o.world.now() >= this.vote.ends) return;
    this.vote.picks.set(this.me, track);
    this.o.world.send({ t: 'pf.pick', round: this.vote.round, track } satisfies Msg);
    this.updateVote();
  }

  // ---- The race

  /**
   * The host starts a race: the players who are ready and answer, then its bots while there is room.
   * The starting grid is how the last race finished; tick 0 is a moment ahead on the hub's clock, so
   * the start reaches every screen before the countdown begins there. The host runs the bots.
   */
  private async start(track: string): Promise<void> {
    if (this.starting) return;
    this.starting = true;
    try {
      const { me } = this;
      const { world } = this.o;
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
      const others = players.filter((p) => p !== me && !isBotId(p));
      this.pings = new Map(others.map((p) => [p, []]));
      for (let i = 0; i < 3 && others.length; i++) {
        for (const p of others) world.send({ t: 'pf.ping', n: performance.now() } satisfies Msg, p);
        await new Promise((r) => setTimeout(r, 120 + (this.o.lag?.ms ?? 0) * 2));
      }
      // Only players who answer run: a link that looks open but carries nothing (a phone that just
      // changed networks) would put a runner on the grid who never got the start. A slow one gets up
      // to a second more.
      const silent = (): string[] => others.filter((p) => !this.pings.get(p)?.length);
      for (let waited = 0; silent().length && waited < 1000; waited += 100) await new Promise((r) => setTimeout(r, 100));
      if (this.gone) return; // it left the room meanwhile
      const out = new Set(silent());
      if (out.size) players = players.filter((p) => !out.has(p));
      if (players.length < MIN_PLAYERS) {
        // Nobody left to race with: back to the room, where the vote opens again when all are ready.
        if (this.vote) world.send({ t: 'pf.cancel', round: this.vote.round } satisfies Msg);
        this.vote = null;
        if (this.ready) this.lobby();
        return;
      }
      const msg: Msg = {
        t: 'pf.start',
        match: crypto.randomUUID(),
        track,
        players: players.map((id) => ({ id, body: this.loadoutOf(id).body })),
        at: Math.round(world.now() + START_MARGIN_MS),
        grid: players.filter((id) => this.lastFinish.includes(id)),
        bots: this.bots.filter((b) => players.includes(b.id)).map((b) => ({ id: b.id, level: b.level })),
      };
      world.send(msg);
      this.begin(msg, { host: true });
    } finally {
      this.starting = false;
    }
  }

  /**
   * Starts a race on this screen, the same setup as on every other screen. This runner runs here at
   * once; the others are predicted from what they send, and nobody ever waits for anybody. `host`: it
   * runs the bots; `back`: this player was in it, and goes on where its runner is.
   */
  private begin(m: Start, o: { host?: boolean; back?: RaceState } = {}): void {
    const { me } = this;
    this.vote = null;
    // The race's bots, named and coloured by number (even one this screen has not heard of yet).
    this.lookBots(m.bots.map((b) => botOf(botNumber(b.id), b.level)));
    if (!m.players.some((p) => p.id === me)) {
      // Not in this one (still choosing, or arrived as the vote closed): wait in the room.
      for (const p of m.players) {
        const peer = this.peers.get(p.id);
        if (peer) peer.racing = true;
      }
      if (this.ready) this.lobby();
      return;
    }
    this.race?.online.dispose();
    this.stage.painter.reset();
    this.sounds.reset();
    this.stage.layer.innerHTML = '';
    audio.music(musicFor(m.track));
    const track: TrackData = trackById(m.track) ?? SPRINT;
    const online = new OnlineRace({
      world: this.o.world,
      holder: this.o.holder,
      match: m.match,
      setup: { track, players: m.players, seed: seedOf(m.match), grid: m.grid, bots: m.bots },
      start: m.at,
      runs: true,
      bots: o.host ? m.bots.map((b) => b.id) : [],
      back: o.back,
    });
    const accounts = m.players.filter((p) => (p.id === me ? !this.o.guest : this.peers.get(p.id)?.guest === false)).length;
    this.race = { online, start: m, accounts, track: m.track, prev: new Map(), cur: new Map(), tick: -1, tickAt: performance.now(), recorded: false, asking: 0 };
    this.stage.sheet('');
    this.hello();
    this.stage.el.focus();
  }

  /**
   * Leaves the race in the middle (the pause menu): the others drop this runner at once and go on;
   * this player waits in the room, not ready, until it presses Ready for the next one.
   */
  private quitRace(): void {
    this.race?.online.leave();
    this.race = null;
    this.asksUntil = 0; // (it left on purpose)
    this.ready = !!this.o.test;
    this.stage.sheet('');
    this.hello();
    this.lobby();
  }

  /**
   * The network readout, once a second: per player, the way its link goes and the round trip, and
   * whether it moves as an Echo (its signal dropped); in a race, the corrections of the last second.
   * Nothing ever waits.
   */
  private showNet(): void {
    const net = this.o.world.net();
    const lines: string[] = [];
    if (this.race) lines.push(`waits 0 · fixes ${net.corrections - this.netPrev.corrections}/s · echoes ${net.links.filter((l) => l.echo).length}`);
    this.netPrev = { corrections: net.corrections };
    // This player's network: who can link with it directly (see probeNat).
    if (net.nat) lines.push(`NAT ${net.nat.mapping}${net.nat.udp ? '' : ' · UDP blocked'}${net.nat.ipv6 ? ' · IPv6' : ''} · mesh ${net.neighbours}`);
    for (const l of net.links)
      lines.push(`${(this.looks.get(l.peer)?.name ?? l.peer.slice(0, 6)).slice(0, 12)}: ${l.route}${l.rtt !== undefined ? ` ${Math.round(l.rtt)} ms` : ''}${l.echo ? ' · echo' : ''}`);
    if (this.netStats) this.netStats.textContent = lines.join('\n');
  }

  /** Called every animation frame: runs the ticks that are due by the clock, then draws. */
  frame(now: number): void {
    if (this.gone) return;
    this.maybeOpenVote();
    // The vote has closed: the host (whoever it is by then) draws the circuit and starts, unless someone
    // who was in the vote is no longer ready (changing runner): then no race goes on without them.
    if (this.vote && this.o.world.now() >= this.vote.ends) {
      if (this.isHost(this.me)) {
        const ids = this.roster();
        const dropped = (this.vote.players ?? ids).some((id) => ids.includes(id) && !this.isReady(id));
        if (dropped) {
          this.o.world.send({ t: 'pf.cancel', round: this.vote.round } satisfies Msg);
          this.vote = null;
          if (this.ready) this.lobby();
        } else if (!this.starting)
          void this.start(drawTrack(Object.fromEntries(this.vote.picks), this.vote.round));
      } else if (this.o.world.now() > this.vote.ends + 10_000) {
        this.vote = null; // no race came: the host left; the next host opens a new vote
        this.lobby();
      }
    }
    if (this.netStats && now - this.netAt >= 1000) {
      this.netAt = now;
      this.showNet();
    }
    const race = this.race;
    if (!race) return this.idle();
    const { online } = race;
    online.input(this.lab.auto ? online.auto() : this.stage.read());
    const state = online.frame();
    if (!state) return this.idle();
    // Drawn between the last two ticks, so the picture moves smoothly at any screen rate.
    if (state.tick !== race.tick) {
      race.prev = race.cur;
      race.cur = new Map(state.order.map((id) => [id, { x: state.runners[id]!.x, y: state.runners[id]!.y }]));
      race.tick = state.tick;
      race.tickAt = now;
    }
    for (const e of this.sounds.update(online.display, this.me)) audio.play(e.id, e.gain);
    // A runner that stands still because its player is not there: said next to its name.
    const absent = online.absent();
    const why = { away: t('away', 'ausente'), silent: t('no signal', 'sin señal') };
    const looks = absent.size
      ? new Map([...this.looks].map(([id, l]) => [id, absent.has(id) ? { ...l, name: `${l.name} · ${why[absent.get(id)!]}` } : l]))
      : this.looks;
    // Back after a while: it asks the others how the race goes before it says how it ended.
    if (!online.asking) race.asking = 0;
    else if (now - (race.asking ||= now) > ASKING_MS) {
      race.asking = Infinity;
      this.note(t('You were away: asking the others how the race goes…', 'Has estado fuera: preguntando a los demás cómo va la carrera…'));
    }
    this.stage.painter.draw({
      sim: online.display,
      me: this.me,
      looks,
      prev: race.prev,
      alpha: Math.min(1, (now - race.tickAt) / TICK_MS),
      actionKey: this.stage.actionKey,
      preview: state.phase === 'done', // over: the picture alone behind the results and the room
    });
    // What the browser check reads: this runner's position, the race phase and how many run.
    const mine = state.runners[this.me];
    if (mine)
      Object.assign(this.el.dataset, {
        x: String(mine.x),
        phase: state.phase,
        runners: String(state.order.length),
      });
    // (With `?net`, everyone's too: name, place on the track, and why it stands still.)
    if (this.netStats)
      this.el.dataset.seen = JSON.stringify(Object.fromEntries(state.order.filter((id) => !state.runners[id]!.gone).map((id) => [this.looks.get(id)?.name ?? id, [Math.round(state.runners[id]!.x), absent.get(id) ?? '']])));
    if (this.info) {
      const net = this.o.world.net();
      this.info.textContent = `tick ${state.tick} · ${t('waits', 'esperas')} 0 · ${t('fixes', 'correcciones')} ${net.corrections} · echoes ${net.links.filter((l) => l.echo).length}`;
    }
    if (state.phase === 'done' && !race.recorded) this.finished(race);
    // Its time, confirmed by the others a moment after the results show.
    const ranked = race.recorded && race.online.ranked ? this.stage.el.querySelector('[data-ranked]:not(.ok)') : null;
    if (ranked) {
      ranked.classList.add('ok');
      ranked.textContent = this.rankedText(race);
    }
  }

  /**
   * The race is over on this screen: the results and the record. Everyone is not ready again: each
   * presses Ready (or changes runner first) and the next vote opens when all are.
   */
  private finished(race: Race): void {
    race.recorded = true;
    if (race.online.lost) return this.lost();
    const s = race.online.known!;
    const me = this.me;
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
    // where players arrive and leave, anyone adds or takes out bots, anyone changes runner or colour, and
    // everyone presses Ready for the next race.
    this.showResults(race);
  }

  /** The race ended while this player was away, and nobody is left to say how: no places, no coins. */
  private lost(): void {
    this.lastFinish = [];
    this.ready = !!this.o.test;
    this.hello();
    this.stage.layer.innerHTML = '';
    const box = this.stage.sheet(
      `<h3>${t('The race ended without you', 'La carrera terminó sin ti')}</h3>
       <p>${t('You were away and the others have left, so its result is not known. It does not count.', 'Estuviste fuera y los demás ya se han ido, así que no se sabe cómo quedó. No cuenta.')}</p>
       <div class="row center"><button data-close class="main" autofocus>${t('Continue to the room', 'Continuar a la sala')}</button></div>`,
      { back: () => this.closeResults() },
    );
    box.querySelector<HTMLButtonElement>('[data-close]')!.onclick = () => this.closeResults();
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

  /** Whether this player's time counts for the rankings, and why not. */
  private rankedText(race: Race): string {
    const { online } = race, s = online.known!, me = this.me;
    if (s.runners[me]!.finish < 0) return '';
    if (this.o.guest) return t('As a guest, your time is not in the rankings.', 'Como invitado, tu tiempo no entra en las clasificaciones.');
    if (online.partly) return t('You left the race for a while: your time is not in the rankings.', 'Saliste un rato de la carrera: tu tiempo no entra en las clasificaciones.');
    if (online.ranked === null || race.accounts <= WITNESSES)
      return t('Times count for the rankings with three players with an account or more.', 'Los tiempos cuentan para las clasificaciones con tres jugadores con cuenta o más.');
    return online.ranked
      ? t('The others confirmed your time: it counts for the rankings.', 'Los demás han confirmado tu tiempo: cuenta para las clasificaciones.')
      : t('The others are checking your time…', 'Los demás están comprobando tu tiempo…');
  }

  /** The results table of the last race. */
  private results(race: Race): string {
    const s = race.online.known!;
    const rows = standings(s)
      .map((id, i) => {
        const look = this.looks.get(id) ?? { name: '?', color: '#aaa' };
        const time = raceTime(s, id);
        // Coins: those for the place, then those picked up on the way ("5 +12").
        const c = coinsOf(s, id);
        return `<tr${id === this.me ? ' class="me"' : ''}><td>${ordinal(i + 1)}</td><td><span class="dot" style="background:${look.color}"></span> ${escape(look.name)}</td><td>${bodyName(s.runners[id]!.body)}</td><td>${time >= 0 ? seconds(time, HZ) : s.runners[id]!.gone ? t('left', 'se fue') : t('did not finish', 'no llegó')}</td><td class="coins" data-coins="${c.place + c.picked}"><span data-place-coins>${c.place}</span> <span class="picked" data-picked-coins>+${c.picked}</span></td></tr>`;
      })
      .join('');
    return `<h3>${t('Results', 'Resultados')} · ${escape(trackName(race.track))}</h3><table class="results"><thead><tr><th></th><th>${t('Runner', 'Corredor')}</th><th></th><th>${t('Time', 'Tiempo')}</th><th class="coins">${t('Coins: place +picked up', 'Monedas: puesto +recogidas')}</th></tr></thead><tbody>${rows}</tbody></table><p class="hint${race.online.ranked ? ' ok' : ''}" data-ranked>${this.rankedText(race)}</p>`;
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
      me: this.me,
      looks: this.looks,
      prev: new Map(),
      alpha: 1,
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
      el.textContent = `${Math.max(0, Math.ceil((this.vote.ends - this.o.world.now()) / 1000))} s`;
  }

  /**
   * Leaves the room (the race goes on without this player on the other screens). `note`: why, shown
   * in the menu; `hub`: also give the place back to the hub (not when the hub already took it).
   */
  leave(note?: string, hub = true): void {
    if (this.gone) return;
    this.gone = true;
    this.race?.online.leave();
    this.race = null;
    for (const off of this.offs.splice(0)) off();
    if (hub) void this.o.world.room?.leave();
    this.stage.destroy();
    this.el.remove();
    this.o.onLeave(note);
  }
}
