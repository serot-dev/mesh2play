// Mesh2Play — developed by Serot.Dev — MIT License
import { webStorage } from '../session/game';

/**
 * Where each action comes from. `keys` are `KeyboardEvent.code` values (`'KeyA'`, `'Space'`,
 * `'ArrowLeft'`), so they mean the same physical key on every keyboard layout. `pad` are gamepad
 * controls in the standard layout: `'b0'` is button 0 (the bottom face button), `'a0-'` / `'a0+'`
 * is axis 0 (left stick, horizontal) pushed left / right, `'a1-'` / `'a1+'` up / down.
 */
export interface ActionBindings<A extends string> {
  keys: Record<A, string[]>;
  pad: Record<A, string[]>;
}

/** The storage `ActionInput` saves the player's bindings to (`localStorage` fits). */
export interface BindingStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Options for `ActionInput`. */
export interface ActionInputOptions<A extends string> {
  /** Default bindings. Actions left out have none until the player sets them. */
  bindings?: { keys?: Partial<Record<A, string[]>>; pad?: Partial<Record<A, string[]>> };
  /** Where key presses are listened to (default `window`). A canvas with `tabindex` scopes them to it. */
  target?: EventTarget;
  /** Where the player's bindings are saved (default `localStorage` when there is one; `null` = nowhere). */
  storage?: BindingStore | null;
  /** Storage key (default `'m2p.controls'`). Use one per game. */
  storageKey?: string;
  /** Which gamepad to read: its index, or `'any'` (default) for all of them together. */
  pad?: number | 'any';
  /** How far a stick must be pushed to count, 0–1 (default 0.5). */
  deadzone?: number;
  /** Reads the gamepads (default `navigator.getGamepads()`). For tests and custom devices. */
  gamepads?: () => readonly (GamepadLike | null)[];
}

/** The part of a browser `Gamepad` that `ActionInput` reads. */
export interface GamepadLike {
  index: number;
  connected: boolean;
  buttons: readonly { pressed: boolean }[];
  axes: readonly number[];
}

const PAD = /^(?:b(\d{1,2})|a(\d)([+-]))$/;

/**
 * Game controls by action, not by key: keyboard, gamepad and on-screen touch buttons feed the same
 * named actions (`'left'`, `'jump'`…), and `read()` gives them as one bitmask per tick, the shape a
 * rollback game sends over the network. The player can change which key or button does what, and
 * the choice is saved.
 *
 * Gamepads need no library: the browser finds pads paired over Bluetooth or plugged in by USB, but
 * only shows them to the page after a button is pressed on one (a privacy rule), so ask the player
 * to press a button. Keys go to the page's own controls first: typing in a text field, or Enter and
 * Space on a focused button (a menu over the game), are left to them. Everything held is released
 * when the window loses focus, so no key stays stuck down.
 *
 * @example
 * ```ts
 * const input = new ActionInput(['left', 'right', 'jump'] as const, {
 *   bindings: {
 *     keys: { left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], jump: ['Space', 'ArrowUp'] },
 *     pad: { left: ['a0-', 'b14'], right: ['a0+', 'b15'], jump: ['b0'] },
 *   },
 * });
 * input.touch(document.querySelector<HTMLElement>('#jump')!, 'jump'); // an on-screen button
 * loop(() => play.tick(input.read())); // bit 0 = left, bit 1 = right, bit 2 = jump
 * ```
 */
export class ActionInput<A extends string> {
  private readonly defaults: ActionBindings<A>;
  private current: ActionBindings<A>;
  private readonly keysDown = new Set<string>();
  /** Action → the sources holding it (a touch pointer, `press()`), so one release never frees another. */
  private readonly held = new Map<A, Set<string>>();
  private readonly target: EventTarget | undefined;
  private readonly store: BindingStore | null;
  private readonly key: string;
  private readonly cleanups: (() => void)[] = [];
  private padSeen = false;

  constructor(
    readonly actions: readonly A[],
    private readonly o: ActionInputOptions<A> = {},
  ) {
    if (actions.length === 0 || actions.length > 31) throw new RangeError('ActionInput: 1 to 31 actions');
    if (new Set(actions).size !== actions.length) throw new Error('ActionInput: actions must be unique');
    const empty = () => Object.fromEntries(actions.map((a) => [a, [] as string[]])) as Record<A, string[]>;
    this.defaults = { keys: empty(), pad: empty() };
    for (const a of actions) {
      this.defaults.keys[a] = [...(o.bindings?.keys?.[a] ?? [])];
      this.defaults.pad[a] = (o.bindings?.pad?.[a] ?? []).filter((c) => PAD.test(c));
    }
    this.current = structuredClone(this.defaults);
    this.store =
      o.storage !== undefined
        ? o.storage
        : (webStorage() ?? null);
    this.key = o.storageKey ?? 'm2p.controls';
    this.load();
    this.target = o.target ?? (globalThis as { window?: EventTarget }).window;
    if (this.target) {
      this.listen(this.target, 'keydown', this.onKey);
      this.listen(this.target, 'keyup', this.onKey);
      this.listen(this.target, 'blur', this.releaseAll);
    }
    const win = (globalThis as { window?: EventTarget }).window;
    // Switching app or tab may never deliver the key-up: without this the player kept running.
    if (win && win !== this.target) this.listen(win, 'blur', this.releaseAll);
  }

  /** The bit of an action in `read()`: `1 << index`. */
  bit(action: A): number {
    const i = this.actions.indexOf(action);
    if (i < 0) throw new Error(`ActionInput: unknown action ${action}`);
    return 1 << i;
  }

  /** Every action held right now, as a bitmask (bit i = `actions[i]`). Call it once per tick. */
  read(): number {
    let bits = 0;
    for (const a of this.actions) if (this.isDown(a)) bits |= this.bit(a);
    return bits;
  }

  /** Whether an action is held by any of its keys, pad controls, touch buttons or `press()`. */
  isDown(action: A): boolean {
    if ((this.held.get(action)?.size ?? 0) > 0) return true;
    if (this.current.keys[action]?.some((k) => this.keysDown.has(k))) return true;
    return this.current.pad[action]?.some((c) => this.padHas(c)) ?? false;
  }

  /** Holds an action from code (an on-screen button of your own, a replay). `source` tells holders apart. */
  press(action: A, source = 'api'): void {
    const s = this.held.get(action) ?? new Set<string>();
    s.add(source);
    this.held.set(action, s);
  }

  /** Lets go of an action held by `press()` with the same `source`. */
  release(action: A, source = 'api'): void {
    this.held.get(action)?.delete(source);
  }

  /**
   * Makes an element an on-screen button for an action: held while a finger (or the mouse) is down
   * on it, several fingers at once on different buttons. Returns a function that unbinds it.
   */
  touch(el: HTMLElement, action: A): () => void {
    this.bit(action); // unknown action: throw now, not on the first touch
    const id = (e: Event) => `touch:${(e as PointerEvent).pointerId ?? 0}`;
    const down = (e: Event) => {
      e.preventDefault();
      (el as Partial<HTMLElement>).setPointerCapture?.((e as PointerEvent).pointerId);
      this.press(action, id(e));
    };
    const up = (e: Event) => this.release(action, id(e));
    if (el.style) el.style.touchAction = 'none';
    const offs = [
      this.listen(el, 'pointerdown', down),
      this.listen(el, 'pointerup', up),
      this.listen(el, 'pointercancel', up),
      this.listen(el, 'lostpointercapture', up),
    ];
    return () => offs.forEach((off) => off());
  }

  /** The bindings in use (a copy): show them on a controls screen. */
  get bindings(): ActionBindings<A> {
    return structuredClone(this.current);
  }

  /** Replaces what triggers an action on one device, and saves it. A key moved here leaves any other action. */
  bind(action: A, device: 'keys' | 'pad', codes: string[]): void {
    this.bit(action);
    const clean = [
      ...new Set(
        device === 'pad'
          ? codes.filter((c) => PAD.test(c))
          : codes.filter((c) => typeof c === 'string' && c.length > 0 && c.length <= 32),
      ),
    ];
    // One key, one action: pressing Space must not both jump and use an item because of a rebind.
    for (const a of this.actions)
      if (a !== action) this.current[device][a] = this.current[device][a].filter((c) => !clean.includes(c));
    this.current[device][action] = clean;
    this.save();
  }

  /** Back to the game's default bindings (and forgets the saved ones). */
  reset(): void {
    this.current = structuredClone(this.defaults);
    try {
      this.store?.removeItem(this.key);
    } catch {
      /* storage blocked: nothing was saved */
    }
  }

  /**
   * Waits for the next key (`'keys'`) or gamepad control (`'pad'`) the player uses, for a "press the
   * new key" screen; `null` after `timeoutMs` (default 10 s) or Escape. It does not bind it: call
   * `bind()` with the answer.
   */
  capture(device: 'keys' | 'pad', timeoutMs = 10_000): Promise<string | null> {
    return new Promise((resolve) => {
      const done = (code: string | null) => {
        clearTimeout(timer);
        clearInterval(poll);
        off?.();
        resolve(code);
      };
      const timer = setTimeout(() => done(null), timeoutMs);
      let off: (() => void) | undefined;
      let poll: ReturnType<typeof setInterval> | undefined;
      if (device === 'keys' && this.target) {
        off = this.listen(this.target, 'keydown', (e) => {
          const code = (e as KeyboardEvent).code;
          if (!code) return;
          e.preventDefault();
          done(code === 'Escape' ? null : code);
        });
      } else if (device === 'pad') {
        const before = new Set(this.padActive()); // a button already down when the screen opened is not the answer
        poll = setInterval(() => {
          const now = this.padActive();
          for (const c of [...before]) if (!now.includes(c)) before.delete(c);
          const fresh = now.find((c) => !before.has(c));
          if (fresh) done(fresh);
        }, 16);
      }
    });
  }

  /** Whether a gamepad has been seen (the browser shows one only after a button is pressed on it). */
  get padConnected(): boolean {
    if (!this.padSeen) this.padSeen = this.pads().length > 0;
    return this.padSeen;
  }

  /** A short name for a key or pad control, for a controls screen (`'KeyA'` → `'A'`, `'b0'` → `'B0'`, `'a0-'` → `'Stick 0 −'`). */
  label(code: string): string {
    const pad = PAD.exec(code);
    if (pad) return pad[1] !== undefined ? `B${pad[1]}` : `Stick ${pad[2]} ${pad[3] === '-' ? '−' : '+'}`;
    const arrows: Record<string, string> = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' };
    if (arrows[code]) return arrows[code];
    return code
      .replace(/^Key/, '')
      .replace(/^Digit/, '')
      .replace(/^Numpad/, 'Num ');
  }

  /** Lets go of everything and removes every listener (keys, touch buttons). */
  destroy(): void {
    this.releaseAll();
    for (const off of this.cleanups.splice(0)) off();
  }

  private listen(t: EventTarget, type: string, fn: (e: Event) => void): () => void {
    t.addEventListener(type, fn);
    const off = () => t.removeEventListener(type, fn);
    this.cleanups.push(off);
    return off;
  }

  private onKey = (e: Event) => {
    const k = e as KeyboardEvent;
    // Let go of wherever it is: pressed in the game, a key may come up in the chat that opened meanwhile.
    if (k.type === 'keyup') return void this.keysDown.delete(k.code);
    const el = k.target as Partial<HTMLElement> | null;
    // The page's own controls keep their keys: a text field all of them, a button or a link the
    // ones that press it (taking those would also cancel the press, as a bound key is not passed on).
    if (
      el &&
      (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
    )
      return;
    if (
      el &&
      (el.tagName === 'BUTTON' || el.tagName === 'A') &&
      (k.code === 'Enter' || k.code === 'NumpadEnter' || k.code === 'Space')
    )
      return;
    if (!k.code) return;
    this.keysDown.add(k.code);
    // A bound key must not also scroll the page (Space, arrows).
    if (this.actions.some((a) => this.current.keys[a].includes(k.code))) k.preventDefault?.();
  };

  private releaseAll = () => {
    this.keysDown.clear();
    this.held.clear();
  };

  private pads(): GamepadLike[] {
    const read =
      this.o.gamepads ??
      (() =>
        (
          globalThis as { navigator?: { getGamepads?: () => (GamepadLike | null)[] } }
        ).navigator?.getGamepads?.() ?? []);
    const list = [...read()].filter((p): p is GamepadLike => !!p && p.connected);
    const which = this.o.pad ?? 'any';
    return which === 'any' ? list : list.filter((p) => p.index === which);
  }

  private padHas(code: string): boolean {
    const m = PAD.exec(code);
    if (!m) return false;
    const dead = this.o.deadzone ?? 0.5;
    for (const p of this.pads()) {
      this.padSeen = true;
      if (m[1] !== undefined && p.buttons[Number(m[1])]?.pressed) return true;
      if (m[2] !== undefined) {
        const v = p.axes[Number(m[2])] ?? 0;
        if (m[3] === '-' ? v <= -dead : v >= dead) return true;
      }
    }
    return false;
  }

  /** Every pad control active now, as codes. */
  private padActive(): string[] {
    const dead = this.o.deadzone ?? 0.5;
    const out: string[] = [];
    for (const p of this.pads()) {
      p.buttons.forEach((b, i) => b.pressed && i < 100 && out.push(`b${i}`));
      p.axes.forEach((v, i) => i < 10 && Math.abs(v) >= dead && out.push(`a${i}${v < 0 ? '-' : '+'}`));
    }
    return out;
  }

  private load(): void {
    let raw: string | null;
    try {
      raw = this.store?.getItem(this.key) ?? null;
    } catch {
      return; // storage blocked (private mode, sandboxed frame): play with the defaults
    }
    if (!raw) return;
    try {
      const saved = JSON.parse(raw) as Partial<ActionBindings<A>>;
      for (const device of ['keys', 'pad'] as const) {
        for (const a of this.actions) {
          const codes = saved?.[device]?.[a];
          // A saved file from an older version or edited by hand: take only what is valid.
          if (Array.isArray(codes) && codes.every((c) => typeof c === 'string' && c.length <= 32))
            this.current[device][a] = device === 'pad' ? codes.filter((c) => PAD.test(c)) : codes;
        }
      }
    } catch {
      /* not JSON: keep the defaults */
    }
  }

  private save(): void {
    try {
      this.store?.setItem(this.key, JSON.stringify(this.current));
    } catch {
      /* storage full or blocked: the binding still works until the page closes */
    }
  }
}
