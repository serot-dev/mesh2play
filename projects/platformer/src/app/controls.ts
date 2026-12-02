// Mesh2Play — developed by Serot.Dev — MIT License
// The player's controls: keyboard, gamepad and on-screen buttons through ActionInput, and the screen
// to change them.
import { ActionInput } from '@mesh2play/client';
import { ACTIONS } from '../rules/race';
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

/** The controls screen: what each action is bound to, and buttons to change it. */
export function controlsScreen(host: HTMLElement, input: ActionInput<Action>, onClose: () => void): void {
  const box = document.createElement('div');
  box.className = 'sheet';
  const shown: Action[] = ['left', 'right', 'jump', 'action'];
  const render = () => {
    const b = input.bindings;
    const list = (codes: string[]) =>
      codes.length ? codes.map((c) => `<kbd>${input.label(c)}</kbd>`).join(' ') : '—';
    box.innerHTML = `<h3>${t('Controls', 'Controles')}</h3>
      <p class="hint">${input.padConnected ? t('Gamepad connected.', 'Mando conectado.') : t('To use a gamepad, connect it and press any of its buttons.', 'Para usar un mando, conéctalo y pulsa cualquiera de sus botones.')}</p>
      <table><thead><tr><th></th><th>${t('Keyboard', 'Teclado')}</th><th>${t('Gamepad', 'Mando')}</th></tr></thead><tbody>
      ${shown.map((a) => `<tr><th>${NAMES[a]()}</th><td>${list(b.keys[a])} <button data-a="${a}" data-d="keys">${t('Change', 'Cambiar')}</button></td><td>${list(b.pad[a])} <button data-a="${a}" data-d="pad">${t('Change', 'Cambiar')}</button></td></tr>`).join('')}
      </tbody></table>
      <p class="hint" data-wait hidden></p>
      <div class="row"><button data-reset>${t('Default controls', 'Controles por defecto')}</button><button data-close class="main">${t('Done', 'Listo')}</button></div>`;
    for (const btn of box.querySelectorAll<HTMLButtonElement>('button[data-a]')) {
      btn.onclick = async () => {
        const device = btn.dataset.d as 'keys' | 'pad';
        const wait = box.querySelector<HTMLElement>('[data-wait]')!;
        wait.hidden = false;
        wait.textContent =
          device === 'keys'
            ? t('Press the new key (Escape cancels)…', 'Pulsa la tecla nueva (Escape cancela)…')
            : t('Press the new button on the gamepad…', 'Pulsa el botón nuevo en el mando…');
        const code = await input.capture(device);
        if (code) input.bind(btn.dataset.a as Action, device, [code]);
        render();
      };
    }
    box.querySelector<HTMLButtonElement>('[data-reset]')!.onclick = () => {
      input.reset();
      render();
    };
    box.querySelector<HTMLButtonElement>('[data-close]')!.onclick = () => {
      box.remove();
      onClose();
    };
  };
  render();
  host.appendChild(box);
}
