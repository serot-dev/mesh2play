// Mesh2Play — developed by Serot.Dev — MIT License
// The sound settings: the music and the effects, each with its volume (ten steps) and a switch. The
// changes are heard at once and kept on the device. Opened from the profile and the pause menu.
import { audio, type SoundSettings } from './audio';
import { navigable } from './ui';
import { t } from './i18n';

/** Opens the sound settings over `host`; `onClose` runs when they are closed. */
export function soundScreen(host: HTMLElement, onClose: () => void): void {
  const box = document.createElement('div');
  box.className = 'sheet sound';
  const close = () => {
    box.remove();
    onClose();
  };
  const rows: { key: 'music' | 'effects'; on: 'musicOn' | 'effectsOn'; name: () => string }[] = [
    { key: 'music', on: 'musicOn', name: () => t('Music', 'Música') },
    { key: 'effects', on: 'effectsOn', name: () => t('Sound effects', 'Efectos de sonido') },
  ];
  const render = (focus?: string) => {
    const s = audio.current;
    box.innerHTML = `<h3>${t('Sound', 'Sonido')}</h3>
      ${rows
        .map(({ key, on, name }) => {
          const level = s[on] ? s[key] : 0;
          return `<div class="sound-row" data-row="${key}">
            <span class="sound-name">${name()}</span>
            <button data-do="down" data-k="${key}" aria-label="${t('Lower', 'Bajar')} · ${name()}" ${level === 0 ? 'disabled' : ''}>−</button>
            <span class="level" role="meter" aria-valuemin="0" aria-valuemax="10" aria-valuenow="${level}" aria-label="${name()}">${Array.from({ length: 10 }, (_, i) => `<i${i < level ? ' class="on"' : ''}></i>`).join('')}</span>
            <button data-do="up" data-k="${key}" aria-label="${t('Raise', 'Subir')} · ${name()}" ${level === 10 ? 'disabled' : ''}>+</button>
            <button data-do="toggle" data-k="${key}" class="switch${s[on] ? ' on' : ''}" aria-pressed="${s[on]}">${s[on] ? t('On', 'Activada') : t('Off', 'Desactivada')}</button>
          </div>`;
        })
        .join('')}
      <div class="row"><button data-close class="main">${t('Done', 'Listo')}</button></div>`;
    for (const b of box.querySelectorAll<HTMLButtonElement>('button[data-do]'))
      b.onclick = () => {
        const key = b.dataset.k as 'music' | 'effects';
        const on = key === 'music' ? 'musicOn' : 'effectsOn';
        const next: SoundSettings = audio.current;
        if (b.dataset.do === 'toggle') next[on] = !next[on];
        else {
          // From off, "+" switches it on; going down to 0 is the same as off.
          const level = next[on] ? next[key] : 0;
          next[key] = Math.max(0, Math.min(10, level + (b.dataset.do === 'up' ? 1 : -1)));
          next[on] = next[key] > 0;
          if (next[key] === 0) next[key] = audio.current[key] || 1; // remembered for switching back on
        }
        audio.set(next);
        if (key === 'effects') audio.play('coin');
        const id = `${b.dataset.do}-${key}`;
        render(id);
      };
    box.querySelector<HTMLButtonElement>('[data-close]')!.onclick = close;
    const want =
      focus &&
      box.querySelector<HTMLButtonElement>(
        `button[data-do="${focus.split('-')[0]}"][data-k="${focus.split('-')[1]}"]:not([disabled])`,
      );
    (want || box.querySelector<HTMLButtonElement>('[data-close]'))!.focus({ preventScroll: true });
  };
  render();
  host.appendChild(box);
  navigable(box, { back: close });
}
