// Mesh2Play — developed by Serot.Dev — MIT License
// "Choose your runner": the three bodies side by side, big and moving, with their stats and what
// each one can do that the others cannot, and the colours of the one picked. Arrow keys, a gamepad,
// a mouse or a finger all work.
import { BODIES, BODY_IDS, type BodyId } from '../rules/bodies';
import { PALETTES, type Loadout } from '../rules/room';
import { FIGURE, drawFigure, paletteColor } from './render';
import { navigable, screen } from './ui';
import { t } from './i18n';

/** Body names in the page language. */
export const bodyName = (b: BodyId): string =>
  ({ short: t('Short', 'Bajo'), tall: t('Tall', 'Alto'), heavy: t('Heavy', 'Pesado') })[b];
/** What each body can do that the others cannot. */
const perk = (b: BodyId): string =>
  ({
    short: t('Fits through the low gaps', 'Cabe por los huecos bajos'),
    tall: t('Reaches the high walkways', 'Llega a las pasarelas altas'),
    heavy: t('Breaks crates and shoves the others', 'Rompe cajas y empuja a los demás'),
  })[b];
const STATS = [
  ['speed', () => t('Speed', 'Velocidad')],
  ['jump', () => t('Jump', 'Salto')],
  ['weight', () => t('Weight', 'Peso')],
  ['agility', () => t('Agility', 'Agilidad')],
] as const;

export interface SelectOptions {
  /** What was picked last time (it starts there). */
  look: Loadout;
  /** The runner is confirmed. */
  done: (look: Loadout) => void;
  /** Back without choosing. */
  back: () => void;
  /** The confirm button's text (for example "Ready" in a room). */
  confirm?: string;
}

/** Shows the screen to choose a runner and its colour in `host`. */
export function selectScreen(host: HTMLElement, o: SelectOptions): void {
  let look = { ...o.look };
  const el = screen(
    host,
    `<h2>${t('Choose your runner', 'Elige corredor')}</h2>
     <div class="runners">${BODY_IDS.map(
       (b) => `<button class="runner-card" data-body="${b}" data-nav>
         <canvas width="200" height="170"></canvas>
         <b>${bodyName(b)}</b>
         <dl>${STATS.map(([k, name]) => `<dt>${name()}</dt><dd>${'<i></i>'.repeat(BODIES[b].stats[k])}${'<i class="off"></i>'.repeat(5 - BODIES[b].stats[k])}</dd>`).join('')}</dl>
         <small>${perk(b)}</small>
       </button>`,
     ).join('')}</div>
     <div class="palette-row"></div>
     <div class="row bottom">
       <button data-back>${t('Back', 'Volver')}</button>
       <span class="hint">${t('← → runner · ↑ ↓ colour', '← → corredor · ↑ ↓ color')}</span>
       <button class="main" data-ok autofocus>${o.confirm ?? t('Ready', 'Listo')}</button>
     </div>`,
    'select',
  );
  const cards = [...el.querySelectorAll<HTMLButtonElement>('.runner-card')];
  const palettes = el.querySelector<HTMLElement>('.palette-row')!;
  const show = () => {
    for (const c of cards) c.classList.toggle('on', c.dataset.body === look.body);
    palettes.innerHTML = Array.from(
      { length: PALETTES },
      (_, i) =>
        `<button class="swatch${i === look.palette ? ' on' : ''}" data-p="${i}" style="background:${paletteColor(look.body, i)}" aria-label="${t('Colour', 'Color')} ${i + 1}"></button>`,
    ).join('');
    for (const b of palettes.querySelectorAll<HTMLButtonElement>('button'))
      b.onclick = () => {
        look = { ...look, palette: Number(b.dataset.p) };
        show();
      };
  };
  const body = (step: number) => {
    const i = (BODY_IDS.indexOf(look.body) + step + BODY_IDS.length) % BODY_IDS.length;
    look = { body: BODY_IDS[i]!, palette: look.palette };
    show();
  };
  const colour = (step: number) => {
    look = { ...look, palette: (look.palette + step + PALETTES) % PALETTES };
    show();
  };
  for (const c of cards)
    c.onclick = () => {
      if (look.body === c.dataset.body) return o.done(look); // a second click on the chosen one confirms
      look = { body: c.dataset.body as BodyId, palette: look.palette };
      show();
    };
  el.querySelector<HTMLButtonElement>('[data-ok]')!.onclick = () => o.done(look);
  el.querySelector<HTMLButtonElement>('[data-back]')!.onclick = () => o.back();
  navigable(el, {
    back: o.back,
    left: () => body(-1),
    right: () => body(1),
    up: () => colour(-1),
    down: () => colour(1),
  });
  show();
  // The runners move: the chosen one runs, the others stand and breathe.
  const draw = (now: number) => {
    if (!el.isConnected) return;
    for (const c of cards) {
      const b = c.dataset.body as BodyId;
      const canvas = c.querySelector('canvas')!;
      const ctx = canvas.getContext('2d')!;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const chosen = b === look.body;
      const scale = 2.4;
      const w = BODIES[b].w * FIGURE * scale;
      const h = BODIES[b].h * FIGURE * scale;
      const bob = chosen ? Math.abs(Math.sin(now / 120)) * 6 : Math.sin(now / 500) * 1.5;
      ctx.fillStyle = 'rgba(0,0,0,.25)';
      ctx.beginPath();
      ctx.ellipse(canvas.width / 2, canvas.height - 8, w * 0.7, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      const color = chosen ? paletteColor(b, look.palette) : paletteColor(b, 0);
      drawFigure(
        ctx,
        b,
        color,
        canvas.width / 2 - w / 2,
        canvas.height - 10 - h - bob,
        scale,
        1,
        chosen ? now / 70 : null,
      );
    }
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
}
