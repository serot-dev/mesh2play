// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { hashState } from '@mesh2play/core';
import { DEFAULT_SOUND, GameAudio, MUSIC_IDS, RECIPES, loudness, musicFor, readSoundSettings } from '../src/app/audio';
import { RaceSounds, SFX_IDS, type SfxId } from '../src/app/sounds';
import { HZ, RaceSim } from '../src/rules/race';
import { autopilot } from '../src/rules/autopilot';
import { TRACKS } from '../src/tracks';
import { ATHLETICS } from '../src/tracks/athletics';
import { SPRINT } from '../src/tracks/sprint';
import { TrackSketch, type TrackData } from '../src/rules/track';

/** A flat strip with a pit in the middle: running right without jumping ends in it. */
function pit(): TrackData {
  const s = new TrackSketch(80, 12).fill(0, 10, 79, 11, '#');
  s.put(4, 9, 'S');
  s.put(70, 9, 'F');
  s.fill(25, 10, 40, 11, '.');
  return { id: 'pit', name: { en: 'Pit', es: 'Foso' }, rows: s.rows() };
}

describe('sound settings', () => {
  it('saved choices are read field by field; anything wrong takes its default', () => {
    expect(readSoundSettings(null)).toEqual(DEFAULT_SOUND);
    expect(readSoundSettings('loud')).toEqual(DEFAULT_SOUND);
    expect(readSoundSettings({ music: 3, effects: 0, musicOn: false, effectsOn: true })).toEqual({
      music: 3,
      effects: 0,
      musicOn: false,
      effectsOn: true,
    });
    expect(readSoundSettings({ music: 11, effects: -1, musicOn: 'yes', effectsOn: 0 })).toEqual(
      DEFAULT_SOUND,
    );
    expect(readSoundSettings({ music: 2.5 }).music).toBe(DEFAULT_SOUND.music);
  });

  it('a switched-off or zero volume is silent; louder steps are louder', () => {
    expect(loudness(false, 10)).toBe(0);
    expect(loudness(true, 0)).toBe(0);
    expect(loudness(true, 10)).toBe(1);
    for (let v = 1; v < 10; v++) expect(loudness(true, v + 1)).toBeGreaterThan(loudness(true, v));
  });

  it('every circuit has its own music and the menus another; a circuit without one uses the first', () => {
    for (const tr of TRACKS) expect(musicFor(tr.id)).toBe(tr.id);
    expect(new Set(TRACKS.map((tr) => musicFor(tr.id))).size).toBe(TRACKS.length);
    expect(musicFor(SPRINT.id)).toBe('athletics');
    expect(musicFor('menu')).toBe('athletics'); // "menu" is not a circuit
    expect(MUSIC_IDS).toContain('menu');
  });

  it('every effect has a recipe of short, audible parts', () => {
    expect(Object.keys(RECIPES).sort()).toEqual([...SFX_IDS].sort());
    for (const id of SFX_IDS)
      for (const p of RECIPES[id]) {
        expect(p.dur, id).toBeGreaterThan(0);
        expect((p.at ?? 0) + p.dur, id).toBeLessThanOrEqual(1.5);
        expect(p.f, id).toBeGreaterThan(20);
        expect(p.vol ?? 0.3, id).toBeLessThanOrEqual(1);
      }
  });
});

describe('race sounds', () => {
  /** A race run by the automatic runner, collecting every sound `me` hears. */
  const listen = (track = ATHLETICS, seconds = 40) => {
    const sim = new RaceSim({ track, players: [{ id: 'me', body: 'short' }], seed: 3 });
    const sounds = new RaceSounds();
    const heard: SfxId[] = [];
    for (let i = 0; i < seconds * HZ && sim.state.phase !== 'done'; i++) {
      sim.step({ me: autopilot(sim, 'me', { items: true }) });
      for (const e of sounds.update(sim, 'me')) heard.push(e.id);
    }
    return { sim, heard };
  };

  it('the countdown beeps three times and then says go, once each', () => {
    const { heard } = listen(ATHLETICS, 5);
    expect(heard.filter((id) => id === 'beep')).toHaveLength(2); // 3 is on screen when the race opens: 2, 1
    expect(heard.filter((id) => id === 'go')).toHaveLength(1);
    expect(heard.indexOf('go')).toBeGreaterThan(heard.lastIndexOf('beep'));
  });

  it('a race is heard: jumps, coins, boxes, items used, checkpoints and the finish', () => {
    const { heard } = listen(ATHLETICS, 200);
    for (const id of ['jump', 'coin', 'box', 'checkpoint', 'finish'] as const)
      expect(heard, id).toContain(id);
    expect(heard.filter((id) => id === 'finish')).toHaveLength(1);
  }, 30_000);

  it('the first frame only looks, and listening never changes the race', () => {
    const a = new RaceSim({ track: ATHLETICS, players: [{ id: 'me', body: 'tall' }], seed: 1 });
    const b = new RaceSim({ track: ATHLETICS, players: [{ id: 'me', body: 'tall' }], seed: 1 });
    const sounds = new RaceSounds();
    expect(sounds.update(a, 'me')).toEqual([]);
    for (let i = 0; i < 30 * HZ; i++) {
      a.step({ me: autopilot(a, 'me') });
      b.step({ me: autopilot(b, 'me') });
      sounds.update(a, 'me');
    }
    expect(hashState(a.state)).toBe(hashState(b.state));
  });

  it('a fall is heard as a fall, and a player not in the race hears only the countdown', () => {
    const sim = new RaceSim({ track: pit(), players: [{ id: 'me', body: 'short' }], seed: 1 });
    const sounds = new RaceSounds();
    const watcher = new RaceSounds();
    const heard: SfxId[] = [];
    const watched: SfxId[] = [];
    // Running right without ever jumping ends in the pit.
    for (let i = 0; i < 10 * HZ; i++) {
      sim.step({ me: 2 });
      heard.push(...sounds.update(sim, 'me').map((e) => e.id));
      watched.push(...watcher.update(sim, 'nobody').map((e) => e.id));
    }
    expect(heard).toContain('fall');
    expect(new Set(watched)).toEqual(new Set(['beep', 'go']));
  });

  it('the last call is heard: a warning when it starts, then a beep each of its last five seconds', () => {
    const sim = new RaceSim({
      track: ATHLETICS,
      players: [
        { id: 'a', body: 'short' },
        { id: 'b', body: 'tall' },
      ],
      seed: 2,
      grid: ['a'],
    });
    const sounds = new RaceSounds();
    const heard: SfxId[] = [];
    let closeStarted = -1;
    for (let i = 0; i < 260 * HZ && sim.state.phase !== 'done'; i++) {
      sim.step({ a: autopilot(sim, 'a'), b: 0 }); // b never moves: the last call comes for it
      const ids = sounds.update(sim, 'b').map((e) => e.id);
      if (sim.state.closeAt >= 0 && closeStarted < 0) closeStarted = heard.length;
      heard.push(...ids);
    }
    expect(sim.state.phase).toBe('done');
    const after = heard.slice(closeStarted);
    expect(after[0]).toBe('warning');
    expect(after.filter((id) => id === 'beep')).toHaveLength(5);
  }, 30_000);
});

describe('music the browser refused', () => {
  it('is tried again at the next touch, click or key, instead of staying silent for the whole visit', async () => {
    // Found on the published demo: joining a room straight from an invite link, the music never
    // played. It was started outside a touch, the browser refused it, and nothing tried again.
    let plays = 0;
    const node = () => ({ connect: (n: unknown) => n, disconnect() {}, gain: { setValueAtTime() {}, setTargetAtTime() {} } });
    class FakeCtx {
      state = 'running';
      currentTime = 0;
      sampleRate = 8000;
      destination = {};
      createGain = node;
      createMediaElementSource = node;
      createBuffer = () => ({ getChannelData: () => new Float32Array(8000) });
      resume = async () => {};
    }
    class FakeAudio {
      paused = true;
      src = '';
      loop = false;
      preload = '';
      addEventListener() {}
      async play() {
        plays++;
        if (plays === 1) throw Object.assign(new Error('no touch yet'), { name: 'NotAllowedError' });
        this.paused = false;
      }
      pause() {}
      removeAttribute() {}
      load() {}
    }
    const g = globalThis as Record<string, unknown>;
    const saved = { window: g.window, document: g.document, AudioContext: g.AudioContext, Audio: g.Audio };
    Object.assign(g, {
      window: g,
      document: { hidden: false, baseURI: 'http://game/', documentElement: { dataset: {} } },
      AudioContext: FakeCtx,
      Audio: FakeAudio,
    });
    try {
      const a = new GameAudio();
      a.music('menu');
      a.unlockNow(); // a touch that came too early for the music (it was started outside it)
      await new Promise((r) => setTimeout(r, 0));
      expect(plays).toBe(1);
      expect(a.blocked).toBe(true);
      a.unlockNow(); // the next touch
      await new Promise((r) => setTimeout(r, 0));
      expect(plays).toBe(2);
      expect(a.blocked).toBe(false);
    } finally {
      Object.assign(g, saved);
    }
  });
});
