// Mesh2Play — developed by Serot.Dev — MIT License
// Music and sound effects. Each circuit has its own music and the menus another; changing from one to
// the other fades across. The effects are made on the spot with the Web Audio API (short tones and
// noise), so the game carries no sound files besides the music. Music and effects each have a volume
// and can be switched off; the choice is kept on the device.
//
// Browsers only let a page make sound after the player touches it (a click, a key, a tap): until
// then the music waits, and starts with the first touch.
import type { SfxId } from './sounds';

/** The music pieces: one per circuit and one for the menus. */
export const MUSIC_IDS = ['menu', 'athletics', 'castle', 'jungle', 'mountain', 'caves'] as const;
export type MusicId = (typeof MUSIC_IDS)[number];

/** The music of a circuit (a circuit without its own, such as the test one, uses the first). */
export const musicFor = (trackId: string): MusicId =>
  (MUSIC_IDS as readonly string[]).includes(trackId) && trackId !== 'menu'
    ? (trackId as MusicId)
    : 'athletics';

/** The player's sound choices. Volumes go from 0 to 10. */
export interface SoundSettings {
  music: number;
  effects: number;
  musicOn: boolean;
  effectsOn: boolean;
}

export const DEFAULT_SOUND: SoundSettings = { music: 6, effects: 8, musicOn: true, effectsOn: true };
const KEY = 'm2p.platformer.sound';

/** Reads saved sound choices, field by field: anything missing or wrong takes its default. */
export function readSoundSettings(raw: unknown): SoundSettings {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof SoundSettings, unknown>>;
  const vol = (n: unknown, d: number) =>
    typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 10 ? n : d;
  return {
    music: vol(v.music, DEFAULT_SOUND.music),
    effects: vol(v.effects, DEFAULT_SOUND.effects),
    musicOn: typeof v.musicOn === 'boolean' ? v.musicOn : DEFAULT_SOUND.musicOn,
    effectsOn: typeof v.effectsOn === 'boolean' ? v.effectsOn : DEFAULT_SOUND.effectsOn,
  };
}

/** The volume a setting gives, 0 to 1 (a curve: each step sounds about as much louder as the last). */
export const loudness = (on: boolean, level: number): number => (on && level > 0 ? (level / 10) ** 2 : 0);

/** One part of an effect: a tone gliding from `f` to `to` Hz, or a burst of filtered noise. */
interface Part {
  /** Start, in seconds after the effect starts. */
  at?: number;
  dur: number;
  f: number;
  to?: number;
  wave?: OscillatorType | 'noise';
  vol?: number;
}

/** The effects, as tones and noise. */
export const RECIPES: Record<SfxId, Part[]> = {
  jump: [{ f: 320, to: 640, dur: 0.12, wave: 'square', vol: 0.18 }],
  doubleJump: [{ f: 480, to: 960, dur: 0.12, wave: 'square', vol: 0.18 }],
  coin: [
    { f: 988, dur: 0.06, wave: 'square', vol: 0.16 },
    { f: 1319, at: 0.06, dur: 0.16, wave: 'square', vol: 0.16 },
  ],
  coins: [523, 659, 784, 1047, 1319].map((f, i) => ({
    f,
    at: i * 0.05,
    dur: 0.12,
    wave: 'square' as const,
    vol: 0.14,
  })),
  box: [523, 659, 784, 1047].map((f, i) => ({
    f,
    at: i * 0.045,
    dur: 0.1,
    wave: 'triangle' as const,
    vol: 0.3,
  })),
  mine: [
    { f: 160, to: 60, dur: 0.18, wave: 'sine', vol: 0.5 },
    { f: 2000, dur: 0.04, wave: 'noise', vol: 0.25 },
  ],
  fireball: [
    { f: 900, to: 200, dur: 0.35, wave: 'noise', vol: 0.4 },
    { f: 220, to: 90, dur: 0.3, wave: 'sawtooth', vol: 0.12 },
  ],
  turbo: [{ f: 180, to: 900, dur: 0.45, wave: 'sawtooth', vol: 0.14 }],
  seeker: [
    { f: 700, to: 1400, dur: 0.15, wave: 'sine', vol: 0.25 },
    { f: 1400, to: 900, at: 0.15, dur: 0.2, wave: 'sine', vol: 0.25 },
  ],
  shield: [
    { f: 400, to: 1200, dur: 0.3, wave: 'triangle', vol: 0.3 },
    { f: 800, to: 2000, at: 0.05, dur: 0.3, wave: 'sine', vol: 0.15 },
  ],
  shieldBreak: [
    { f: 4000, to: 1500, dur: 0.25, wave: 'noise', vol: 0.35 },
    { f: 1200, to: 300, dur: 0.25, wave: 'triangle', vol: 0.25 },
  ],
  comet: [
    { f: 1200, to: 200, dur: 0.6, wave: 'sawtooth', vol: 0.12 },
    { f: 600, to: 150, dur: 0.6, wave: 'noise', vol: 0.3 },
  ],
  magnet: [
    { f: 300, to: 600, dur: 0.25, wave: 'sine', vol: 0.3 },
    { f: 600, to: 300, at: 0.2, dur: 0.25, wave: 'sine', vol: 0.2 },
  ],
  bolt: [
    { f: 3000, to: 200, dur: 0.3, wave: 'noise', vol: 0.45 },
    { f: 90, to: 40, dur: 0.4, wave: 'sawtooth', vol: 0.2 },
  ],
  swap: [
    { f: 900, to: 300, dur: 0.15, wave: 'triangle', vol: 0.3 },
    { f: 300, to: 900, at: 0.15, dur: 0.15, wave: 'triangle', vol: 0.3 },
  ],
  star: [523, 659, 784, 1047, 1319, 1568].map((f, i) => ({
    f,
    at: i * 0.05,
    dur: 0.12,
    wave: 'square' as const,
    vol: 0.14,
  })),
  rocket: [
    { f: 1500, to: 300, dur: 0.6, wave: 'noise', vol: 0.3 },
    { f: 80, to: 220, dur: 0.6, wave: 'sawtooth', vol: 0.15 },
  ],
  warning: [0, 1, 2, 3].map((i) => ({
    f: i % 2 ? 660 : 880,
    at: i * 0.16,
    dur: 0.15,
    wave: 'square' as const,
    vol: 0.14,
  })),
  powerUp: [392, 523, 659, 784, 1047].map((f, i) => ({
    f,
    at: i * 0.04,
    dur: 0.09,
    wave: 'square' as const,
    vol: 0.13,
  })),
  hit: [
    { f: 420, to: 90, dur: 0.28, wave: 'square', vol: 0.2 },
    { f: 1500, to: 400, dur: 0.18, wave: 'noise', vol: 0.3 },
  ],
  blast: [
    { f: 1200, to: 60, dur: 0.7, wave: 'noise', vol: 0.7 },
    { f: 90, to: 30, dur: 0.6, wave: 'sine', vol: 0.6 },
  ],
  spring: [
    { f: 180, to: 760, dur: 0.22, wave: 'sine', vol: 0.4 },
    { f: 760, to: 520, at: 0.22, dur: 0.12, wave: 'sine', vol: 0.25 },
  ],
  stomp: [{ f: 220, to: 70, dur: 0.12, wave: 'square', vol: 0.25 }],
  cannon: [
    { f: 600, to: 50, dur: 0.45, wave: 'noise', vol: 0.6 },
    { f: 110, to: 40, dur: 0.4, wave: 'sine', vol: 0.5 },
  ],
  pipe: [
    { f: 700, to: 180, dur: 0.3, wave: 'triangle', vol: 0.3 },
    { f: 180, to: 700, at: 0.32, dur: 0.22, wave: 'triangle', vol: 0.25 },
  ],
  crate: [
    { f: 1600, to: 600, dur: 0.12, wave: 'noise', vol: 0.45 },
    { f: 900, to: 300, at: 0.07, dur: 0.14, wave: 'noise', vol: 0.35 },
  ],
  fall: [{ f: 760, to: 140, dur: 0.6, wave: 'triangle', vol: 0.3 }],
  checkpoint: [
    { f: 784, dur: 0.12, wave: 'triangle', vol: 0.3 },
    { f: 1175, at: 0.1, dur: 0.3, wave: 'triangle', vol: 0.3 },
  ],
  finish: [523, 659, 784, 1047, 784, 1047].map((f, i) => ({
    f,
    at: [0, 0.12, 0.24, 0.36, 0.6, 0.72][i],
    dur: i === 5 ? 0.6 : 0.14,
    wave: 'square' as const,
    vol: 0.15,
  })),
  beep: [{ f: 523, dur: 0.16, wave: 'square', vol: 0.18 }],
  go: [{ f: 1047, dur: 0.4, wave: 'square', vol: 0.2 }],
  move: [{ f: 880, dur: 0.035, wave: 'triangle', vol: 0.12 }],
  select: [
    { f: 660, dur: 0.05, wave: 'triangle', vol: 0.2 },
    { f: 990, at: 0.05, dur: 0.07, wave: 'triangle', vol: 0.2 },
  ],
  back: [{ f: 520, to: 330, dur: 0.09, wave: 'triangle', vol: 0.2 }],
};

/** The game's sound: one for the page. */
export class GameAudio {
  /** Off on the test page (several players side by side would all play at once). */
  enabled = true;
  private settings: SoundSettings;
  private ctx: AudioContext | null = null;
  private musicBus: GainNode | null = null;
  private fxBus: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  /** The music asked for, and the one playing (with its own fade). */
  private wanted: MusicId | null = null;
  private playing: { id: MusicId; el: HTMLAudioElement; gain: GainNode } | null = null;
  /** When each effect last played (the same one twice in a moment plays once). */
  private lastPlayed = new Map<SfxId, number>();
  private installed = false;
  /** The browser refused to play the music (no touch, click or key yet): retried at the next one. */
  private refused = false;
  private readonly blockedFns = new Set<() => void>();

  /**
   * Whether the game cannot make sound yet although it should: the browser lets a page make sound
   * only after a touch, a click or a key (a gamepad does not count).
   */
  get blocked(): boolean {
    if (!this.enabled || typeof window === 'undefined') return false;
    const wantSound = (this.settings.musicOn && this.settings.music > 0) || (this.settings.effectsOn && this.settings.effects > 0);
    return wantSound && (!this.ctx || this.ctx.state !== 'running' || this.refused);
  }

  /** Called whenever `blocked` may have changed. */
  onBlocked(fn: () => void): void {
    this.blockedFns.add(fn);
  }

  private tellBlocked(): void {
    for (const fn of this.blockedFns) fn();
  }

  /** Lets the page make sound now (from a click: a button that turns the sound on). */
  unlockNow(): void {
    this.unlock();
  }

  constructor() {
    this.settings = DEFAULT_SOUND;
    try {
      this.settings = readSoundSettings(JSON.parse(globalThis.localStorage?.getItem(KEY) ?? 'null'));
    } catch {
      // Storage blocked or broken: the defaults.
    }
  }

  /** The current choices. */
  get current(): SoundSettings {
    return { ...this.settings };
  }

  /** Changes the choices, applies them at once and keeps them on the device. */
  set(next: SoundSettings): void {
    this.settings = readSoundSettings(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(this.settings));
    } catch {
      // Storage blocked: the choice lasts this visit.
    }
    this.applyVolumes();
    if (this.settings.musicOn && this.settings.music > 0) this.startWanted();
  }

  /**
   * Starts listening for the player's first touch (which lets the page make sound), pauses everything
   * while the page is hidden, and gives buttons their click.
   */
  install(): void {
    if (this.installed || !this.enabled || typeof window === 'undefined') return;
    this.installed = true;
    const unlock = () => this.unlock();
    for (const type of ['pointerdown', 'keydown', 'touchend'] as const)
      window.addEventListener(type, unlock, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) {
        void this.ctx.suspend();
        this.playing?.el.pause();
      } else {
        void this.ctx.resume();
        if (this.playing) this.playMusic(this.playing.el);
      }
    });
    // Buttons click (the race's on-screen buttons excepted: they are the controls).
    document.addEventListener(
      'click',
      (e) => {
        const b = (e.target as Element | null)?.closest?.('button');
        if (b && !b.closest('.touch')) this.play('select');
      },
      true,
    );
  }

  /** The first touch: the page may make sound from now on. */
  private unlock(): void {
    if (!this.enabled) return;
    if (!this.ctx) {
      const Ctx =
        globalThis.AudioContext ??
        (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.musicBus = this.ctx.createGain();
      this.fxBus = this.ctx.createGain();
      this.musicBus.connect(this.ctx.destination);
      this.fxBus.connect(this.ctx.destination);
      const n = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
      const data = n.getChannelData(0);
      let seed = 1;
      for (let i = 0; i < data.length; i++) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        data[i] = (seed / 0x7fffffff) * 2 - 1;
      }
      this.noise = n;
      this.applyVolumes();
    }
    if (this.ctx.state === 'suspended' && !document.hidden) void this.ctx.resume().then(() => this.tellBlocked(), () => {});
    // Music the browser refused earlier (it was started outside a touch, as when joining a room
    // straight from an invite link) is tried again now: it used to stay silent for the whole visit.
    if (this.playing?.el.paused && !document.hidden) this.playMusic(this.playing.el);
    this.startWanted();
    this.tellBlocked();
  }

  /** Plays a music element; a refusal (no touch yet) is remembered and retried at the next touch. */
  private playMusic(el: HTMLAudioElement): void {
    void el.play().then(
      () => {
        this.refused = false;
        this.tellBlocked();
      },
      (e: unknown) => {
        if ((e as { name?: string })?.name === 'NotAllowedError') {
          this.refused = true;
          this.tellBlocked();
        }
      },
    );
  }

  private applyVolumes(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.musicBus?.gain.setTargetAtTime(loudness(this.settings.musicOn, this.settings.music), t, 0.05);
    this.fxBus?.gain.setTargetAtTime(loudness(this.settings.effectsOn, this.settings.effects), t, 0.02);
  }

  /** Plays the music `id` (fading from the one playing), or none. Asking for the one playing does nothing. */
  music(id: MusicId | null): void {
    if (!this.enabled) return;
    this.wanted = id;
    this.startWanted();
  }

  private startWanted(): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus || this.playing?.id === this.wanted) return;
    if (this.wanted && (!this.settings.musicOn || this.settings.music === 0) && !this.playing) return;
    const t = ctx.currentTime;
    const old = this.playing;
    if (old) {
      old.gain.gain.setTargetAtTime(0, t, 0.25);
      setTimeout(() => {
        old.el.pause();
        old.el.removeAttribute('src');
        old.el.load();
        old.gain.disconnect();
      }, 1500);
    }
    this.playing = null;
    if (!this.wanted) return;
    const el = new Audio();
    el.src = new URL(`music/${this.wanted}.mp3`, document.baseURI).href;
    el.loop = true;
    el.preload = 'auto';
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.setTargetAtTime(1, t + 0.1, 0.3);
    ctx.createMediaElementSource(el).connect(gain);
    gain.connect(this.musicBus);
    this.playing = { id: this.wanted, el, gain };
    document.documentElement.dataset.music = this.wanted; // what the browser check reads
    // A missing file or a blocked play leaves the game silent, never broken.
    el.addEventListener('error', () => {});
    this.playMusic(el);
  }

  /** Plays the effect `id`, at `gain` (0 to 1) of the effects volume. */
  play(id: SfxId, gain = 1): void {
    const ctx = this.ctx;
    if (!this.enabled || !ctx || !this.fxBus || !this.noise || ctx.state !== 'running') return;
    if (!this.settings.effectsOn || this.settings.effects === 0) return;
    const now = performance.now();
    if (now - (this.lastPlayed.get(id) ?? -1e9) < 60) return;
    this.lastPlayed.set(id, now);
    document.documentElement.dataset.sfx = id; // the last effect, for the browser check
    const t0 = ctx.currentTime + 0.005;
    for (const p of RECIPES[id]) {
      const start = t0 + (p.at ?? 0);
      const end = start + p.dur;
      const env = ctx.createGain();
      const peak = (p.vol ?? 0.3) * gain;
      env.gain.setValueAtTime(0.0001, start);
      env.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), start + 0.008);
      env.gain.exponentialRampToValueAtTime(0.0001, end);
      env.connect(this.fxBus);
      let src: AudioScheduledSourceNode;
      if (p.wave === 'noise') {
        const n = ctx.createBufferSource();
        n.buffer = this.noise;
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.Q.value = 0.8;
        filter.frequency.setValueAtTime(p.f, start);
        if (p.to) filter.frequency.exponentialRampToValueAtTime(p.to, end);
        n.connect(filter).connect(env);
        src = n;
      } else {
        const o = ctx.createOscillator();
        o.type = p.wave ?? 'square';
        o.frequency.setValueAtTime(p.f, start);
        if (p.to) o.frequency.exponentialRampToValueAtTime(p.to, end);
        o.connect(env);
        src = o;
      }
      src.start(start);
      src.stop(end + 0.02);
      src.onended = () => env.disconnect();
    }
  }
}

/** The game's sound. */
export const audio = new GameAudio();
