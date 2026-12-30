// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { ActionInput, type BindingStore, type GamepadLike } from 'mesh2play';

const ACTIONS = ['left', 'right', 'jump'] as const;
const DEFAULTS = {
  keys: { left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], jump: ['Space'] },
  pad: { left: ['a0-', 'b14'], right: ['a0+', 'b15'], jump: ['b0'] },
};

/** A key event as the browser sends it (only what ActionInput reads). */
const key = (type: 'keydown' | 'keyup', code: string, target?: object) => {
  const e = new Event(type, { cancelable: true });
  Object.defineProperty(e, 'code', { value: code });
  if (target) Object.defineProperty(e, 'target', { value: target });
  return e;
};
const pointer = (type: string, pointerId: number) =>
  Object.assign(new Event(type, { cancelable: true }), { pointerId });
const memory = (): BindingStore & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
};
const pad = (o: { buttons?: number[]; axes?: number[]; index?: number } = {}): GamepadLike => ({
  index: o.index ?? 0,
  connected: true,
  buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: o.buttons?.includes(i) ?? false })),
  axes: o.axes ?? [0, 0, 0, 0],
});

describe('ActionInput', () => {
  it('keys held become one bitmask per tick, in the order of the actions', () => {
    const target = new EventTarget();
    const input = new ActionInput(ACTIONS, { bindings: DEFAULTS, target, storage: null });
    expect(input.read()).toBe(0);
    target.dispatchEvent(key('keydown', 'KeyD'));
    target.dispatchEvent(key('keydown', 'Space'));
    expect(input.read()).toBe(input.bit('right') | input.bit('jump'));
    expect(input.bit('left')).toBe(1);
    expect(input.bit('jump')).toBe(4);
    target.dispatchEvent(key('keyup', 'KeyD'));
    expect(input.read()).toBe(input.bit('jump'));
  });

  it('a bound key does not scroll the page; keys are ignored while typing in a text field', () => {
    const target = new EventTarget();
    const input = new ActionInput(ACTIONS, { bindings: DEFAULTS, target, storage: null });
    const space = key('keydown', 'Space');
    target.dispatchEvent(space);
    expect(space.defaultPrevented).toBe(true);
    target.dispatchEvent(key('keyup', 'Space'));
    target.dispatchEvent(key('keydown', 'KeyA', { tagName: 'INPUT' })); // typing a name in the lobby
    expect(input.read()).toBe(0);
  });

  it('a key held as the chat opens and let go in it is let go of', () => {
    const target = new EventTarget();
    const input = new ActionInput(ACTIONS, { bindings: DEFAULTS, target, storage: null });
    target.dispatchEvent(key('keydown', 'KeyA'));
    target.dispatchEvent(key('keyup', 'KeyA', { tagName: 'INPUT' }));
    expect(input.read()).toBe(0);
  });

  it('works where the browser refuses its storage (a frame of another site)', () => {
    const was = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => { throw new Error('SecurityError'); } });
    try {
      const input = new ActionInput(ACTIONS, { bindings: DEFAULTS, target: new EventTarget() });
      input.reset();
      expect(input.read()).toBe(0);
    } finally {
      if (was) Object.defineProperty(globalThis, 'localStorage', was);
      else delete (globalThis as { localStorage?: unknown }).localStorage;
    }
  });

  it('Enter and Space on a focused button (a menu over the game) press the button, not an action', () => {
    const target = new EventTarget();
    const input = new ActionInput(ACTIONS, {
      bindings: { ...DEFAULTS, keys: { ...DEFAULTS.keys, jump: ['Space'], left: ['Enter'] } },
      target,
      storage: null,
    });
    for (const code of ['Enter', 'Space']) {
      const e = key('keydown', code, { tagName: 'BUTTON' });
      target.dispatchEvent(e);
      expect(e.defaultPrevented, code).toBe(false);
    }
    expect(input.read()).toBe(0);
    target.dispatchEvent(key('keydown', 'ArrowRight', { tagName: 'BUTTON' })); // other keys still play
    expect(input.isDown('right')).toBe(true);
  });

  it('losing focus lets go of everything (no key stays stuck down)', () => {
    const target = new EventTarget();
    const input = new ActionInput(ACTIONS, { bindings: DEFAULTS, target, storage: null });
    target.dispatchEvent(key('keydown', 'ArrowRight'));
    input.press('jump');
    target.dispatchEvent(new Event('blur'));
    expect(input.read()).toBe(0);
  });

  it('gamepad buttons and sticks, past the dead zone, on the chosen pad only', () => {
    let pads: GamepadLike[] = [pad({ axes: [-0.3, 0] })];
    const input = new ActionInput(ACTIONS, {
      bindings: DEFAULTS,
      target: new EventTarget(),
      storage: null,
      gamepads: () => pads,
    });
    expect(input.read()).toBe(0); // a stick resting slightly off centre is not a press
    pads = [pad({ axes: [-0.9, 0], buttons: [0] })];
    expect(input.read()).toBe(input.bit('left') | input.bit('jump'));
    expect(input.padConnected).toBe(true);
    const second = new ActionInput(ACTIONS, {
      bindings: DEFAULTS,
      target: new EventTarget(),
      storage: null,
      pad: 1,
      gamepads: () => pads,
    });
    expect(second.read()).toBe(0); // player 2 on pad 1 is not moved by pad 0
    pads = [pad({ axes: [-0.9, 0] }), pad({ index: 1, buttons: [15] })];
    expect(second.read()).toBe(second.bit('right'));
  });

  it('on-screen buttons: several fingers at once, and one finger lifting never frees another', () => {
    const target = new EventTarget();
    const input = new ActionInput(ACTIONS, { bindings: DEFAULTS, target, storage: null });
    const jump = Object.assign(new EventTarget(), {
      style: {} as CSSStyleDeclaration,
    }) as unknown as HTMLElement;
    const right = Object.assign(new EventTarget(), {
      style: {} as CSSStyleDeclaration,
    }) as unknown as HTMLElement;
    input.touch(jump, 'jump');
    const unbind = input.touch(right, 'right');
    right.dispatchEvent(pointer('pointerdown', 1));
    jump.dispatchEvent(pointer('pointerdown', 2));
    expect(input.read()).toBe(input.bit('right') | input.bit('jump'));
    jump.dispatchEvent(pointer('pointerup', 2));
    expect(input.read()).toBe(input.bit('right'));
    // A keyboard press of the same action is separate from the touch that holds it.
    target.dispatchEvent(key('keydown', 'KeyD'));
    right.dispatchEvent(pointer('pointercancel', 1));
    expect(input.read()).toBe(input.bit('right'));
    target.dispatchEvent(key('keyup', 'KeyD'));
    expect(input.read()).toBe(0);
    unbind();
    right.dispatchEvent(pointer('pointerdown', 3));
    expect(input.read()).toBe(0);
  });

  it('rebinding is saved, one key does one action, and reset goes back to the defaults', () => {
    const store = memory();
    const target = new EventTarget();
    const input = new ActionInput(ACTIONS, {
      bindings: DEFAULTS,
      target,
      storage: store,
      storageKey: 'race',
    });
    input.bind('jump', 'keys', ['KeyA']); // KeyA was "left": it moves to "jump"
    expect(input.bindings.keys.left).toEqual(['ArrowLeft']);
    expect(input.bindings.keys.jump).toEqual(['KeyA']);
    input.bind('jump', 'pad', ['b1', 'nonsense']);
    expect(input.bindings.pad.jump).toEqual(['b1']);
    // Next visit: the player's choice is back.
    const again = new ActionInput(ACTIONS, {
      bindings: DEFAULTS,
      target,
      storage: store,
      storageKey: 'race',
    });
    target.dispatchEvent(key('keydown', 'KeyA'));
    expect(again.read()).toBe(again.bit('jump'));
    again.reset();
    expect(again.bindings).toEqual(DEFAULTS);
    expect(store.data.has('race')).toBe(false);
  });

  it('a damaged saved file is ignored, not trusted', () => {
    const store = memory();
    store.setItem(
      'm2p.controls',
      JSON.stringify({ keys: { jump: 'Space', left: [1, 2] }, pad: { jump: ['b0', 'x9'] } }),
    );
    const input = new ActionInput(ACTIONS, { bindings: DEFAULTS, target: new EventTarget(), storage: store });
    expect(input.bindings.keys).toEqual(DEFAULTS.keys);
    expect(input.bindings.pad.jump).toEqual(['b0']);
    store.setItem('m2p.controls', '{not json');
    expect(
      new ActionInput(ACTIONS, { bindings: DEFAULTS, target: new EventTarget(), storage: store }).bindings,
    ).toEqual(DEFAULTS);
  });

  it('capture waits for the next key or a pad control that was not already down', async () => {
    const target = new EventTarget();
    let pads = [pad({ buttons: [0] })]; // button 0 held when the screen opens
    const input = new ActionInput(ACTIONS, {
      bindings: DEFAULTS,
      target,
      storage: null,
      gamepads: () => pads,
    });
    const k = input.capture('keys');
    target.dispatchEvent(key('keydown', 'KeyJ'));
    expect(await k).toBe('KeyJ');
    const esc = input.capture('keys');
    target.dispatchEvent(key('keydown', 'Escape'));
    expect(await esc).toBeNull();
    const p = input.capture('pad');
    await new Promise((r) => setTimeout(r, 40));
    pads = [pad({ buttons: [0, 3] })];
    expect(await p).toBe('b3');
    expect(await input.capture('pad', 50)).toBeNull();
  });

  it('labels for a controls screen; bad setups fail at once', () => {
    const input = new ActionInput(ACTIONS, { target: new EventTarget(), storage: null });
    expect(['KeyA', 'ArrowLeft', 'Digit1', 'b0', 'a1-'].map((c) => input.label(c))).toEqual([
      'A',
      '←',
      '1',
      'B0',
      'Stick 1 −',
    ]);
    expect(() => new ActionInput(['a', 'a'], { storage: null })).toThrow();
    expect(() => input.bit('fly' as 'jump')).toThrow();
  });
});
