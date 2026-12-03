// Mesh2Play — developed by Serot.Dev — MIT License
// The game screen shared by a race online and a time trial: the canvas, a sheet drawn over it
// (the vote, the results, the pause menu), a layer for full screens (choosing a runner, the room),
// the player's controls and the on-screen buttons.
import type { ActionInput } from '@mesh2play/client';
import { HZ } from '../rules/race';
import { Painter, VIEW_H, VIEW_W } from './render';
import { actionKey, controlsScreen, createControls, touchButtons, type Action } from './controls';
import { escape, navigable, toast, type NavOptions } from './ui';
import { t } from './i18n';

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
    this.painter = new Painter(canvas.getContext('2d')!);
    this.overlay = this.el.querySelector('.overlay')!;
    this.box = this.overlay.querySelector('.sheet')!;
    this.layer = this.el.querySelector('.layer')!;
    this.input = createControls(this.el, pad);
    if (touch) touchButtons(this.el, this.input);
    this.keyLabel = actionKey(this.input);
  }

  /** The control that uses an item, as shown on the item slots. */
  get actionKey(): string {
    return this.keyLabel;
  }

  /** What this player presses now (nothing while paused or while a screen is open over the race). */
  read(): number {
    return this.paused || this.layer.childElementCount > 0 ? 0 : this.input.read();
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
   * The pause menu (Escape, or Start on a gamepad): continue, the controls, or leave. In an online
   * race the others keep running: only this player's runner stops.
   */
  pause(leave: { label: string; run: () => void }): void {
    this.paused = true;
    const resume = () => {
      this.paused = false;
      this.sheet('');
    };
    const box = this.sheet(
      `<h3>${t('Paused', 'Pausa')}</h3>
       <div class="menu"><button class="main" data-go autofocus>${t('Continue', 'Continuar')}</button><button data-controls>${t('Controls', 'Controles')}</button><button data-leave>${leave.label}</button></div>`,
      { back: resume },
    );
    box.querySelector<HTMLButtonElement>('[data-go]')!.onclick = resume;
    box.querySelector<HTMLButtonElement>('[data-controls]')!.onclick = () =>
      this.controls(() => this.pause(leave));
    box.querySelector<HTMLButtonElement>('[data-leave]')!.onclick = () => {
      this.paused = false;
      leave.run();
    };
  }

  /**
   * Calls `open` when the player asks for the pause menu (Escape, or Start on a gamepad) during a
   * race; `when` says whether a pause makes sense now.
   */
  onPause(when: () => boolean, open: () => void): void {
    this.el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && when() && !this.sheetOpen) {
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
      if (start && !held && when() && !this.sheetOpen) open();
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
