// Mesh2Play — developed by Serot.Dev — MIT License
// What every menu screen shares: moving between buttons with the arrow keys or a gamepad (like a
// console menu), confirming and going back, and the game's frame that keeps the 16:9 picture whole
// on any screen.

import { audio } from './audio';

/** The elements a player can move between on a screen. */
const FOCUSABLE =
  'button:not([disabled]):not([hidden]), input:not([disabled]), select:not([disabled]), [data-nav]';

/** Screens that answer the keys, newest last: only the newest one still on the page does. */
const stack: HTMLElement[] = [];
const onTop = (root: HTMLElement): boolean => {
  // A screen gone from the page, or hidden (a sheet closed over the room), no longer takes the keys.
  const gone = (e: HTMLElement) => !e.isConnected || !!e.closest('[hidden]');
  while (stack.length && gone(stack.at(-1)!)) stack.pop();
  return stack.at(-1) === root;
};

export interface NavOptions {
  /** Escape, or the gamepad's B / ○ button: the screen's way back. */
  back?: () => void;
  /** Left and right on the screen as a whole (for example to change runner), instead of moving between buttons. */
  left?: () => void;
  right?: () => void;
  up?: () => void;
  down?: () => void;
}

/**
 * Makes a screen navigable: arrow keys and the gamepad's d-pad or stick move the focus to the nearest
 * button in that direction; Enter, Space or A / ✕ press it; Escape or B / ○ go back. It stops by
 * itself once the screen is no longer on the page. Typing in a text field keeps its own keys. A screen
 * opened over another one (the controls over the profile) takes the keys until it closes.
 */
export function navigable(root: HTMLElement, o: NavOptions = {}): void {
  stack.push(root);
  const focusFirst = () => {
    const first =
      root.querySelector<HTMLElement>('[autofocus]') ?? root.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus({ preventScroll: true });
  };
  queueMicrotask(focusFirst);
  const move = (dir: 'left' | 'right' | 'up' | 'down'): void => {
    if (o[dir]) return o[dir]!();
    const all = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((e) => e.offsetParent !== null);
    const from =
      document.activeElement instanceof HTMLElement && root.contains(document.activeElement)
        ? document.activeElement
        : null;
    if (!from) return all[0]?.focus();
    const a = from.getBoundingClientRect();
    const [ax, ay] = [a.left + a.width / 2, a.top + a.height / 2];
    let best: HTMLElement | null = null;
    let bestScore = Infinity;
    for (const e of all) {
      if (e === from) continue;
      const b = e.getBoundingClientRect();
      const dx = b.left + b.width / 2 - ax;
      const dy = b.top + b.height / 2 - ay;
      const ahead = dir === 'left' ? -dx : dir === 'right' ? dx : dir === 'up' ? -dy : dy;
      if (ahead <= 1) continue;
      const side = dir === 'left' || dir === 'right' ? Math.abs(dy) : Math.abs(dx);
      const score = ahead + side * 2; // prefer what is straight ahead
      if (score < bestScore) [best, bestScore] = [e, score];
    }
    if (best) {
      best.focus();
      audio.play('move');
    }
  };
  const keys: Record<string, 'left' | 'right' | 'up' | 'down'> = {
    ArrowLeft: 'left',
    ArrowRight: 'right',
    ArrowUp: 'up',
    ArrowDown: 'down',
  };
  const onKey = (e: KeyboardEvent) => {
    if (!root.isConnected) return window.removeEventListener('keydown', onKey);
    if (!onTop(root)) return;
    const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement;
    if (e.key === 'Escape' && o.back) {
      e.preventDefault();
      audio.play('back');
      return o.back();
    }
    if (typing && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return;
    const dir = keys[e.key];
    if (dir) {
      e.preventDefault();
      move(dir);
    }
  };
  window.addEventListener('keydown', onKey);
  // The gamepad: a press is the moment a button goes down (holding it does not repeat). What is
  // already down when the screen opens, or while another screen is over it, is not a press here: the
  // A that opened this screen (or closed the one over it) must not also press its first button.
  let held: Set<string> | null = null;
  const poll = () => {
    if (!root.isConnected) return;
    const pad = [...(navigator.getGamepads?.() ?? [])].find((p) => p && p.connected);
    if (pad) {
      const now = new Set<string>();
      const b = (i: number) => pad.buttons[i]?.pressed;
      if (b(14) || (pad.axes[0] ?? 0) < -0.6) now.add('left');
      if (b(15) || (pad.axes[0] ?? 0) > 0.6) now.add('right');
      if (b(12) || (pad.axes[1] ?? 0) < -0.6) now.add('up');
      if (b(13) || (pad.axes[1] ?? 0) > 0.6) now.add('down');
      if (b(0)) now.add('ok');
      if (b(1)) now.add('back');
      for (const k of held && onTop(root) ? now : []) {
        if (held!.has(k)) continue;
        // A list to choose from (a bot's level): the browser cannot open it from a gamepad, so each
        // A goes to its next option (after the last, the first again). The d-pad still moves away.
        const focused = document.activeElement;
        if (k === 'ok' && focused instanceof HTMLSelectElement) {
          stepSelect(focused, 1, true);
          continue;
        }
        if (k === 'ok') (document.activeElement as HTMLElement | null)?.click();
        else if (k === 'back' && o.back) {
          audio.play('back');
          o.back();
        } else move(k as 'left');
      }
      held = now;
    }
    requestAnimationFrame(poll);
  };
  requestAnimationFrame(poll);
}

/**
 * Moves a list to its next (`by` 1) or previous (-1) option, as if chosen with the mouse; `wrap` goes
 * from the last one back to the first.
 */
export function stepSelect(select: HTMLSelectElement, by: number, wrap = false): void {
  const n = select.options.length;
  if (!n) return;
  let i = select.selectedIndex + by;
  if (wrap) i = (i + n) % n;
  else i = Math.max(0, Math.min(n - 1, i));
  if (i === select.selectedIndex) return;
  select.selectedIndex = i;
  select.dispatchEvent(new Event('change', { bubbles: true }));
  audio.play('move');
}

/** Shows `html` as the whole screen inside `host` and returns it. */
export function screen(host: HTMLElement, html: string, cls = ''): HTMLElement {
  host.innerHTML = `<div class="screen ${cls}">${html}</div>`;
  return host.firstElementChild as HTMLElement;
}

/** Text made safe to put in HTML. */
export const escape = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** A short note at the top of `host` for a few seconds ("Teo left the race", "Progress saved"). */
export function toast(host: HTMLElement, text: string): void {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  host.appendChild(el);
  setTimeout(() => el.classList.add('out'), 3000);
  setTimeout(() => el.remove(), 3500);
}
