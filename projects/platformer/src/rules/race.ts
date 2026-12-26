// Mesh2Play — developed by Serot.Dev — MIT License
// The race itself: a deterministic step(inputs). Integers only, runners in a fixed order, no clock,
// no Math.random, so a screen that knows a runner's state and buttons gets exactly what the runner's
// own screen gets. On one screen (the time trial, the title) every runner is in one race. Online each
// runner is a race of its own (`soloStart`): its screen runs it and the others predict it from its
// buttons (Verified P2P, see online.ts). What runners do to each other (a hit, a push, a swap, a
// coin taken) arrives as an action, applied by the screen of whoever it happens to (`apply`).
import { Rng, seedFrom } from '@mesh2play/core';
import { BODIES, type BodyId } from './bodies';
import { botInput, type BotLevel } from './bots';
import { bucketOf, rollItem, type ItemId } from './items';
import { ENEMY_H, ENEMY_W, MOVER_H, TILE, Track, enemyAt, moverAt, type TrackData } from './track';
/** How far a spiked platform's spikes reach under it, in units. */
export const SPIKE_H = 26;

/** Ticks per second of the rules. */
export const HZ = 60;

/** Input bits, one per action (the order of `ACTIONS`). */
export const LEFT = 1;
export const RIGHT = 2;
export const JUMP = 4;
/**
 * Uses the first item carried. The inventory holds two in a queue: using the first moves the
 * second up, so no button is needed to choose between them.
 */
export const ACTION = 8;
/** The actions in bit order, for `ActionInput`. */
export const ACTIONS = ['left', 'right', 'jump', 'action'] as const;
/** The buttons' bits. */
export const BUTTONS = 15;
/**
 * Online, the input also carries the runner's place (bits 8–11) and how many race (bits 12–15), as
 * its screen sees them: the items a box gives depend on the place, and the others must roll the same.
 */
export const PLACE_SHIFT = 8;
export const RACERS_SHIFT = 12;
/** The input with a place and the number of runners. */
export const withPlace = (buttons: number, place: number, racers: number): number =>
  (buttons & BUTTONS) | (Math.min(15, Math.max(0, place)) << PLACE_SHIFT) | (Math.min(15, Math.max(0, racers)) << RACERS_SHIFT);

/** Whether a value from the network is a valid input: a whole number using only these bits. */
export const isInput = (v: unknown): v is number =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) < 1 << 16 && ((v as number) & 0xf0) === 0;

/** Units per tick² pulling down. */
const GRAVITY = 2;
const MAX_FALL = 36;
/** Speed gained per tick when running, lost per tick when letting go (on the ground / in the air). */
const ACCEL = 1;
const FRICTION_GROUND = 2;
const FRICTION_AIR = 1;
/**
 * On ice, letting go loses one unit of speed every this many ticks (on other ground: two a tick), and
 * the feet only push every other tick: you get going slowly and stop late.
 */
export const ICE_GLIDE = 10;
/** Releasing jump early caps the rise at this speed: a tap is a hop, holding is a full jump. */
const JUMP_CUT = -12;
/** A jump still works this many ticks after running off an edge, and a press this many ticks before landing counts. */
const COYOTE = 6;
const BUFFER = 6;
/** How strong a jump from mud is, in percent of a normal one (a little over half the height). */
export const MUD_JUMP = 75;
/** Ticks frozen at the checkpoint after a fall. */
const RESPAWN = 45;
/** Countdown before the start: 3 s. */
export const COUNTDOWN = 3 * HZ;
/**
 * How a race ends. Once the podium is complete (`PODIUM` runners finished, or all but the last in a
 * race of fewer), the rest have `LAST_CALL` (a minute) to finish. If the podium is still not complete
 * `LAST_CALL_AT` after the first finisher (runners who stopped playing), the last call starts anyway.
 * The race is over when every person has finished (nobody waits for a bot) or the last call runs out.
 */
export const PODIUM = 3;
export const LAST_CALL = 60 * HZ;
export const LAST_CALL_AT = 60 * HZ;
/** Space between runners on the starting grid. */
const GRID_GAP = 90;
/** A runner on the ground steps over this much without jumping: half a tile, where a slope meets flat ground. */
const STEP = 50;
/** How far a runner on a slope is pulled onto its surface: enough to follow it running down. */
const SLOPE_SNAP = 24;
/** Speed the heavy runner needs to break crates. */
const SMASH_SPEED = 8;
/** Springs and cannons. */
const SPRING_SPEED = 50;
const CANNON_VX = 30;
const CANNON_VY = 22;
const LAUNCH = 40;
/** Ticks inside a pipe. */
const PIPE_TIME = 30;
/** Items: how long each lasts, in ticks, and how hard each hits. */
const DOUBLE_JUMP_TIME = 10 * HZ;
const TURBO_TIME = 90;
const TURBO_SPEED = 6;
const MINE_ARM = 20;
const MINE_STUN = 50;
/**
 * A mine goes off when any runner comes within `MINE_TRIGGER` units of it (from the mine to the
 * nearest point of the runner), and the blast hits everyone within `MINE_BLAST` the same way.
 */
export const MINE_TRIGGER = 70;
export const MINE_BLAST = 160;
/** A mine nobody touches goes off by itself after this long. */
const MINE_LIFE = 20 * HZ;
/** How long an explosion is drawn. */
export const BLAST_TIME = 30;
/** The seeker: how fast it flies (across and up or down, per tick), how long it lasts, how hard it hits. */
const SEEKER_VX = 20;
const SEEKER_VY = 10;
const SEEKER_LIFE = 8 * HZ;
/** Online: how long a seeker aimed at someone takes to reach it (its screen cannot follow the target tick by tick). */
export const SEEKER_FLIGHT = 90;
const SEEKER_STUN = 60;
/** Coins dropped by a hit: they fly out, can be picked up by anyone, and vanish after `LOOSE_LIFE`. */
export const LOOSE_LIFE = 5 * HZ;
/** The one who dropped them can pick them up again only after this long. */
const LOOSE_MINE = HZ;
const MAX_LOOSE = 48;
/** The shield lasts 5 s; when it takes spikes, they cannot send the runner back for a moment after. */
export const SHIELD_TIME = 5 * HZ;
const SHIELD_GUARD = HZ;
const FIREBALL_SPEED = 16;
const FIREBALL_LIFE = 3 * HZ;
const FIREBALL_STUN = HZ;
export const COMET_DELAY = 2 * HZ;
const COMET_STUN = 90;
const COINS_ITEM = 3;
/** The magnet: how long it lasts, and how far (from the runner's middle) it pulls coins in. */
export const MAGNET_TIME = 8 * HZ;
export const MAGNET_REACH = 4 * TILE;
const MAGNET_PULL = 14;
/** The lightning: everyone ahead runs at half speed this long (a shield takes it instead). */
export const BOLT_TIME = 3 * HZ;
/** The star: faster, and nothing hurts or sends back (except a hole) while it lasts. */
export const STAR_TIME = 8 * HZ;
const STAR_SPEED = 4;
/** The rocket: faster and breaking crates, whatever the body, for 20 s. */
export const ROCKET_TIME = 20 * HZ;
const ROCKET_SPEED = 3;
/** How far behind a runner may be put when it does not fit where a swap takes it. */
const SETTLE = 12 * TILE;
/** After a swap, both runners are safe from hits this long (and a puff is drawn where each was). */
const SWAP_SAFE = HZ;
export const PUFF_TIME = 30;
/** A box comes back this long after someone takes it. */
const BOX_RESPAWN = 3 * HZ;
/** An enemy stomped on comes back after 5 s; touching one from the side stuns you, then you are safe for 1 s. */
const ENEMY_RESPAWN = 5 * HZ;
const ENEMY_STUN = 45;
const HURT_SAFE = HZ;
/** Coins lost by each hit (as many as the runner has, at most). */
const DROP = { enemy: 2, mine: 3, fireball: 2, seeker: 3, comet: 4 } as const;
/** Online: what each kind of hit does (ticks stunned, coins dropped), applied by the runner's own screen. */
const HITS: Readonly<Record<string, readonly [number, number]>> = {
  enemy: [ENEMY_STUN, DROP.enemy],
  mine: [MINE_STUN, DROP.mine],
  fireball: [FIREBALL_STUN, DROP.fireball],
  seeker: [SEEKER_STUN, DROP.seeker],
  comet: [COMET_STUN, DROP.comet],
};
/** The fastest a hit throws a runner, along and up. */
const THROWN = [10, 24] as const;
/** The most a push moves a runner in a tick: as much as the two widest bodies overlap. */
const PUSHED = Math.max(...Object.values(BODIES).map((b) => b.w));
/** Coins for each place at the finish (1st to 8th), on top of the coins picked up. */
export const PLACE_COINS = [10, 8, 6, 5, 4, 3, 2, 1] as const;

/** One runner. Position is the top-left corner of its hitbox, in world units. */
export interface Runner {
  body: BodyId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  ground: boolean;
  /** Looking left (-1) or right (1), for drawing. */
  face: number;
  /** Index of the last gate passed (0 = start). */
  gate: number;
  /** Tick it crossed the finish (-1 = still racing), and how far past the line it was then (a tie-break). */
  finish: number;
  over: number;
  /** Ticks still frozen after a fall (0 = running). */
  respawn: number;
  coyote: number;
  buffer: number;
  jumpHeld: boolean;
  actionHeld: boolean;
  /** Falls so far, for the results. */
  falls: number;
  /** Coins picked up, and which ones (each coin once per runner). */
  coins: number;
  taken: number[];
  /** Items carried, first one used next (at most two). */
  items: ItemId[];
  /** The tick the first item in the queue was picked up (bots wait a while before using it). */
  itemSince: number;
  /** Ticks left stunned (no control), and safe from being hurt again. */
  stun: number;
  safe: number;
  /** Tick until which the double jump / turbo last, and whether the extra jump was used in this flight. */
  doubleUntil: number;
  airJumped: boolean;
  turboUntil: number;
  /** Tick until which the shield lasts: it takes the next hit (spikes included) and breaks. */
  shieldUntil: number;
  /** Ticks until which the magnet, the star and the rocket last, and until which lightning slows it. */
  magnetUntil: number;
  starUntil: number;
  rocketUntil: number;
  slowUntil: number;
  /** Tick until which spikes cannot send the runner back, after a shield broke on them. */
  guardUntil: number;
  /** Ticks flying from a cannon (its speed is allowed over the top speed, but never increased). */
  launch: number;
  /** Thrown up by a spring, a cannon, an enemy or a mine: letting go of jump does not cut this rise. */
  bounce: boolean;
  /** Inside a pipe: ticks left, and where it comes out (tile). */
  pipe: number;
  pipeTo: [number, number];
  /** The moving platform it stands on (-1 = none). */
  on: number;
  /** It left the race, or its connection was lost for good: nobody waits for it, and it is not drawn. */
  gone?: boolean;
}

/**
 * A mine on the ground. Its owner sets it off too, but only once it has been away from it (so it is
 * not hit by its own mine the moment it drops it).
 */
export interface Mine {
  /** Its number among what its owner dropped (online: the others name it by this). */
  n?: number;
  x: number;
  y: number;
  owner: string;
  armed: number;
  /** The owner has been out of its reach since dropping it. */
  away: boolean;
  /** The moving platform it lies on (-1: the ground or a fixed platform), and where on it. */
  on: number;
  dx: number;
  /** Still falling (it goes off only once it lies somewhere), and how fast. */
  falling: boolean;
  vy: number;
}
/** A mine going off (drawn for `BLAST_TIME` ticks). */
export interface Blast {
  /** The number of the mine that went off. */
  n?: number;
  x: number;
  y: number;
  at: number;
}
/** The seeker: flies after the runner just ahead of whoever threw it, through anything. */
export interface Seeker {
  n?: number;
  x: number;
  y: number;
  owner: string;
  /** Online: '?' until its screen names the target (the runner just ahead; '' for the leader's, which flies straight on). */
  target: string;
  life: number;
  /** Online: the tick it was thrown and the tick it reaches its target (drawn flying between the two). */
  launch?: number;
  hit?: number;
}
/** A coin dropped by a hit, bouncing on the ground until someone takes it or it vanishes. */
export interface LooseCoin {
  n?: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Who dropped it, and the tick it was dropped. */
  from: string;
  at: number;
}
/** A fireball bouncing along. */
export interface Fireball {
  n?: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  owner: string;
  life: number;
}
/** A puff of smoke where a runner was when two swapped places (drawn for `PUFF_TIME` ticks). */
export interface Puff {
  x: number;
  y: number;
  at: number;
}
/** A comet on its way to the leader. */
export interface Comet {
  owner: string;
  target: string;
  hit: number;
}

/** Everything that changes during a race: what rollback saves and restores. */
export interface RaceState {
  tick: number;
  phase: 'countdown' | 'race' | 'done';
  /** Tick the race started (end of the countdown). */
  start: number;
  /** Tick the first runner finished (-1 = nobody yet). */
  firstFinish: number;
  /** Tick the last call ends and so the race (-1 = no last call yet). */
  closeAt: number;
  /** Tick the race ended (-1 = still on). */
  end: number;
  /** Player ids, sorted: the order every screen processes them in. */
  order: string[];
  runners: Record<string, Runner>;
  /** Crates broken so far, as tile indices (`y × width + x`). */
  broken: number[];
  /** Tick each box is available again (0 = now). */
  boxes: number[];
  /** Tick each enemy is back after being stomped on (0 = walking). */
  enemies: number[];
  mines: Mine[];
  blasts: Blast[];
  fireballs: Fireball[];
  seekers: Seeker[];
  comets: Comet[];
  loose: LooseCoin[];
  puffs: Puff[];
  /** Tick of the last lightning (-1 = none), for the flash on every screen. */
  bolt: number;
  /** Online: this race holds one runner, run by its own screen (see `soloStart`). */
  solo?: boolean;
  /** Online: the next number for what this runner drops or throws. */
  next?: number;
  /** Online: the runner's place and how many race, as its screen sees them (from its input). */
  place?: number;
  racers?: number;
  /** Online: items used that need the others (lightning, swap, seeker, comet), for its screen to aim. */
  casts?: Cast[];
  /** Online: coins this runner dropped that someone took (the taker counts them once it sees this). */
  gave?: { n: number; to: string; tick: number }[];
  /** Online: seekers on their way to this runner (`at`: the tick they hit). */
  incoming?: { at: number; by: string }[];
}

/** An item used online that needs the others: its screen picks the target and sends the effect. */
export interface Cast {
  n: number;
  item: 'bolt' | 'swap' | 'seeker' | 'comet';
  tick: number;
}

/** Who races, with which body, on which circuit, and the race's random seed. Every screen gets the same setup. */
export interface RaceSetup {
  track: TrackData;
  players: { id: string; body: BodyId }[];
  /** Decides every item roll, and the starting order when there is no `grid`. */
  seed: number;
  /**
   * The starting order, front first (for example, how the last race finished). Players missing from
   * it start behind, in a random order drawn from the seed. Without it the whole grid is drawn.
   */
  grid?: readonly string[];
  /**
   * Which players are bots, and how well each runs. The race works out their buttons itself, the
   * same on every screen; the race ends once every other runner has finished.
   */
  bots?: readonly { id: string; level: BotLevel }[];
}

const overlap = (
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
) => ax < bx + bw && bx < ax + aw && ay < by + bh && by < ay + ah;

/**
 * How far a mine is from a runner, in units: from the mine (a point on the ground) to the nearest
 * point of the runner's box. Whole units, the same on every screen.
 */
const reach = (m: { x: number; y: number }, x: number, y: number, w: number, h: number): number => {
  const dx = Math.max(x - m.x, 0, m.x - (x + w));
  const dy = Math.max(y - m.y, 0, m.y - (y + h));
  return Math.floor(Math.sqrt(dx * dx + dy * dy));
};

/**
 * The race. On one screen it holds every runner; online, one (`soloStart`), and `apply` brings in
 * what the others did to it.
 */
export class RaceSim {
  readonly track: Track;
  readonly seed: number;
  /** The bots in this race (their ids and levels). */
  readonly bots: readonly { id: string; level: BotLevel }[];
  state: RaceState;

  constructor(setup: RaceSetup) {
    this.track = new Track(setup.track);
    this.seed = setup.seed;
    this.bots = (setup.bots ?? []).filter((b) => setup.players.some((p) => p.id === b.id));
    const order = setup.players.map((p) => p.id).sort();
    if (order.length === 0 || order.length > 8) throw new RangeError('RaceSim: 1 to 8 players');
    if (new Set(order).size !== order.length) throw new Error('RaceSim: player ids must be unique');
    // The starting grid: the given order first, then everyone else drawn by lot from the race's
    // seed (random, and the same on every screen).
    const given = [...new Set(setup.grid ?? [])].filter((id) => order.includes(id));
    const grid = order.filter((id) => !given.includes(id));
    const rng = new Rng(seedFrom(setup.seed, 'grid'));
    for (let i = grid.length - 1; i > 0; i--) {
      const j = rng.int(0, i);
      [grid[i], grid[j]] = [grid[j]!, grid[i]!];
    }
    grid.unshift(...given);
    const start = this.track.gates[0]!;
    const runners: Record<string, Runner> = Object.create(null) as Record<string, Runner>;
    for (const id of order) {
      const body = BODIES[setup.players.find((p) => p.id === id)!.body];
      runners[id] = {
        body: body.id,
        x: start.spawnX - body.w / 2 - grid.indexOf(id) * GRID_GAP,
        y: start.spawnY - body.h,
        vx: 0,
        vy: 0,
        ground: true,
        face: 1,
        gate: 0,
        finish: -1,
        over: 0,
        respawn: 0,
        coyote: 0,
        buffer: 0,
        jumpHeld: false,
        actionHeld: false,
        falls: 0,
        coins: 0,
        taken: [],
        items: [],
        itemSince: 0,
        stun: 0,
        safe: 0,
        doubleUntil: 0,
        airJumped: false,
        turboUntil: 0,
        shieldUntil: 0,
        magnetUntil: 0,
        starUntil: 0,
        rocketUntil: 0,
        slowUntil: 0,
        guardUntil: 0,
        launch: 0,
        bounce: false,
        pipe: 0,
        pipeTo: [0, 0],
        on: -1,
      };
    }
    this.state = {
      tick: 0,
      phase: 'countdown',
      start: COUNTDOWN,
      firstFinish: -1,
      closeAt: -1,
      end: -1,
      order,
      runners,
      broken: [],
      boxes: this.track.boxes.map(() => 0),
      enemies: this.track.enemies.map(() => 0),
      mines: [],
      blasts: [],
      fireballs: [],
      seekers: [],
      comets: [],
      puffs: [],
      bolt: -1,
      loose: [],
    };
  }

  snapshot(): RaceState {
    return structuredClone(this.state);
  }

  restore(state: RaceState): void {
    this.state = structuredClone(state);
  }

  step(given: Readonly<Record<string, number>>): void {
    const s = this.state;
    // The bots' buttons, from the state as it is before this tick (as a player's would be). Online a
    // bot's input brings only its place: the race works out its buttons, the same on every screen.
    let inputs = given;
    if (this.bots.length) {
      const all: Record<string, number> = { ...given };
      for (const b of this.bots)
        if (s.runners[b.id]) all[b.id] = botInput(this, b.id, b.level, this.seed) | ((given[b.id] ?? 0) & ~BUTTONS);
      inputs = all;
    }
    s.tick++;
    if (s.phase === 'done') return;
    if (s.solo) {
      const input = inputs[s.order[0]!] ?? 0;
      s.place = (input >> PLACE_SHIFT) & 15;
      s.racers = (input >> RACERS_SHIFT) & 15;
      s.casts = (s.casts ?? []).filter((c) => s.tick - c.tick < 2 * HZ);
      s.gave = (s.gave ?? []).filter((g) => s.tick - g.tick < 3 * HZ);
    }
    if (s.phase === 'countdown') {
      // Holding a button through the countdown must not act at the start: only a new press does.
      for (const id of s.order) {
        const r = s.runners[id]!;
        r.jumpHeld = ((inputs[id] ?? 0) & JUMP) !== 0;
        r.actionHeld = ((inputs[id] ?? 0) & ACTION) !== 0;
      }
      if (s.tick >= s.start) s.phase = 'race';
      return;
    }
    for (const id of s.order) {
      const r = s.runners[id]!;
      this.run(id, r, r.finish >= 0 || r.gone ? 0 : (inputs[id] ?? 0) & BUTTONS);
    }
    this.pushes();
    for (const id of s.order) this.touch(id, s.runners[id]!);
    this.projectiles();
    if (s.solo) return; // online, when the race ends is worked out from every runner (see online.ts)
    // The last call: once the podium is complete, or a minute after the first finisher at the latest.
    // Runners who left count as out: a race of three where one left has a podium of two.
    const racing = inRace(s);
    if (s.closeAt < 0 && s.firstFinish >= 0) {
      const finished = racing.filter((id) => s.runners[id]!.finish >= 0).length;
      const podium = Math.max(1, Math.min(PODIUM, racing.length - 1));
      if (finished >= podium || s.tick - s.firstFinish >= LAST_CALL_AT) s.closeAt = s.tick + LAST_CALL;
    }
    // Over when every person still in it has finished (nobody waits for a bot, nor for someone who
    // left: the race used to wait two minutes for them), or when the last call runs out.
    const people = racing.filter((id) => !this.isBot(id));
    const all = (people.length ? people : racing).every((id) => s.runners[id]!.finish >= 0);
    if (all || (s.closeAt >= 0 && s.tick >= s.closeAt)) {
      s.phase = 'done';
      s.end = s.tick;
    }
  }

  /** A tile nothing goes through right now: solid in the circuit and not a broken crate. */
  solidAt(tx: number, ty: number): boolean {
    if (!this.track.solid(tx, ty)) return false;
    return !(this.track.breakable(tx, ty) && this.state.broken.includes(ty * this.track.map.width + tx));
  }

  /** Where moving platform `i` is now. */
  moverNow(i: number): { x: number; y: number } {
    return moverAt(this.track.movers[i]!, this.state.tick);
  }

  /** Whether a runner is a bot. */
  isBot(id: string): boolean {
    return this.bots.some((b) => b.id === id);
  }

  /** Whether enemy `i` is walking (not stomped on), where, and whether its spikes are out. */
  enemyNow(i: number): { x: number; y: number; face: number; spikes: boolean } | null {
    return this.state.enemies[i]! > this.state.tick ? null : enemyAt(this.track.enemies[i]!, this.state.tick);
  }

  /**
   * Online: something done to this race's runner (see `soloStart`), applied by the runner's own
   * screen. `self`: its screen decided it (a hit it ran into, a push, a coin given to it, where its
   * seeker goes, its side of a swap); everything else comes from another runner and is checked first.
   */
  apply(name: string, data: unknown, by: string, self: boolean): void {
    const s = this.state;
    if (!s.solo || s.phase !== 'race') return;
    const id = s.order[0]!;
    const r = s.runners[id]!;
    const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
    const int = (v: unknown, max: number): v is number => Number.isInteger(v) && Math.abs(v as number) <= max;
    const busy = r.respawn > 0 || r.pipe > 0;
    switch (name) {
      case 'hit': {
        const hit = typeof d.kind === 'string' && Object.hasOwn(HITS, d.kind) ? HITS[d.kind]! : null;
        if (self && hit && !busy) this.hurt(id, r, hit[0], hit[1], int(d.vx, THROWN[0]) ? d.vx : 0, int(d.vy, THROWN[1]) ? d.vy : 0);
        return;
      }
      case 'push':
        if (!self || busy || r.finish >= 0) return;
        if (int(d.dx, PUSHED) && d.dx !== 0) this.moveX(r, d.dx, true);
        if (int(d.dvx, 40)) r.vx += d.dvx;
        // (On somebody's head: not from afar, if a swap took it elsewhere in the same tick.)
        if (int(d.y, 1e7) && Math.abs(d.y - r.y) <= PUSHED && r.vy >= 0 && this.fits(r, r.x, d.y)) {
          r.y = d.y;
          r.vy = 0;
          r.ground = true;
        }
        return;
      case 'coin':
        if (self) r.coins++;
        return;
      case 'end':
        // The race is over for everyone (the last call ran out, or every person finished): this
        // runner stops where it is, so every screen ranks it from the same place.
        if (self && r.finish < 0) {
          s.phase = 'done';
          s.end = s.tick;
        }
        return;
      case 'aim': {
        const k = s.seekers.find((x) => x.n === d.n && x.target === '?');
        if (!self || !k || typeof d.target !== 'string' || d.target.length > 200) return;
        k.target = d.target;
        if (int(d.hit, 1e9)) k.hit = d.hit;
        return;
      }
      case 'swap': {
        // Feet where the other's were, centred on the same spot, with its speed and checkpoint.
        const { w, h } = BODIES[r.body];
        const gates = this.track.gates.length, movers = this.track.movers.length;
        if (busy || r.finish >= 0 || !int(d.x, 1e7) || !int(d.y, 1e7) || !int(d.vx, 60) || !int(d.vy, 60)) return;
        if (!int(d.gate, gates) || d.gate < 0 || d.gate >= gates - 1 || !int(d.on, movers + 1) || d.on < -1 || d.on >= movers) return;
        if (!int(d.launch, LAUNCH) || d.launch < 0 || !int(d.coyote, COYOTE) || d.coyote < 0 || typeof d.ground !== 'boolean' || typeof d.bounce !== 'boolean') return;
        s.puffs.push({ x: r.x + w / 2, y: r.y + h / 2, at: s.tick });
        Object.assign(r, { x: d.x - w / 2, y: d.y - h, vx: d.vx, vy: d.vy, gate: d.gate, on: d.on, launch: d.launch, coyote: d.coyote, ground: d.ground, bounce: d.bounce });
        r.safe = Math.max(r.safe, SWAP_SAFE);
        this.settle(r);
        return;
      }
      case 'bolt':
        if (r.finish >= 0 || s.tick < r.starUntil || this.shielded(r)) return;
        r.slowUntil = s.tick + BOLT_TIME;
        r.vx = r.vx >> 1;
        return;
      case 'comet':
        if (int(d.at, 1e9) && d.at >= s.tick && d.at <= s.tick + COMET_DELAY + HZ && s.comets.length < 8)
          s.comets.push({ owner: by, target: id, hit: d.at });
        return;
      case 'seeker':
        if (int(d.at, 1e9) && d.at >= s.tick && d.at <= s.tick + SEEKER_FLIGHT + HZ && (s.incoming ??= []).length < 8)
          s.incoming.push({ at: d.at, by });
        return;
      case 'take': {
        // Someone took a coin this runner dropped: the first one to ask gets it.
        const c = s.loose.find((x) => x.n === d.n);
        if (!c || typeof d.to !== 'string' || d.to.length > 200) return;
        s.loose = s.loose.filter((x) => x !== c);
        (s.gave ??= []).push({ n: c.n!, to: d.to, tick: s.tick });
        return;
      }
      case 'gone':
        if (d.what === 'fireball') s.fireballs = s.fireballs.filter((f) => f.n !== d.n);
        if (d.what === 'seeker') s.seekers = s.seekers.filter((k) => k.n !== d.n);
        return;
      case 'boom': {
        const m = s.mines.find((x) => x.n === d.n && !x.falling && s.tick >= x.armed);
        if (m) this.explode(m);
        return;
      }
    }
  }

  /** One runner's tick: running, jumping, items, gravity, walls and floors. */
  private run(id: string, r: Runner, input: number): void {
    const s = this.state;
    if (r.respawn > 0) {
      r.respawn--;
      r.jumpHeld = (input & JUMP) !== 0;
      r.actionHeld = (input & ACTION) !== 0;
      return;
    }
    if (r.pipe > 0) {
      if (--r.pipe === 0) this.exitPipe(r);
      return;
    }
    if (r.safe > 0) r.safe--;
    if (r.stun > 0) {
      r.stun--;
      input = 0; // stunned: no control until it wears off
    }
    // Standing on a moving platform carries you with it.
    if (r.on >= 0) {
      const m = this.track.movers[r.on]!;
      const now = moverAt(m, s.tick);
      const before = moverAt(m, s.tick - 1);
      this.moveX(r, now.x - before.x, true);
      r.y += now.y - before.y;
    }
    const body = BODIES[r.body];
    const dir = (input & RIGHT ? 1 : 0) - (input & LEFT ? 1 : 0);
    // On ice the feet barely grip: letting go glides on, and turning round brakes slowly.
    const ice = r.ground && this.onIce(r);
    const friction = ice ? (s.tick % ICE_GLIDE === 0 ? 1 : 0) : r.ground ? FRICTION_GROUND : FRICTION_AIR;
    const boost =
      (s.tick < r.turboUntil ? TURBO_SPEED : 0) +
      (s.tick < r.starUntil ? STAR_SPEED : 0) +
      (s.tick < r.rocketUntil ? ROCKET_SPEED : 0);
    const mud = r.ground && this.onSand(r);
    // Mud and lightning each halve the running speed (not what an item adds).
    const run = (mud ? body.maxSpeed >> 1 : body.maxSpeed) >> (s.tick < r.slowUntil ? 1 : 0);
    const top = r.launch > 0 ? CANNON_VX : run + boost;
    if (dir !== 0) {
      r.face = dir;
      // Turning around brakes first, then accelerates. On ice, where nothing slows you back down,
      // running stops adding once at the top speed.
      if (!(ice && (dir * r.vx >= top || s.tick % 2 === 1)))
        r.vx += dir * (Math.sign(r.vx) === -dir ? ACCEL + friction : ACCEL);
    } else r.vx = r.vx > 0 ? Math.max(0, r.vx - friction) : Math.min(0, r.vx + friction);
    // Faster than the top speed (a push, sand, the end of a boost): slow back down to it, without
    // stopping dead. Flying from a cannon keeps the cannon's speed, but running never adds to it.
    if (r.launch > 0) r.launch--;
    if (r.vx > top) r.vx = Math.max(top, r.vx - friction);
    if (r.vx < -top) r.vx = Math.min(-top, r.vx + friction);

    const jump = (input & JUMP) !== 0;
    if (jump && !r.jumpHeld) r.buffer = BUFFER;
    r.jumpHeld = jump;
    r.coyote = r.ground ? COYOTE : Math.max(0, r.coyote - 1);
    if (r.ground) r.airJumped = false;
    if (r.buffer > 0 && r.coyote > 0) {
      // From mud the feet sink: a lower jump (a little over half the height).
      this.leap(r, mud ? Math.round((body.jumpSpeed * MUD_JUMP) / 100) : body.jumpSpeed);
    } else if (r.buffer > 0 && !r.ground && s.tick < r.doubleUntil && !r.airJumped && r.buffer === BUFFER) {
      // The double jump: one more jump in the air while it lasts.
      r.airJumped = true;
      this.leap(r, body.jumpSpeed - 4);
    }
    r.buffer = Math.max(0, r.buffer - 1);
    if (r.vy >= 0) r.bounce = false;
    if (!jump && r.vy < JUMP_CUT && !r.bounce) r.vy = JUMP_CUT;
    r.vy = Math.min(MAX_FALL, r.vy + GRAVITY);

    const action = (input & ACTION) !== 0;
    if (action && !r.actionHeld && r.items.length > 0 && s.phase === 'race') {
      this.use(id, r, r.items.shift()!);
      r.itemSince = s.tick; // the next one in the queue starts waiting now
    }
    r.actionHeld = action;

    this.moveX(r, r.vx);
    this.moveY(r, r.vy);
  }

  private leap(r: Runner, speed: number): void {
    r.vy = -speed;
    r.buffer = 0;
    r.coyote = 0;
    r.ground = false;
    r.on = -1;
  }

  /**
   * Moves sideways, stopping at walls. Speeds stay under one tile per tick, so nothing passes through
   * one. A runner on the ground steps over the lowest half tile (the top of a slope meeting flat
   * ground); a whole tile (a hurdle, a crate, a wall) still stops it.
   */
  private moveX(r: Runner, dx: number, push = false): void {
    if (dx === 0) return;
    const { w, h } = BODIES[r.body];
    let nx = r.x + dx;
    const rows = this.rowsOf(r.y, h - (r.ground ? STEP : 0));
    const col = dx > 0 ? Math.floor((nx + w - 1) / TILE) : Math.floor(nx / TILE);
    this.smash(r, col, rows, push);
    if (rows.some((ty) => this.solidAt(col, ty))) {
      nx = dx > 0 ? col * TILE - w : (col + 1) * TILE;
      r.vx = dx > 0 ? Math.min(r.vx, 0) : Math.max(r.vx, 0);
    }
    r.x = nx;
  }

  /**
   * The heavy runner breaks the crates it runs into at speed (being pushed or carried into them does
   * not count), losing a little speed for each column it breaks.
   */
  private smash(r: Runner, col: number, rows: number[], push: boolean): void {
    const rocket = this.state.tick < r.rocketUntil;
    if (push || (r.body !== 'heavy' && !rocket) || Math.abs(r.vx) < SMASH_SPEED) return;
    let broke = false;
    for (const ty of rows) {
      if (this.track.breakable(col, ty) && this.solidAt(col, ty)) {
        this.state.broken.push(ty * this.track.map.width + col);
        broke = true;
      }
    }
    if (broke && !rocket) r.vx -= Math.sign(r.vx) * 2;
  }

  /**
   * The surface of a slope under the middle of a runner whose feet are at `feet`, or null. It looks at
   * the tile of the feet and the ones just above and below, so a runner walking onto a slope from
   * flat ground (either end) finds it.
   */
  private slopeUnder(x: number, w: number, feet: number): number | null {
    const px = x + (w >> 1);
    const tx = Math.floor(px / TILE);
    const row = Math.floor((feet - 1) / TILE);
    for (const ty of [row, row + 1, row - 1]) {
      const top = this.track.slopeTop(tx, ty, px);
      if (top !== null) return top;
    }
    return null;
  }

  /**
   * Moves up or down, landing on floors, slopes, platforms and moving platforms, and bumping heads on
   * ceilings. On a slope the middle of the runner stands on the surface; running down one keeps the
   * runner on it instead of hopping off.
   */
  private moveY(r: Runner, dy: number): void {
    const { w, h } = BODIES[r.body];
    const cols = this.colsOf(r.x, w);
    let ny = r.y + dy;
    const wasGround = r.ground;
    r.ground = false;
    r.on = -1;
    const slope = dy >= 0 ? this.slopeUnder(r.x, w, ny + h) : null;
    if (slope !== null) {
      // Over a slope its surface is the floor: land if the feet were above it (or near it, walking).
      if (ny + h >= slope ? r.y + h <= slope + SLOPE_SNAP : wasGround && slope - (ny + h) <= SLOPE_SNAP) {
        r.y = slope - h;
        r.vy = 0;
        r.ground = true;
        return;
      }
    }
    if (dy > 0) {
      const before = Math.floor((r.y + h - 1) / TILE);
      const row = Math.floor((ny + h - 1) / TILE);
      // A platform holds you only if your feet were above it before this tick: you jump up through it.
      const lands = cols.some((tx) => this.solidAt(tx, row) || (row > before && this.track.oneWay(tx, row)));
      if (lands) {
        ny = row * TILE - h;
        r.vy = 0;
        r.ground = true;
        // Landing on top of a passage's way in (from a jump or a drop): in it goes.
        const way = wasGround ? null : (cols.map((tx) => this.track.pipe(tx, row)).find((p) => p) ?? null);
        if (way && r.finish < 0) {
          r.y = ny;
          r.pipe = PIPE_TIME;
          r.pipeTo = way;
          r.vx = 0;
          return;
        }
        if (cols.some((tx) => this.track.spring(tx, row))) {
          r.vy = -SPRING_SPEED;
          r.ground = false;
          r.bounce = true;
        }
      } else {
        // Moving platforms: feet that were above the top and are now at or below it.
        this.track.movers.forEach((m, i) => {
          if (r.ground) return;
          const now = moverAt(m, this.state.tick);
          if (r.x < now.x + m.w * TILE && now.x < r.x + w && r.y + h <= now.y && ny + h >= now.y) {
            ny = now.y - h;
            r.vy = 0;
            r.ground = true;
            r.on = i;
          }
        });
      }
    } else if (dy < 0) {
      const row = Math.floor(ny / TILE);
      if (cols.some((tx) => this.solidAt(tx, row))) {
        ny = (row + 1) * TILE;
        r.vy = 0;
      }
    }
    r.y = ny;
  }

  private rowsOf(y: number, h: number): number[] {
    const out: number[] = [];
    for (let ty = Math.floor(y / TILE); ty <= Math.floor((y + h - 1) / TILE); ty++) out.push(ty);
    return out;
  }

  private colsOf(x: number, w: number): number[] {
    const out: number[] = [];
    for (let tx = Math.floor(x / TILE); tx <= Math.floor((x + w - 1) / TILE); tx++) out.push(tx);
    return out;
  }

  /** Standing on sand: what is right under the feet. */
  private onSand(r: Runner): boolean {
    const { w, h } = BODIES[r.body];
    const below = Math.floor((r.y + h) / TILE);
    return this.colsOf(r.x, w).some((tx) => this.track.slow(tx, below));
  }

  /** Standing on ice: what is right under the feet. */
  private onIce(r: Runner): boolean {
    const { w, h } = BODIES[r.body];
    const below = Math.floor((r.y + h) / TILE);
    return this.colsOf(r.x, w).some((tx) => this.track.icy(tx, below));
  }

  /** Whether a runner would have nothing solid in it there (its feet may be on a step, as when it runs). */
  private fits(r: Runner, x: number, y: number): boolean {
    const { w, h } = BODIES[r.body];
    return this.rowsOf(y, h - STEP).every((ty) => this.colsOf(x, w).every((tx) => !this.solidAt(tx, ty)));
  }

  /**
   * After a swap: a body too big for where the other one was (a low tunnel) stands at the nearest
   * place behind where it fits, or goes back to the checkpoint. Left there, it could never move again.
   */
  private settle(r: Runner): void {
    for (let x = r.x; x >= r.x - SETTLE; x -= TILE >> 2)
      if (this.fits(r, x, r.y)) {
        r.x = x;
        return;
      }
    this.fall(r);
  }

  /**
   * The shield takes this hit: it breaks, the runner is thrown up a little, and is safe from hits for
   * a moment (and from spikes for a second). Returns whether there was a shield.
   */
  private shielded(r: Runner): boolean {
    const s = this.state;
    if (s.tick >= r.shieldUntil) return false;
    r.shieldUntil = 0;
    r.guardUntil = s.tick + SHIELD_GUARD;
    r.safe = Math.max(r.safe, HURT_SAFE);
    r.vy = Math.min(r.vy, -18);
    r.ground = false;
    r.bounce = true;
    return true;
  }

  /** Spikes (on the ground or under a crusher): back to the last checkpoint, unless a shield takes it. */
  private spiked(r: Runner): void {
    const s = this.state;
    if (s.tick < r.starUntil || s.tick < r.guardUntil || this.shielded(r)) return;
    this.fall(r);
  }

  /** Back to the last gate passed, frozen for a moment. */
  private fall(r: Runner): void {
    const { w, h } = BODIES[r.body];
    const g = this.track.gates[r.gate]!;
    Object.assign(r, {
      x: g.spawnX - w / 2,
      y: g.spawnY - h,
      vx: 0,
      vy: 0,
      ground: true,
      respawn: RESPAWN,
      buffer: 0,
      stun: 0,
      launch: 0,
      bounce: false,
      on: -1,
    });
    r.falls++;
  }

  /** Out of a passage: standing on its way out, with a little hop forward. */
  private exitPipe(r: Runner): void {
    const { w, h } = BODIES[r.body];
    r.x = r.pipeTo[0] * TILE + TILE / 2 - w / 2;
    r.y = (r.pipeTo[1] + 1) * TILE - h;
    r.vx = BODIES[r.body].maxSpeed >> 1;
    r.face = 1;
    r.vy = -14;
    r.ground = false;
    r.bounce = true;
  }

  /**
   * What a runner touches after moving: hazards (spiked platforms too), cannons, coins (dropped ones
   * too), boxes, enemies, mines, gates.
   */
  private touch(id: string, r: Runner): void {
    if (r.respawn > 0 || r.pipe > 0) return;
    const s = this.state;
    const t = this.track;
    const { w, h } = BODIES[r.body];
    const cols = this.colsOf(r.x, w);
    const rows = this.rowsOf(r.y, h);
    for (const ty of rows)
      for (const tx of cols) {
        if (t.hazard(tx, ty)) return this.spiked(r);
        if (t.cannon(tx, ty) && r.launch === 0) {
          r.vx = CANNON_VX * (r.face || 1);
          r.vy = -CANNON_VY;
          r.launch = LAUNCH;
          r.bounce = true;
          r.ground = false;
        }
      }
    // The spiked underside of a moving platform: it hurts only from below (the runner's head under
    // the platform, in its spikes). Its top is safe, and so is reaching it from the side.
    for (let i = 0; i < t.movers.length; i++) {
      const m = t.movers[i]!;
      if (!m.spikes) continue;
      const at = this.moverNow(i);
      const head = r.y;
      if (
        head >= at.y + MOVER_H - 4 &&
        head < at.y + MOVER_H + SPIKE_H &&
        overlap(r.x, r.y, w, h, at.x + 6, at.y + MOVER_H, m.w * TILE - 12, SPIKE_H)
      )
        return this.spiked(r);
    }
    // Fallen into a hole: once the whole runner is below the bottom of the circuit, back to the last gate.
    if (r.y > t.height) return this.fall(r);
    // Coins (each one once per runner) and boxes (an item if there is room; the box is back in 3 s).
    // With the magnet, every coin within its reach comes to the runner.
    const magnet = s.tick < r.magnetUntil;
    const near = (x: number, y: number) =>
      magnet
        ? Math.abs(x - (r.x + w / 2)) <= MAGNET_REACH && Math.abs(y - (r.y + h / 2)) <= MAGNET_REACH
        : overlap(r.x, r.y, w, h, x - 25, y - 25, 50, 50);
    t.coins.forEach((c, i) => {
      if (!r.taken.includes(i) && near(c.x, c.y)) {
        r.taken.push(i);
        r.coins++;
      }
    });
    t.boxes.forEach((b, i) => {
      if (
        r.items.length < 2 &&
        s.boxes[i]! <= s.tick &&
        overlap(r.x, r.y, w, h, b.x - 40, b.y - 40, 80, 80)
      ) {
        s.boxes[i] = s.tick + BOX_RESPAWN;
        // Online the place and the field come with the runner's input (its screen sees everyone).
        const place = s.solo ? Math.max(1, s.place ?? 1) : standings(s).indexOf(id) + 1;
        const racers = s.solo ? Math.max(place, s.racers ?? 1) : s.order.length;
        if (!r.items.length) r.itemSince = s.tick;
        r.items.push(rollItem(this.seed, i, s.tick, id, bucketOf(place, racers), place));
      }
    });
    // Dropped coins: anyone takes them (whoever dropped them, only after a second).
    s.loose = s.loose.filter((c) => {
      if (r.stun > 0 || (c.from === id && s.tick - c.at < LOOSE_MINE)) return true;
      if (!overlap(r.x, r.y, w, h, c.x - 25, c.y - 25, 50, 50)) {
        // The magnet pulls dropped coins in.
        if (
          magnet &&
          Math.abs(c.x - (r.x + w / 2)) <= MAGNET_REACH &&
          Math.abs(c.y - (r.y + h / 2)) <= MAGNET_REACH
        ) {
          c.x += Math.max(-MAGNET_PULL, Math.min(MAGNET_PULL, r.x + w / 2 - c.x));
          c.y += Math.max(-MAGNET_PULL, Math.min(MAGNET_PULL, r.y + h / 2 - c.y));
          c.vy = 0;
        }
        return true;
      }
      r.coins++;
      return false;
    });
    // Enemies: land on one to knock it out and bounce (unless its spikes are out); touch one from the
    // side and you are stunned and drop coins.
    t.enemies.forEach((_, i) => {
      const e = this.enemyNow(i);
      if (!e || !overlap(r.x, r.y, w, h, e.x, e.y, ENEMY_W, ENEMY_H)) return;
      // With the star, a creature touched is knocked out, spikes or not.
      if (s.tick < r.starUntil) {
        s.enemies[i] = s.tick + ENEMY_RESPAWN;
        return;
      }
      if (r.vy > 0 && r.y + h - e.y < 30) {
        if (e.spikes) return this.hurt(id, r, ENEMY_STUN, DROP.enemy, 0, -20);
        s.enemies[i] = s.tick + ENEMY_RESPAWN;
        r.vy = -26;
        r.bounce = true;
      } else this.hurt(id, r, ENEMY_STUN, DROP.enemy, r.x + w / 2 < e.x + ENEMY_W / 2 ? -10 : 10);
    });
    // Mines: one goes off when anyone comes close (its owner once it has been away from it), and
    // the blast hits everyone near.
    for (const m of s.mines) {
      if (m.falling) continue; // it goes off once it lies somewhere
      const d = reach(m, r.x, r.y, w, h);
      if (m.owner === id && !m.away) {
        // Away means along the track (dropped mid-jump, the owner is high above it, not away).
        if (Math.max(r.x - m.x, m.x - (r.x + w)) > MINE_TRIGGER) m.away = true;
        continue;
      }
      if (s.tick >= m.armed && d <= MINE_TRIGGER) {
        this.explode(m);
        break;
      }
    }
    this.gates(r);
  }

  /** A mine goes off: everyone within the blast is thrown away from it, stunned, and drops coins. */
  private explode(m: Mine): void {
    const s = this.state;
    s.mines = s.mines.filter((x) => x !== m);
    s.blasts.push({ n: m.n, x: m.x, y: m.y, at: s.tick });
    for (const id of s.order) {
      const r = s.runners[id]!;
      if (r.respawn > 0 || r.pipe > 0) continue;
      const b = BODIES[r.body];
      if (reach(m, r.x, r.y, b.w, b.h) <= MINE_BLAST)
        this.hurt(id, r, MINE_STUN, DROP.mine, r.x + b.w / 2 < m.x ? -8 : 8, -24);
    }
  }

  /**
   * Stunned for a while, maybe thrown, dropping up to `drop` coins, then safe from being hurt again
   * for a second.
   */
  private hurt(id: string, r: Runner, ticks: number, drop: number, vx = 0, vy = 0): void {
    if (r.safe > 0 || r.finish >= 0 || this.state.tick < r.starUntil) return;
    if (this.shielded(r)) return;
    r.stun = ticks;
    r.safe = ticks + HURT_SAFE;
    r.vx = vx;
    if (vy) {
      r.vy = vy;
      r.ground = false;
      r.bounce = true;
    }
    const s = this.state;
    const n = Math.min(drop, r.coins);
    r.coins -= n;
    const { w, h } = BODIES[r.body];
    for (let k = 0; k < n; k++)
      s.loose.push({
        n: this.num(),
        x: r.x + w / 2,
        y: r.y + h / 3,
        vx: (2 * k - (n - 1)) * 3 || 4,
        vy: -14 - (k % 2) * 3,
        from: id,
        at: s.tick,
      });
    if (s.loose.length > MAX_LOOSE) s.loose.splice(0, s.loose.length - MAX_LOOSE);
  }

  /**
   * Moves a falling mine down by `dy` and lays it on the first thing it meets on the way: the top of
   * the ground, of a platform or of a moving platform (which then carries it).
   */
  private fallMine(m: Mine, dy: number): void {
    const from = m.y;
    const to = m.y + dy;
    const tx = Math.floor(m.x / TILE);
    let land: { y: number; on: number; dx: number } | null = null;
    // Tile tops crossed on the way down (a tile top is a row times TILE).
    for (let ty = Math.ceil(from / TILE); ty * TILE <= to; ty++)
      if (this.solidAt(tx, ty) || this.track.oneWay(tx, ty)) {
        land = { y: ty * TILE, on: -1, dx: 0 };
        break;
      } else if (this.track.slope(tx, ty) && ty * TILE + TILE / 2 <= to) {
        land = { y: ty * TILE + TILE / 2, on: -1, dx: 0 }; // on a slope: about halfway down its tile
        break;
      }
    this.track.movers.forEach((mv, i) => {
      const at = this.moverNow(i);
      if (m.x < at.x || m.x > at.x + mv.w * TILE || at.y < from - 4 || at.y > to) return;
      if (!land || at.y < land.y) land = { y: at.y, on: i, dx: m.x - at.x };
    });
    const spot = land as { y: number; on: number; dx: number } | null;
    if (!spot) {
      m.y = to;
      return;
    }
    Object.assign(m, { y: spot.y, on: spot.on, dx: spot.dx, falling: false, vy: 0 });
  }

  /** Online: the next number for something this runner drops or throws (the others name it by it). */
  private num(): number | undefined {
    const s = this.state;
    if (!s.solo) return undefined;
    s.next = (s.next ?? 1) + 1;
    return s.next - 1;
  }

  /** Online: an item that needs the others, for this runner's screen to aim (see online.ts). */
  private cast(item: Cast['item']): number {
    const s = this.state;
    const n = this.num()!;
    (s.casts ??= []).push({ n, item, tick: s.tick });
    return n;
  }

  /** Uses an item. */
  private use(id: string, r: Runner, item: ItemId): void {
    const s = this.state;
    const { w, h } = BODIES[r.body];
    switch (item) {
      case 'coins':
        r.coins += COINS_ITEM;
        break;
      case 'mine': {
        // Let go behind the runner at its feet, it falls from there (see `fallMines`) onto whatever
        // it meets: the ground, a platform, or a moving platform, which then carries it.
        const x = r.x + w / 2 - r.face * (w / 2 + 40);
        const m: Mine = {
          n: this.num(),
          x,
          y: r.y + h,
          owner: id,
          armed: s.tick + MINE_ARM,
          away: false,
          on: -1,
          dx: 0,
          falling: true,
          vy: Math.max(0, r.vy),
        };
        s.mines.push(m);
        this.fallMine(m, 0); // already lying on something (dropped standing): it lies there at once
        break;
      }
      case 'double':
        r.doubleUntil = s.tick + DOUBLE_JUMP_TIME;
        r.airJumped = false;
        break;
      case 'fireball':
        s.fireballs.push({
          n: this.num(),
          x: r.x + w / 2 + r.face * (w / 2 + 20),
          y: r.y + h / 2,
          vx: r.face * FIREBALL_SPEED,
          vy: 0,
          owner: id,
          life: FIREBALL_LIFE,
        });
        break;
      case 'turbo':
        r.turboUntil = s.tick + TURBO_TIME;
        r.vx = r.face * (BODIES[r.body].maxSpeed + TURBO_SPEED);
        break;
      case 'seeker': {
        // After whoever is just ahead; the leader's flies straight on and hits the first it meets.
        // Online the runner's screen names the target (it sees everyone), right after.
        if (s.solo) {
          const n = this.cast('seeker');
          s.seekers.push({ n, x: r.x + w / 2 + r.face * (w / 2 + 20), y: r.y + h / 3, owner: id, target: '?', life: SEEKER_LIFE, launch: s.tick });
          break;
        }
        const order = standings(s).filter((p) => s.runners[p]!.finish < 0);
        const ahead = order[order.indexOf(id) - 1] ?? '';
        s.seekers.push({
          x: r.x + w / 2 + r.face * (w / 2 + 20),
          y: r.y + h / 3,
          owner: id,
          target: ahead,
          life: SEEKER_LIFE,
        });
        break;
      }
      case 'shield':
        r.shieldUntil = s.tick + SHIELD_TIME;
        break;
      case 'magnet':
        r.magnetUntil = s.tick + MAGNET_TIME;
        break;
      case 'star':
        r.starUntil = s.tick + STAR_TIME;
        break;
      case 'rocket':
        r.rocketUntil = s.tick + ROCKET_TIME;
        break;
      case 'bolt': {
        // Everyone ahead still racing runs at half speed for a moment; a star is untouched, a shield
        // takes it and breaks.
        s.bolt = s.tick;
        if (s.solo) {
          this.cast('bolt');
          break;
        }
        const order = standings(s);
        for (const p of order.slice(0, order.indexOf(id))) {
          const o = s.runners[p]!;
          if (o.finish >= 0 || s.tick < o.starUntil || this.shielded(o)) continue;
          o.slowUntil = s.tick + BOLT_TIME;
          o.vx = o.vx >> 1;
        }
        break;
      }
      case 'swap': {
        // Places with whoever is just ahead and still racing (not falling or in a passage): where each
        // is, how fast, and the checkpoint each passed.
        if (s.solo) {
          this.cast('swap');
          break;
        }
        const order = standings(s).filter((p) => s.runners[p]!.finish < 0);
        const other = s.runners[order[order.indexOf(id) - 1] ?? ''];
        if (!other || other.respawn > 0 || other.pipe > 0 || r.respawn > 0 || r.pipe > 0) break;
        const a = BODIES[r.body];
        const b = BODIES[other.body];
        s.puffs.push(
          { x: r.x + a.w / 2, y: r.y + a.h / 2, at: s.tick },
          { x: other.x + b.w / 2, y: other.y + b.h / 2, at: s.tick },
        );
        // Feet where the other's feet were, centred on the same spot.
        const [ax, ay, bx, by] = [r.x + a.w / 2, r.y + a.h, other.x + b.w / 2, other.y + b.h];
        r.x = bx - a.w / 2;
        r.y = by - a.h;
        other.x = ax - b.w / 2;
        other.y = ay - b.h;
        const [ra, rb] = [
          r as unknown as Record<string, unknown>,
          other as unknown as Record<string, unknown>,
        ];
        for (const k of ['vx', 'vy', 'ground', 'gate', 'on', 'launch', 'bounce', 'coyote'])
          [ra[k], rb[k]] = [rb[k], ra[k]];
        r.safe = Math.max(r.safe, SWAP_SAFE);
        other.safe = Math.max(other.safe, SWAP_SAFE);
        this.settle(r);
        this.settle(other);
        break;
      }
      case 'comet': {
        // At whoever leads (if that is you, the next one), unless they already finished.
        if (s.solo) {
          this.cast('comet');
          break;
        }
        const target = standings(s).find((p) => p !== id && s.runners[p]!.finish < 0);
        if (target) s.comets.push({ owner: id, target, hit: s.tick + COMET_DELAY });
        break;
      }
    }
  }

  /**
   * Fireballs bounce along the floor until they hit a wall or a runner; seekers fly after their
   * runner; comets land when due; mines left too long go off; dropped coins bounce and vanish.
   */
  private projectiles(): void {
    const s = this.state;
    // Mines falling fall; one that falls out of the circuit is lost.
    for (const m of [...s.mines]) if (m.falling) this.fallMine(m, Math.min(MAX_FALL, (m.vy += GRAVITY)));
    s.mines = s.mines.filter((m) => m.y <= this.track.height);
    // A mine on a moving platform goes where the platform goes.
    for (const m of s.mines)
      if (m.on >= 0) {
        const at = this.moverNow(m.on);
        m.x = at.x + m.dx;
        m.y = at.y;
      }
    for (const m of [...s.mines]) if (s.tick - m.armed >= MINE_LIFE) this.explode(m);
    s.blasts = s.blasts.filter((b) => s.tick - b.at < BLAST_TIME);
    s.puffs = s.puffs.filter((p) => s.tick - p.at < PUFF_TIME);
    s.seekers = s.seekers.filter((k) => {
      if (--k.life <= 0) return false;
      // Online a seeker aimed at someone is drawn flying to it and hits it at `hit` on its own screen.
      if (s.solo && k.target !== '') return k.hit === undefined || s.tick < k.hit;
      const target = s.runners[k.target];
      if (k.target && (!target || target.finish >= 0)) return false;
      if (target && target.respawn === 0 && target.pipe === 0) {
        const b = BODIES[target.body];
        k.x += Math.max(-SEEKER_VX, Math.min(SEEKER_VX, target.x + b.w / 2 - k.x));
        k.y += Math.max(-SEEKER_VY, Math.min(SEEKER_VY, target.y + b.h / 3 - k.y));
      } else if (!k.target) k.x += SEEKER_VX;
      for (const id of s.order) {
        const r = s.runners[id]!;
        const b = BODIES[r.body];
        if (id === k.owner || r.respawn > 0 || r.pipe > 0 || r.finish >= 0) continue;
        if (overlap(r.x, r.y, b.w, b.h, k.x - 20, k.y - 20, 40, 40)) {
          this.hurt(id, r, SEEKER_STUN, DROP.seeker, Math.sign(r.x + b.w / 2 - k.x) * 8 || 8, -16);
          return false;
        }
      }
      return true;
    });
    s.loose = s.loose.filter((c) => {
      if (s.tick - c.at >= LOOSE_LIFE) return false;
      c.vy = Math.min(MAX_FALL, c.vy + 1);
      const nx = c.x + c.vx;
      if (this.solidAt(Math.floor(nx / TILE), Math.floor((c.y - 10) / TILE))) c.vx = -c.vx >> 1;
      else c.x = nx;
      const ny = c.y + c.vy;
      if (c.vy > 0 && this.solidAt(Math.floor(c.x / TILE), Math.floor((ny + 10) / TILE))) {
        c.y = Math.floor((ny + 10) / TILE) * TILE - 10;
        c.vy = c.vy > 6 ? -(c.vy >> 1) : 0;
        c.vx = Math.trunc((c.vx * 3) / 4);
      } else c.y = ny;
      return c.y < this.track.height;
    });
    s.fireballs = s.fireballs.filter((f) => {
      if (--f.life <= 0) return false;
      f.vy = Math.min(MAX_FALL, f.vy + 1);
      const nx = f.x + f.vx;
      if (this.solidAt(Math.floor(nx / TILE), Math.floor(f.y / TILE))) return false;
      f.x = nx;
      const ny = f.y + f.vy;
      const slope = f.vy > 0 ? this.slopeUnder(f.x, 0, ny + 15) : null;
      if (slope !== null && ny + 15 >= slope) {
        f.y = slope - 15;
        f.vy = -14;
      } else if (f.vy > 0 && this.solidAt(Math.floor(f.x / TILE), Math.floor((ny + 15) / TILE))) {
        f.y = Math.floor((ny + 15) / TILE) * TILE - 15;
        f.vy = -14;
      } else f.y = ny;
      if (f.y > this.track.height) return false;
      for (const id of s.order) {
        const r = s.runners[id]!;
        const b = BODIES[r.body];
        if (
          id !== f.owner &&
          r.respawn === 0 &&
          r.pipe === 0 &&
          overlap(r.x, r.y, b.w, b.h, f.x - 15, f.y - 15, 30, 30) &&
          r.safe === 0
        ) {
          this.hurt(id, r, FIREBALL_STUN, DROP.fireball, Math.sign(f.vx) * 6);
          return false;
        }
      }
      return true;
    });
    s.comets = s.comets.filter((c) => {
      if (s.tick < c.hit) return true;
      const r = s.runners[c.target];
      if (r && r.finish < 0) this.hurt(c.target, r, COMET_STUN, DROP.comet, 0, -18);
      return false;
    });
    // Online: seekers on their way to this runner hit when due.
    if (s.incoming?.length) {
      const id = s.order[0]!;
      const r = s.runners[id]!;
      s.incoming = s.incoming.filter((k) => {
        if (s.tick < k.at) return true;
        if (r.respawn === 0 && r.pipe === 0 && r.finish < 0) this.hurt(id, r, SEEKER_STUN, DROP.seeker, 8 * (r.face || 1) * -1, -16);
        return false;
      });
    }
  }

  /**
   * Runners who overlap push each other apart, the lighter one moving more, and share their speed
   * by weight: a heavy runner barging into a light one sends it off, a light one bounces off a heavy
   * one. Landing on someone's head stands you on it. Pairs go in the sorted order on every screen.
   */
  private pushes(): void {
    const { order, runners } = this.state;
    for (let i = 0; i < order.length; i++) {
      for (let j = i + 1; j < order.length; j++) {
        const a = runners[order[i]!]!;
        const b = runners[order[j]!]!;
        // A runner coming back after a fall, inside a pipe, or past the finish is not solid (one that
        // has finished never stands in the way of those still racing).
        if (a.respawn > 0 || b.respawn > 0 || a.pipe > 0 || b.pipe > 0 || a.finish >= 0 || b.finish >= 0)
          continue;
        const A = BODIES[a.body];
        const B = BODIES[b.body];
        const ox = Math.min(a.x + A.w, b.x + B.w) - Math.max(a.x, b.x);
        const oy = Math.min(a.y + A.h, b.y + B.h) - Math.max(a.y, b.y);
        if (ox <= 0 || oy <= 0) continue;
        if (oy < ox) {
          // Mostly on top of each other: the upper one stands on the lower one's head.
          const [top, bottom, topBody] = a.y + A.h / 2 < b.y + B.h / 2 ? [a, b, A] : [b, a, B];
          if (top.vy >= 0) {
            top.y = bottom.y - topBody.h;
            top.vy = 0;
            top.ground = true;
          }
          continue;
        }
        // Side by side: left one goes left, right one goes right (a tie goes by the sorted order).
        const [l, r, L, R] = a.x * 2 + A.w <= b.x * 2 + B.w ? [a, b, A, B] : [b, a, B, A];
        const total = L.weight + R.weight;
        const moveL = Math.floor((ox * R.weight) / total);
        this.moveX(l, -moveL, true);
        this.moveX(r, ox - moveL, true);
        const closing = l.vx - r.vx;
        if (closing > 0) {
          l.vx -= Math.trunc((closing * R.weight) / total);
          r.vx += Math.trunc((closing * L.weight) / total);
        }
      }
    }
  }

  /** Gates are passed in order, one at a time; the finish records the tick and how far past the line. */
  private gates(r: Runner): void {
    const gates = this.track.gates;
    const centre = r.x + BODIES[r.body].w / 2;
    if (r.gate < gates.length - 1 && centre >= gates[r.gate + 1]!.x) {
      r.gate++;
      if (r.gate === gates.length - 1 && r.finish < 0) {
        r.finish = this.state.tick;
        r.over = centre - gates[r.gate]!.x;
        if (this.state.firstFinish < 0) this.state.firstFinish = this.state.tick;
      }
    }
  }
}

/**
 * Race order: finishers by finishing tick (two in the same tick: the one further past the line,
 * then the sorted id), then everyone else by gates passed and distance along the track; last, those
 * who left without finishing.
 */
export function standings(state: RaceState): string[] {
  const r = state.runners;
  const left = (x: Runner) => (x.gone ? 1 : 0);
  return [...state.order].sort((a, b) => {
    const A = r[a]!;
    const B = r[b]!;
    if (A.finish >= 0 || B.finish >= 0) {
      if (A.finish < 0) return 1;
      if (B.finish < 0) return -1;
      return A.finish - B.finish || B.over - A.over || (a < b ? -1 : 1);
    }
    return left(A) - left(B) || B.gate - A.gate || B.x + BODIES[B.body].w / 2 - (A.x + BODIES[A.body].w / 2) || (a < b ? -1 : 1);
  });
}

/** The runners whose place counts: all but those who left without finishing. */
export const inRace = (state: RaceState): string[] => state.order.filter((id) => !state.runners[id]!.gone || state.runners[id]!.finish >= 0);

/** A runner's race time in ticks (or -1 if it has not finished). */
export const raceTime = (state: RaceState, id: string): number => {
  const r = state.runners[id];
  return r && r.finish >= 0 ? r.finish - state.start : -1;
};

/**
 * Coins won in a race: the ones picked up, plus a prize for the place among those who finished.
 * Racing alone wins nothing (nobody to check it against).
 */
export function coinsWon(state: RaceState, id: string): number {
  const c = coinsOf(state, id);
  return c.place + c.picked;
}

/**
 * The coins a race gives a runner, in two parts: for its place at the finish (none without finishing)
 * and those it picked up on the way (items and dropped ones included). A race alone gives none.
 */
export function coinsOf(state: RaceState, id: string): { place: number; picked: number } {
  const r = state.runners[id];
  if (!r || state.order.length < 2) return { place: 0, picked: 0 };
  const place = standings(state).indexOf(id);
  return { place: r.finish >= 0 ? (PLACE_COINS[place] ?? 0) : 0, picked: r.coins };
}

/**
 * Online: the race of one runner at the start, the same on every screen: its place on the grid
 * (from the whole field), and the circuit's boxes and creatures as new.
 */
export function soloStart(setup: RaceSetup, id: string): RaceState {
  const all = new RaceSim(setup).state;
  const r = all.runners[id];
  if (!r) throw new Error(`soloStart: '${id}' is not in the race`);
  return { ...all, order: [id], runners: { [id]: r }, solo: true, next: 1, casts: [], gave: [], incoming: [], place: 0, racers: 0 };
}

/** The race's seed from a match id (the host's random id), the same on every screen. */
export const seedOf = (match: string): number => seedFrom('race', match);
