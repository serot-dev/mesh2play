// Mesh2Play — developed by Serot.Dev — MIT License
import { keysToDir, vectorToDir } from './directions';

/** Direction state produced by the controls. */
export interface DirectionState {
  /** SCREEN direction 0–7, or −1 when not moving. */
  dir: number;
  /** `true` when running is requested (stick pushed far, or Shift). */
  run: boolean;
}

/** Options for `VirtualJoystick`. */
export interface JoystickOptions {
  /** Stick radius in pixels (default 60). */
  radius?: number;
  /** Dead zone 0–1 (default 0.2). */
  deadzone?: number;
  /** Fraction of the radius from which the player runs (default 0.75). */
  runThreshold?: number;
  /** CSS class to customise the look. */
  className?: string;
}

/**
 * Touch (and mouse) virtual joystick. It appears where you put your finger
 * inside the given zone, as in mobile ARPGs.
 *
 * @example
 * ```ts
 * const stick = new VirtualJoystick(document.getElementById('left-zone')!);
 * stick.onChange(({ dir, run }) => net.send({ t: 'input', dir: screenDirToIsoDir(dir), run }));
 * ```
 */
export class VirtualJoystick {
  private base: HTMLDivElement;
  private knob: HTMLDivElement;
  private pointer: number | null = null;
  private ox = 0;
  private oy = 0;
  private fns: ((s: DirectionState) => void)[] = [];
  private last: DirectionState = { dir: -1, run: false };
  private o: Required<JoystickOptions>;

  constructor(private zone: HTMLElement, opts: JoystickOptions = {}) {
    this.o = { radius: 60, deadzone: 0.2, runThreshold: 0.75, className: 'm2p-joystick', ...opts };
    zone.style.touchAction = 'none';
    this.base = document.createElement('div');
    this.knob = document.createElement('div');
    this.base.className = this.o.className;
    this.knob.className = `${this.o.className}-knob`;
    const r = this.o.radius;
    Object.assign(this.base.style, {
      position: 'absolute', width: `${r * 2}px`, height: `${r * 2}px`, borderRadius: '50%',
      background: 'rgba(255,255,255,.08)', border: '2px solid rgba(255,255,255,.25)', display: 'none',
      transform: 'translate(-50%,-50%)', pointerEvents: 'none',
    });
    Object.assign(this.knob.style, {
      position: 'absolute', left: '50%', top: '50%', width: `${r}px`, height: `${r}px`, borderRadius: '50%',
      background: 'rgba(255,255,255,.3)', transform: 'translate(-50%,-50%)',
    });
    this.base.setAttribute('aria-hidden', 'true'); // a drawing that follows the finger: nothing for a screen reader
    this.base.appendChild(this.knob);
    zone.appendChild(this.base);
    zone.addEventListener('pointerdown', this.down);
    window.addEventListener('pointermove', this.move);
    window.addEventListener('pointerup', this.up);
    window.addEventListener('pointercancel', this.up);
    // Switching app or tab mid-drag may never deliver the pointerup: the player kept walking.
    window.addEventListener('blur', this.release);
  }

  private release = () => {
    if (this.pointer === null) return;
    this.up({ pointerId: this.pointer } as PointerEvent);
  };

  private down = (e: PointerEvent) => {
    if (this.pointer !== null) return;
    this.pointer = e.pointerId;
    const rect = this.zone.getBoundingClientRect();
    this.ox = e.clientX;
    this.oy = e.clientY;
    Object.assign(this.base.style, { display: 'block', left: `${e.clientX - rect.left}px`, top: `${e.clientY - rect.top}px` });
    e.preventDefault();
  };

  private move = (e: PointerEvent) => {
    if (e.pointerId !== this.pointer) return;
    const r = this.o.radius;
    let dx = e.clientX - this.ox, dy = e.clientY - this.oy;
    const len = Math.hypot(dx, dy);
    if (len > r) {
      dx = (dx / len) * r;
      dy = (dy / len) * r;
    }
    this.knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    this.emit({ dir: vectorToDir(dx, dy, r * this.o.deadzone), run: len >= r * this.o.runThreshold });
  };

  private up = (e: PointerEvent) => {
    if (e.pointerId !== this.pointer) return;
    this.pointer = null;
    this.base.style.display = 'none';
    this.knob.style.transform = 'translate(-50%,-50%)';
    this.emit({ dir: -1, run: false });
  };

  private emit(s: DirectionState) {
    if (s.dir === this.last.dir && s.run === this.last.run) return; // changes only
    this.last = s;
    for (const fn of this.fns) fn(s);
  }

  /** Called when direction or running changes. */
  onChange(fn: (s: DirectionState) => void): () => void {
    this.fns.push(fn);
    return () => (this.fns = this.fns.filter((f) => f !== fn));
  }

  /** Current state. */
  get state(): DirectionState {
    return this.last;
  }

  /** Removes the joystick and its listeners. */
  destroy(): void {
    this.zone.removeEventListener('pointerdown', this.down);
    window.removeEventListener('pointermove', this.move);
    window.removeEventListener('pointerup', this.up);
    window.removeEventListener('pointercancel', this.up);
    window.removeEventListener('blur', this.release);
    this.base.remove();
  }
}

/**
 * Keyboard: WASD/arrows to move and Shift to run.
 * Ignores keys while typing in a text field (chat).
 */
export class KeyboardDirection {
  private pressed = new Set<string>();
  private fns: ((s: DirectionState) => void)[] = [];
  private last: DirectionState = { dir: -1, run: false };

  constructor(private target: Window | HTMLElement = window) {
    target.addEventListener('keydown', this.onKey as EventListener);
    target.addEventListener('keyup', this.onKey as EventListener);
    window.addEventListener('blur', this.clear);
  }

  private onKey = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement | null;
    // (One that comes up is let go of wherever it is: the chat may have opened meanwhile.)
    if (e.type === 'keyup') this.pressed.delete(e.code);
    else if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
    else this.pressed.add(e.code);
    this.update();
  };

  private clear = () => {
    this.pressed.clear();
    this.update();
  };

  private update() {
    const s = { dir: keysToDir(this.pressed), run: this.pressed.has('ShiftLeft') || this.pressed.has('ShiftRight') };
    if (s.dir === this.last.dir && s.run === this.last.run) return;
    this.last = s;
    for (const fn of this.fns) fn(s);
  }

  onChange(fn: (s: DirectionState) => void): () => void {
    this.fns.push(fn);
    return () => (this.fns = this.fns.filter((f) => f !== fn));
  }

  destroy(): void {
    this.target.removeEventListener('keydown', this.onKey as EventListener);
    this.target.removeEventListener('keyup', this.onKey as EventListener);
    window.removeEventListener('blur', this.clear);
  }
}
