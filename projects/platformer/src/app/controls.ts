// Mesh2Play — developed by Serot.Dev — MIT License
// The player's controls: keyboard, gamepad and on-screen buttons through ActionInput, and the screen
// to change them.
import { ActionInput } from '@mesh2play/client';
import { ACTIONS } from '../rules/race';
import { navigable } from './ui';
import { t } from './i18n';

export type Action = (typeof ACTIONS)[number];

/**
 * Default keys and pad controls (standard gamepad layout: b0 = bottom button, b1 = right, b2 = left,
 * b14/b15 = d-pad left/right). Four actions: move left and right, jump, and the action button that
 * uses the first item carried (two are kept in a queue, so no button is needed to choose).
 */
const DEFAULTS = {
  keys: {
    left: ['ArrowLeft', 'KeyA'],
    right: ['ArrowRight', 'KeyD'],
    jump: ['Space', 'ArrowUp', 'KeyW'],
    action: ['KeyE', 'ShiftLeft', 'Enter'],
  },
  pad: {
    left: ['a0-', 'b14'],
    right: ['a0+', 'b15'],
    jump: ['b0'],
    action: ['b2', 'b1'],
  },
};

/** Names of the actions on the controls screen. */
const NAMES: Record<Action, () => string> = {
  left: () => t('Left', 'Izquierda'),
  right: () => t('Right', 'Derecha'),
  jump: () => t('Jump', 'Saltar'),
  action: () => t('Action (use item)', 'Acción (usar objeto)'),
};

/** Readable names of keys and of the standard gamepad's controls, in the page language. */
export function keyName(input: ActionInput<Action>, code: string): string {
  const keys: Record<string, () => string> = {
    Space: () => t('Space', 'Espacio'),
    Enter: () => t('Enter', 'Intro'),
    ShiftLeft: () => t('Left Shift', 'Mayús izq.'),
    ShiftRight: () => t('Right Shift', 'Mayús der.'),
    ControlLeft: () => t('Left Ctrl', 'Ctrl izq.'),
    ControlRight: () => t('Right Ctrl', 'Ctrl der.'),
    AltLeft: () => 'Alt',
    AltRight: () => 'Alt Gr',
    Escape: () => 'Esc',
    Tab: () => t('Tab', 'Tab'),
    Backspace: () => t('Backspace', 'Retroceso'),
  };
  const pad: Record<string, () => string> = {
    b0: () => 'A / ✕',
    b1: () => 'B / ○',
    b2: () => 'X / □',
    b3: () => 'Y / △',
    b4: () => 'LB / L1',
    b5: () => 'RB / R1',
    b6: () => 'LT / L2',
    b7: () => 'RT / R2',
    b8: () => 'Select',
    b9: () => 'Start',
    b12: () => t('D-pad ↑', 'Cruceta ↑'),
    b13: () => t('D-pad ↓', 'Cruceta ↓'),
    b14: () => t('D-pad ←', 'Cruceta ←'),
    b15: () => t('D-pad →', 'Cruceta →'),
    'a0-': () => t('Left stick ←', 'Stick izq. ←'),
    'a0+': () => t('Left stick →', 'Stick izq. →'),
    'a1-': () => t('Left stick ↑', 'Stick izq. ↑'),
    'a1+': () => t('Left stick ↓', 'Stick izq. ↓'),
  };
  return (keys[code] ?? pad[code])?.() ?? input.label(code);
}

/** The control that uses an item, as shown on the item slots: the gamepad's if one is in use, else the first key. */
export function actionKey(input: ActionInput<Action>): string {
  const b = input.bindings;
  const code = input.padConnected ? b.pad.action[0] : b.keys.action[0];
  return code ? keyName(input, code).split(' / ')[0]! : '';
}

/**
 * Controls for one player. `target` is where its keys are read (its own canvas when several players
 * share the page), `pad` which gamepad is its own.
 */
export function createControls(target: EventTarget, pad: number | 'any'): ActionInput<Action> {
  return new ActionInput(ACTIONS, { bindings: DEFAULTS, target, pad, storageKey: 'm2p.platformer.controls' });
}

/** Adds the on-screen buttons (phones and tablets): a pad to move on the left, jump and action on the right. */
export function touchButtons(host: HTMLElement, input: ActionInput<Action>): void {
  const pad = document.createElement('div');
  pad.className = 'touch';
  pad.innerHTML = `<div class="left"><button data-a="left" aria-label="${NAMES.left()}">◀</button><button data-a="right" aria-label="${NAMES.right()}">▶</button></div>
    <div class="right"><button data-a="action" class="action" aria-label="${NAMES.action()}">✦</button><button data-a="jump" aria-label="${NAMES.jump()}">⤒</button></div>`;
  for (const b of pad.querySelectorAll<HTMLElement>('button')) input.touch(b, b.dataset.a as Action);
  host.appendChild(pad);
}

/** At most this many keys (and as many gamepad controls) for one action. */
const MAX_BOUND = 3;

/**
 * The controls screen: what each action is bound to, every key and gamepad control on its own button
 * to change just that one, and "+" to add one more.
 */
export function controlsScreen(host: HTMLElement, input: ActionInput<Action>, onClose: () => void): void {
  const box = document.createElement('div');
  box.className = 'sheet controls';
  const shown: Action[] = ['left', 'right', 'jump', 'action'];
  let capturing = false;
  const close = () => {
    if (capturing) return; // Escape while waiting for a key cancels the wait, not the screen
    box.remove();
    onClose();
  };
  const render = (focus?: string) => {
    const b = input.bindings;
    // Every key or button bound is its own button: pressing it changes that one only. "+" adds one
    // more (up to three per action and device).
    const list = (a: Action, d: 'keys' | 'pad') => {
      const codes = b[d][a];
      const one = (c: string, i: number) =>
        `<button class="bound" data-a="${a}" data-d="${d}" data-i="${i}" title="${t('Change', 'Cambiar')}"><kbd>${keyName(input, c)}</kbd></button>`;
      const more =
        codes.length < MAX_BOUND
          ? `<button class="more" data-a="${a}" data-d="${d}" data-i="${codes.length}" aria-label="${t('Add another', 'Añadir otra')}" title="${t('Add another', 'Añadir otra')}">+</button>`
          : '';
      return codes.map(one).join('') + more;
    };
    box.innerHTML = `<h3>${t('Controls', 'Controles')}</h3>
      <p class="hint">${input.padConnected ? t('Gamepad connected.', 'Mando conectado.') : t('To use a gamepad, connect it and press any of its buttons.', 'Para usar un mando, conéctalo y pulsa cualquiera de sus botones.')}</p>
      <p class="hint">${t('Press a key or a button to change it; + adds another.', 'Pulsa una tecla o un botón para cambiarlo; + añade otro.')}</p>
      <table><thead><tr><th></th><th>${t('Keyboard', 'Teclado')}</th><th>${t('Gamepad', 'Mando')}</th></tr></thead><tbody>
      ${shown.map((a) => `<tr><th>${NAMES[a]()}</th><td data-label="${t('Keyboard', 'Teclado')}">${list(a, 'keys')}</td><td data-label="${t('Gamepad', 'Mando')}">${list(a, 'pad')}</td></tr>`).join('')}
      </tbody></table>
      <p class="hint" data-wait hidden></p>
      <div class="row"><button data-reset>${t('Default controls', 'Controles por defecto')}</button><button data-close class="main"${focus ? '' : ' autofocus'}>${t('Done', 'Listo')}</button></div>`;
    for (const btn of box.querySelectorAll<HTMLButtonElement>('button[data-a]')) {
      btn.onclick = async () => {
        const action = btn.dataset.a as Action;
        const device = btn.dataset.d as 'keys' | 'pad';
        const index = Number(btn.dataset.i);
        const wait = box.querySelector<HTMLElement>('[data-wait]')!;
        wait.hidden = false;
        wait.textContent =
          device === 'keys'
            ? t('Press the new key (Escape cancels)…', 'Pulsa la tecla nueva (Escape cancela)…')
            : t('Press the new button on the gamepad…', 'Pulsa el botón nuevo en el mando…');
        capturing = true;
        const code = await input.capture(device);
        setTimeout(() => (capturing = false));
        if (code) {
          // That one replaced (or one more added), the others kept, none twice.
          const codes = [...input.bindings[device][action]];
          codes[index] = code;
          input.bind(
            action,
            device,
            codes.filter((c, i) => codes.indexOf(c) === i),
          );
        }
        render(`${action}:${device}`);
        const again = box.querySelector<HTMLButtonElement>(
          `button[data-a="${action}"][data-d="${device}"][data-i="${Math.min(index, input.bindings[device][action].length - 1)}"]`,
        );
        again?.focus();
      };
    }
    box.querySelector<HTMLButtonElement>('[data-reset]')!.onclick = () => {
      input.reset();
      render();
    };
    box.querySelector<HTMLButtonElement>('[data-close]')!.onclick = close;
  };
  render();
  host.appendChild(box);
  navigable(box, { back: close });
}
