// Mesh2Play — developed by Serot.Dev — MIT License
// Time trial: you alone against the clock. Choose a runner, then a circuit (with your best time on
// it), race, and go again. Everything runs on this device, with no hub and no network; there are
// no coins to win and no ranking.
import { HZ, RaceSim, raceTime } from '../rules/race';
import type { Loadout } from '../rules/room';
import type { BodyId } from '../rules/bodies';
import { TRACKS, trackById } from '../tracks';
import { paletteColor, type Look } from './render';
import { drawMinimap } from './minimap';
import { selectScreen } from './select';
import { Stage, TICK_MS } from './stage';
import { escape, navigable, screen } from './ui';
import { lang, seconds, t } from './i18n';
import { audio, musicFor } from './audio';
import { RaceSounds } from './sounds';
import { placeBadge } from './shop';

export interface TrialOptions {
  name: string;
  look: Loadout;
  touch: boolean;
  /** The runner or its colour was changed. */
  onLook: (look: Loadout) => void;
  onLeave: () => void;
  /** The colours this player has for a body (bought and earned ones included). */
  palettes?: (body: BodyId) => number[];
  /** The best place this player has reached per body and circuit (for the medals on the circuit cards). */
  podium?: () => Partial<Record<BodyId, Record<string, number>>>;
}

/** Best times kept on this device (the time trial has no ranking). */
const BEST_KEY = 'm2p.platformer.trial';
function loadBest(): Record<string, number> {
  try {
    const v = JSON.parse(localStorage.getItem(BEST_KEY) ?? '{}') as Record<string, unknown>;
    return Object.fromEntries(
      Object.entries(v).filter(([k, n]) => trackById(k) && Number.isSafeInteger(n) && (n as number) > 0),
    ) as Record<string, number>;
  } catch {
    return {};
  }
}

export class TrialView {
  readonly el: HTMLElement;
  private readonly stage: Stage;
  private readonly looks = new Map<string, Look>();
  private look: Loadout;
  private race: {
    sim: RaceSim;
    startedAt: number;
    ticks: number;
    prev: Map<string, { x: number; y: number }>;
    shown: boolean;
  } | null = null;
  private readonly best = loadBest();
  private gone = false;
  private preview: { body: Loadout['body']; sim: RaceSim } | null = null;
  private readonly sounds = new RaceSounds();

  constructor(private readonly o: TrialOptions) {
    this.look = o.look;
    this.stage = new Stage('any', o.touch);
    this.el = document.createElement('section');
    this.el.className = 'player';
    this.el.appendChild(this.stage.el);
    this.stage.onPause(
      () => !!this.race && !this.race.shown && !this.stage.layer.childElementCount,
      () => this.stage.pause({ label: t('Leave the race', 'Abandonar carrera'), run: () => this.circuits() }),
    );
    this.chooseRunner();
  }

  private chooseRunner(): void {
    this.race = null;
    audio.music('menu');
    this.stage.sheet('');
    selectScreen(this.stage.layer, {
      look: this.look,
      palettes: this.o.palettes,
      confirm: t('Continue', 'Continuar'),
      back: () => this.leave(),
      done: (look) => {
        this.look = look;
        this.o.onLook(look);
        this.circuits();
      },
    });
  }

  /** The circuit picker: a card per circuit with its miniature and your best time on it. */
  private circuits(last?: string): void {
    this.race = null;
    audio.music('menu');
    this.stage.sheet('');
    const el = screen(
      this.stage.layer,
      `<h2>${t('Choose a circuit', 'Elige circuito')}</h2>
       <div class="vote big">${TRACKS.map(
         (tr) =>
           `<button data-track="${tr.id}"${tr.id === (last ?? TRACKS[0]!.id) ? ' autofocus' : ''}><canvas width="240" height="80"></canvas><b>${escape(tr.name[lang])}</b><small>${this.best[tr.id] ? `${t('Best', 'Récord')}: ${seconds(this.best[tr.id]!, HZ)}` : t('No time yet', 'Sin tiempo aún')}</small>${placeBadge(this.o.podium?.()[this.look.body]?.[tr.id], this.look.body)}</button>`,
       ).join('')}</div>
       <div class="row bottom"><button data-back>${t('Change runner', 'Cambiar corredor')}</button><button data-menu>${t('Menu', 'Menú')}</button></div>`,
    );
    for (const b of el.querySelectorAll<HTMLButtonElement>('button[data-track]')) {
      drawMinimap(b.querySelector('canvas')!, trackById(b.dataset.track!)!);
      b.onclick = () => this.start(b.dataset.track!);
    }
    el.querySelector<HTMLButtonElement>('[data-back]')!.onclick = () => this.chooseRunner();
    el.querySelector<HTMLButtonElement>('[data-menu]')!.onclick = () => this.leave();
    navigable(el, { back: () => this.chooseRunner() });
  }

  private start(id: string): void {
    const track = trackById(id)!;
    this.stage.layer.innerHTML = '';
    this.stage.sheet('');
    this.stage.painter.reset();
    this.sounds.reset();
    audio.music(musicFor(id));
    this.looks.set('me', { name: this.o.name, color: paletteColor(this.look.body, this.look.palette) });
    this.race = {
      sim: new RaceSim({ track, players: [{ id: 'me', body: this.look.body }], seed: Date.now() }),
      startedAt: performance.now(),
      ticks: 0,
      prev: new Map(),
      shown: false,
    };
    this.stage.el.focus();
  }

  frame(now: number): void {
    if (this.gone) return;
    const race = this.race;
    if (!race) {
      // Behind the menus: the runner on the starting line of the first circuit.
      if (this.preview?.body !== this.look.body)
        this.preview = {
          body: this.look.body,
          sim: new RaceSim({ track: TRACKS[0]!, players: [{ id: 'me', body: this.look.body }], seed: 0 }),
        };
      this.looks.set('me', { name: this.o.name, color: paletteColor(this.look.body, this.look.palette) });
      this.stage.painter.draw({
        sim: this.preview.sim,
        me: 'me',
        looks: this.looks,
        prev: new Map(),
        alpha: 1,
        settled: null,
        preview: true,
      });
      return;
    }
    const { sim } = race;
    const due = Math.floor((now - race.startedAt) / TICK_MS);
    if (due - race.ticks > 10) race.startedAt = now - race.ticks * TICK_MS;
    let steps = 0;
    while (race.ticks < due && steps++ < 4 && sim.state.phase !== 'done') {
      const r = sim.state.runners.me!;
      race.prev = new Map([['me', { x: r.x, y: r.y }]]);
      sim.step({ me: race.shown ? 0 : this.stage.read() });
      race.ticks++;
    }
    for (const e of this.sounds.update(sim, 'me')) audio.play(e.id, e.gain);
    const alpha = Math.min(1, (now - race.startedAt) / TICK_MS - race.ticks + 1);
    this.stage.painter.draw({
      sim,
      me: 'me',
      looks: this.looks,
      prev: race.prev,
      alpha,
      settled: null,
      actionKey: this.stage.actionKey,
      preview: race.shown, // finished: the picture alone behind the result
    });
    // Alone, the race ends at the finish line: no need to wait for anyone.
    const time = raceTime(sim.state, 'me');
    if (time >= 0 && !race.shown) {
      race.shown = true;
      const id = sim.track.data.id;
      const record = !this.best[id] || time < this.best[id]!;
      if (record) {
        this.best[id] = time;
        try {
          localStorage.setItem(BEST_KEY, JSON.stringify(this.best));
        } catch {
          // Storage blocked: the record lasts this visit.
        }
      }
      setTimeout(() => {
        if (this.race !== race) return;
        const box = this.stage.sheet(
          `<h3>${seconds(time, HZ)}${record ? ` · ${t('new record!', '¡nuevo récord!')}` : ''}</h3>
           <div class="menu"><button data-again class="main" autofocus>${t('Again', 'Otra vez')}</button><button data-other>${t('Another circuit', 'Otro circuito')}</button><button data-menu>${t('Menu', 'Menú')}</button></div>`,
          { back: () => this.circuits(id) },
        );
        box.querySelector<HTMLButtonElement>('[data-again]')!.onclick = () => this.start(id);
        box.querySelector<HTMLButtonElement>('[data-other]')!.onclick = () => this.circuits(id);
        box.querySelector<HTMLButtonElement>('[data-menu]')!.onclick = () => this.leave();
      }, 1200);
    }
  }

  leave(): void {
    if (this.gone) return;
    this.gone = true;
    this.race = null;
    this.stage.destroy();
    this.el.remove();
    this.o.onLeave();
  }
}
