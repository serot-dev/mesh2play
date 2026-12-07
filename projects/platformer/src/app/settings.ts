// Mesh2Play — developed by Serot.Dev — MIT License
// The settings, over whatever is on screen (the title, a menu, the room, a race): the controls, the
// sound, the language, full screen and being a bridge. They open from the small gear in the corner,
// always there (before signing in too, on phones too), and from the main menu. During a race this
// player's runner gets no input while they are open, as in the pause menu.
import { weaveCanBridge } from '@mesh2play/mesh';
import { bridgeAllowed, setBridgeAllowed } from './bridge';
import { controlsScreen, createControls } from './controls';
import { navigable } from './ui';
import { lang, setLanguage, t } from './i18n';
import { soundScreen } from './sound-screen';
import { audio } from './audio';

/** Whether the settings are open now (a race gives this player's runner no input then). */
export const settingsOpen = (): boolean => !!document.querySelector('.settings-layer');

const GEAR = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="4" stroke-dasharray="3.2 3.08"/><circle cx="12" cy="12" r="5.2" fill="none" stroke="currentColor" stroke-width="2.6"/></svg>`;
const MUTED = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3 9h4l5-4v14l-5-4H3z"/><path d="M15.5 9.5l5 5M20.5 9.5l-5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;

/**
 * The corner of the game: the gear (the settings) and, while the browser has not let the game make
 * sound yet, a speaker that lets it (a gamepad cannot: browsers only count a touch, a click or a key).
 * `inGame`: a room or a race is on (changing the language reloads the page, so it is left out then).
 */
export function installCorner(game: HTMLElement, o: { inGame: () => boolean }): void {
  const corner = document.createElement('div');
  corner.className = 'corner';
  corner.innerHTML = `<button data-sound-on hidden aria-label="${t('Turn the sound on', 'Activar el sonido')}" title="${t('Turn the sound on', 'Activar el sonido')}">${MUTED}</button><button data-settings aria-label="${t('Settings', 'Ajustes')}" title="${t('Settings', 'Ajustes')}">${GEAR}</button>`;
  game.appendChild(corner);
  const gear = corner.querySelector<HTMLButtonElement>('[data-settings]')!;
  const sound = corner.querySelector<HTMLButtonElement>('[data-sound-on]')!;
  gear.onclick = () => (settingsOpen() ? undefined : openSettings(game, { language: !o.inGame() }));
  sound.onclick = () => audio.unlockNow();
  const showSound = () => (sound.hidden = !audio.blocked);
  audio.onBlocked(showSound);
  showSound();
}

/** Opens the settings over `game`; `onClose` runs when they are closed (focus goes back where it was). */
export function openSettings(game: HTMLElement, o: { language?: boolean; onClose?: () => void } = {}): void {
  const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const layer = document.createElement('div');
  layer.className = 'screen settings settings-layer';
  const full = !!document.documentElement.requestFullscreen;
  layer.innerHTML = `<div class="panel">
       <h2>${t('Settings', 'Ajustes')}</h2>
       <div class="menu">
         <button data-controls autofocus><b>${t('Controls', 'Controles')}</b><small>${t('Change the keys and the gamepad buttons', 'Cambia las teclas y los botones del mando')}</small></button>
         <button data-sound><b>${t('Sound', 'Sonido')}</b><small>${t('Music and sound effects', 'Música y efectos de sonido')}</small></button>
         ${full ? `<button data-full><b>${t('Full screen', 'Pantalla completa')}</b><small></small></button>` : ''}
         ${o.language !== false ? `<button data-lang><b>${t('Language', 'Idioma')}</b><small>${lang === 'es' ? 'Español → English' : 'English → Español'}</small></button>` : ''}
         ${weaveCanBridge() ? `<button data-bridge><b>${t('Help others connect', 'Ayudar a otros a conectarse')}</b><small></small></button>` : ''}
       </div>
       <p class="hint" data-pad></p>
       <div class="row"><button data-back class="main">${t('Back', 'Volver')}</button></div>
     </div>`;
  game.appendChild(layer);
  const pad = layer.querySelector<HTMLElement>('[data-pad]')!;
  const showPad = () => {
    const p = [...(navigator.getGamepads?.() ?? [])].find((g) => g && g.connected);
    pad.textContent = p
      ? t('Gamepad connected.', 'Mando conectado.')
      : t('To play with a gamepad, connect it and press any of its buttons.', 'Para jugar con mando, conéctalo y pulsa cualquiera de sus botones.');
  };
  showPad();
  window.addEventListener('gamepadconnected', showPad);
  window.addEventListener('gamepaddisconnected', showPad);
  const offs: (() => void)[] = [];
  const close = () => {
    window.removeEventListener('gamepadconnected', showPad);
    window.removeEventListener('gamepaddisconnected', showPad);
    offs.forEach((off) => off());
    layer.remove();
    if (before?.isConnected) before.focus({ preventScroll: true });
    o.onClose?.();
  };
  // Back from a screen opened here: the focus returns to the button that opened it.
  const again = (sel: string) => () => {
    if (layer.isConnected) layer.querySelector<HTMLButtonElement>(sel)!.focus();
  };
  layer.querySelector<HTMLButtonElement>('[data-back]')!.onclick = close;
  layer.querySelector<HTMLButtonElement>('[data-sound]')!.onclick = () => soundScreen(layer, again('[data-sound]'));
  layer.querySelector<HTMLButtonElement>('[data-controls]')!.onclick = () => {
    const input = createControls(window, 'any');
    controlsScreen(layer, input, () => {
      input.destroy();
      again('[data-controls]')();
    });
  };
  layer.querySelector<HTMLButtonElement>('[data-lang]')?.addEventListener('click', () => setLanguage(lang === 'es' ? 'en' : 'es'));
  const fullBtn = layer.querySelector<HTMLButtonElement>('[data-full]');
  if (fullBtn) {
    const showFull = () => {
      fullBtn.querySelector('small')!.textContent = document.fullscreenElement ? t('On', 'Sí') : t('Off', 'No');
    };
    showFull();
    document.addEventListener('fullscreenchange', showFull);
    offs.push(() => document.removeEventListener('fullscreenchange', showFull));
    fullBtn.onclick = () =>
      void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
  }
  // Being a bridge of Weave Relays: two players who cannot connect directly play through this computer.
  const bridge = layer.querySelector<HTMLButtonElement>('[data-bridge]');
  if (bridge) {
    const showBridge = () => {
      bridge.querySelector('small')!.textContent = bridgeAllowed()
        ? t('On: players who cannot connect to each other may play through this computer (a few KB a second)', 'Sí: los jugadores que no pueden conectarse entre sí pueden jugar a través de este ordenador (unos pocos KB por segundo)')
        : t('Off', 'No');
    };
    showBridge();
    bridge.onclick = () => {
      setBridgeAllowed(!bridgeAllowed());
      showBridge();
    };
  }
  navigable(layer, { back: close });
}
