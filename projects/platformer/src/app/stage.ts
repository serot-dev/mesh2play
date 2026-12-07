// Mesh2Play — developed by Serot.Dev — MIT License
// The game screen shared by a room and a time trial: the canvas, a sheet drawn over it
// (the vote, the results, the pause menu), a layer for full screens (choosing a runner, the room),
// the player's controls and the on-screen buttons.
//
// The stage fills whatever space it has, of any shape. Behind menus the picture covers it all; in a
// race the picture keeps its 16:9 shape whole (everyone sees the same amount of the circuit), and the
// on-screen buttons go where they hide nothing: under the picture on a phone held upright, beside it
// when there is room, over its bottom corners otherwise.
import type { ActionInput } from '@mesh2play/client';
import { HZ } from '../rules/race';
import { Painter, VIEW_H, VIEW_W } from './render';
import { stageLayout } from './layout';
import { actionKey, controlsScreen, createControls, touchButtons, type Action } from './controls';
import { escape, navigable, toast, type NavOptions } from './ui';
import { t } from './i18n';
import { soundScreen } from './sound-screen';
import { settingsOpen } from './settings';

/** Ticks of the simulation per millisecond of the page's clock. */
export const TICK_MS = 1000 / HZ;

export class Stage {
  readonly el: HTMLElement;
  readonly painter: Painter;
  readonly input: ActionInput<Action>;
  /** Full screens over the race picture (choosing a runner, the room). */
  readonly layer: HTMLElement;
  /** While paused, this player's runner gets no input (an online race goes on). */
  paused = false;
  private readonly overlay: HTMLElement;
  private readonly box: HTMLElement;
  private keyLabel = '';
  private alive = true;
  private readonly canvas: HTMLCanvasElement;
  private readonly touch: boolean;
  /** The last layout, to redo it only when the space or the mode changes. */
  private laid = '';

  /**
   * @param pad which gamepad is this player's (several players on one test page), or 'any'.
   * @param touch whether to show the on-screen buttons.
   */
  constructor(pad: number | 'any', touch: boolean) {
    this.el = document.createElement('div');
    this.el.className = 'stage';
    this.el.tabIndex = 0; // keys go to the screen you clicked: several players can share one keyboard
    this.el.innerHTML = `<canvas width="${VIEW_W}" height="${VIEW_H}"></canvas><div class="overlay" hidden><div class="sheet"></div></div><div class="layer"></div>`;
    const canvas = this.el.querySelector('canvas')!;
    canvas.addEventListener('pointerdown', () => this.el.focus());
    this.canvas = canvas;
    this.touch = touch;
    this.painter = new Painter(canvas.getContext('2d')!);
    this.overlay = this.el.querySelector('.overlay')!;
    this.box = this.overlay.querySelector('.sheet')!;
    this.layer = this.el.querySelector('.layer')!;
    this.input = createControls(this.el, pad);
    if (touch) touchButtons(this.el, this.input);
    this.keyLabel = actionKey(this.input);
    const watch = () => {
      if (!this.alive) return;
      this.layout();
      requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
  }

  /** Whether a full screen or a sheet is over the race (then the picture is only a background). */
  private get menuOpen(): boolean {
    return this.layer.childElementCount > 0 || !this.overlay.hidden;
  }

  /** Places the picture and the on-screen buttons for the stage's size and what is showing. */
  private layout(): void {
    const W = this.el.clientWidth;
    const H = this.el.clientHeight;
    const menu = this.menuOpen;
    const key = `${W}x${H}:${menu}`;
    if (key === this.laid || !W || !H) return;
    this.laid = key;
    const r = stageLayout(W, H, menu, this.touch);
    Object.assign(this.canvas.style, {
      left: `${r.x}px`,
      top: `${r.y}px`,
      width: `${r.w}px`,
      height: `${r.h}px`,
    });
    this.el.dataset.touch = r.touch;
    this.el.classList.toggle('menu', menu);
    this.el.style.setProperty('--pic-top', `${r.y}px`);
    this.el.style.setProperty('--pic-bottom', `${r.y + r.h}px`);
    this.el.style.setProperty('--pic-left', `${r.x}px`);
    this.el.style.setProperty('--pic-right', `${r.x + r.w}px`);
    this.el.style.setProperty('--side', `${r.x}px`);
    this.painter.hudScale = r.hud;
  }

  /** The control that uses an item, as shown on the item slots. */
  get actionKey(): string {
    return this.keyLabel;
  }

  /** What this player presses now (nothing while paused or while a screen is open over the race). */
  read(): number {
    return this.paused || this.layer.childElementCount > 0 || settingsOpen() ? 0 : this.input.read();
  }

  /**
   * Shows `html` over the canvas (built by the caller from escaped text), or hides the sheet when
   * empty. With `nav`, its buttons are reached with the arrow keys and a gamepad.
   */
  sheet(html: string, nav?: NavOptions): HTMLElement {
    this.overlay.hidden = !html;
    this.box.innerHTML = html;
    if (html && nav) navigable(this.box, nav);
    if (!html) this.el.focus({ preventScroll: true });
    return this.box;
  }

  /** A plain message over the canvas (empty hides it). */
  message(text: string): void {
    this.sheet(text ? `<p>${escape(text)}</p>` : '');
  }

  /** A short note over the race for a few seconds ("Teo left the race"). */
  toast(text: string): void {
    toast(this.el, text);
  }

  /** Whether a sheet is showing. */
  get sheetOpen(): boolean {
    return !this.overlay.hidden;
  }

  /** Opens the controls screen over the canvas; `onClose` runs when it is closed. */
  controls(onClose: () => void = () => this.el.focus()): void {
    controlsScreen(this.el, this.input, () => {
      this.keyLabel = actionKey(this.input);
      onClose();
    });
  }

  /**
   * The pause menu (Escape, or Start on a gamepad): continue, the controls, the sound, or leave. In an online
   * race the others keep running: only this player's runner stops.
   */
  pause(leave: { label: string; run: () => void }): void {
    this.paused = true;
    const resume = () => {
      this.paused = false;
      this.resume = null;
      this.sheet('');
    };
    this.resume = resume;
    const box = this.sheet(
      `<h3>${t('Paused', 'Pausa')}</h3>
       <div class="menu"><button class="main" data-go autofocus>${t('Continue', 'Continuar')}</button><button data-controls>${t('Controls', 'Controles')}</button><button data-sound>${t('Sound', 'Sonido')}</button><button data-leave>${leave.label}</button></div>`,
      { back: resume },
    );
    box.querySelector<HTMLButtonElement>('[data-go]')!.onclick = resume;
    box.querySelector<HTMLButtonElement>('[data-controls]')!.onclick = () => {
      this.resume = null;
      this.controls(() => this.pause(leave));
    };
    box.querySelector<HTMLButtonElement>('[data-sound]')!.onclick = () => {
      this.resume = null;
      this.sheet('');
      this.paused = true;
      soundScreen(this.el, () => this.pause(leave));
    };
    box.querySelector<HTMLButtonElement>('[data-leave]')!.onclick = () => {
      this.paused = false;
      this.resume = null;
      leave.run();
    };
  }

  /** Closes the pause menu, while it is the screen showing (Start again, on a gamepad). */
  private resume: (() => void) | null = null;

  /**
   * A screen of its own is open over the race (the controls, the sound, the settings): Start does
   * not open the pause menu over it. It used to, and the cursor went to the menu behind it.
   */
  private get subScreen(): boolean {
    return !!this.el.querySelector(':scope > .sheet') || settingsOpen();
  }

  /**
   * Calls `open` when the player asks for the pause menu (Escape, or Start on a gamepad) during a
   * race; `when` says whether a pause makes sense now.
   */
  onPause(when: () => boolean, open: () => void): void {
    this.el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && when() && !this.sheetOpen && !this.subScreen) {
        // This Escape opens the menu; it must not also reach the menu's own "back" and close it.
        e.preventDefault();
        e.stopPropagation();
        open();
      }
    });
    let held = false;
    const poll = () => {
      if (!this.alive) return;
      const pad = [...(navigator.getGamepads?.() ?? [])].find((p) => p && p.connected);
      const start = !!pad?.buttons[9]?.pressed;
      if (start && !held && !this.subScreen) {
        // Start opens the pause menu, and closes it again (as on a console).
        if (this.resume && this.sheetOpen && this.box.querySelector('[data-go]')) this.resume();
        else if (when() && !this.sheetOpen) open();
      }
      held = start;
      requestAnimationFrame(poll);
    };
    requestAnimationFrame(poll);
  }

  destroy(): void {
    this.alive = false;
    this.input.destroy();
    this.el.remove();
  }
}
