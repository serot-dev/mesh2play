// Mesh2Play — developed by Serot.Dev — MIT License
// "Choose your runner": the three bodies side by side, big and moving, with their stats and what
// each one can do that the others cannot, and the colours of the one picked that this player has
// (the free ones, the ones bought in the shop, the medal ones earned). Arrow keys, a gamepad, a mouse
// or a finger all work.
import { BODIES, BODY_IDS, type BodyId } from '../rules/bodies';
import type { Loadout } from '../rules/room';
import { FREE_PALETTES } from '../rules/skins';
import { FIGURE, drawFigure, paletteColor, paletteCss, paletteName } from './render';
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
  /** The colours this player has for a body (default: the free ones). */
  palettes?: (body: BodyId) => number[];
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
  const has = (b: BodyId): number[] => {
    const list = o.palettes?.(b) ?? Array.from({ length: FREE_PALETTES }, (_, i) => i);
    return list.length ? list : [0];
  };
  if (!has(look.body).includes(look.palette)) look = { ...look, palette: 0 };
  const palettes = el.querySelector<HTMLElement>('.palette-row')!;
  const show = () => {
    for (const c of cards) c.classList.toggle('on', c.dataset.body === look.body);
    palettes.innerHTML = has(look.body)
      .map(
        (i) =>
          `<button class="swatch${i === look.palette ? ' on' : ''}" data-p="${i}" style="background:${paletteCss(look.body, i)}" aria-label="${paletteName(look.body, i) ?? `${t('Colour', 'Color')} ${i + 1}`}" title="${paletteName(look.body, i) ?? ''}"></button>`,
      )
      .join('');
    for (const b of palettes.querySelectorAll<HTMLButtonElement>('button'))
      b.onclick = () => {
        look = { ...look, palette: Number(b.dataset.p) };
        show();
      };
  };
  /** A body's colours for this player; changing body keeps the colour if that body has it too. */
  const pick = (b: BodyId, palette: number): Loadout => ({
    body: b,
    palette: has(b).includes(palette) ? palette : 0,
  });
  const body = (step: number) => {
    const i = (BODY_IDS.indexOf(look.body) + step + BODY_IDS.length) % BODY_IDS.length;
    look = pick(BODY_IDS[i]!, look.palette);
    show();
  };
  const colour = (step: number) => {
    const list = has(look.body);
    const i = Math.max(0, list.indexOf(look.palette));
    look = { ...look, palette: list[(i + step + list.length) % list.length]! };
    show();
  };
  for (const c of cards)
    c.onclick = () => {
      if (look.body === c.dataset.body) return o.done(look); // a second click on the chosen one confirms
      look = pick(c.dataset.body as BodyId, look.palette);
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
