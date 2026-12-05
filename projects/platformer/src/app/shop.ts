// Mesh2Play — developed by Serot.Dev — MIT License
// The shop: the colours of each body, with the coins at the top. The free ones are there to wear; the
// shop's are bought once with coins (a second press confirms); the medal ones (bronze, silver, gold)
// are never sold and show how close the player is to earning them. A colour owned is worn with one
// press. Buying goes through the account's save, read again first, so the coins are checked against
// what the account really has even if another device spent some meanwhile.
import { BODIES, BODY_IDS, type BodyId } from '../rules/bodies';
import {
  MEDAL_PLACE,
  PALETTE_COUNT,
  ShopError,
  buy,
  canWear,
  medalOf,
  medalProgress,
  paletteKind,
  priceOf,
  type Medal,
} from '../rules/skins';
import { TRACKS } from '../tracks';
import type { Account } from './account';
import { explain } from './account';
import { FIGURE, drawFigure, paletteColor, paletteName } from './render';
import { bodyName } from './select';
import { navigable, screen } from './ui';
import { ordinal, t } from './i18n';
import { audio } from './audio';

const MEDAL_NAMES: Record<Medal, () => string> = {
  bronze: () => t('Bronze', 'Bronce'),
  silver: () => t('Silver', 'Plata'),
  gold: () => t('Gold', 'Oro'),
};
/**
 * A small medal for a circuit card: the best place this player has reached there with this body
 * (gold for first, silver for second, bronze for third), or nothing.
 */
export function placeBadge(place: number | undefined, body: BodyId): string {
  if (!place || place > 3) return '';
  const medal: Medal = place === 1 ? 'gold' : place === 2 ? 'silver' : 'bronze';
  const label = t(
    `Your best here with the ${bodyName(body).toLowerCase()} runner: ${ordinal(place)}`,
    `Tu mejor puesto aquí con el corredor ${bodyName(body).toLowerCase()}: ${ordinal(place)}`,
  );
  return `<span class="badge ${medal}" title="${label}" aria-label="${label}">${place}</span>`;
}

/** A medal colour's name in the page language. */
export const medalName = (m: Medal): string => MEDAL_NAMES[m]();

/** What earns a medal colour, in words. */
const medalRule = (m: Medal): string =>
  MEDAL_PLACE[m] === 1
    ? t('Win on every circuit with this runner', 'Gana en todos los circuitos con este corredor')
    : t(
        `Finish in the top ${MEDAL_PLACE[m]} on every circuit with this runner`,
        `Queda entre los ${MEDAL_PLACE[m]} primeros en todos los circuitos con este corredor`,
      );

/** Shows the shop in `host`; `back` returns to the menu. */
export function shopScreen(host: HTMLElement, account: Account, back: () => void): void {
  let body: BodyId = account.profile.body;
  /** The colour waiting for a second press to be bought. */
  let confirming: number | null = null;
  let message = '';
  let busy = false;

  const render = (focus?: string) => {
    const p = account.profile;
    const cards = Array.from({ length: PALETTE_COUNT }, (_, i) => i)
      .map((i) => {
        const kind = paletteKind(i);
        const worn = p.body === body && p.palette === i;
        const mine = canWear(p, body, i);
        const medal = medalOf(i);
        const price = priceOf(i);
        let state: string;
        let action = '';
        if (worn) state = `<span class="worn">✓ ${t('Wearing', 'Lo llevas')}</span>`;
        else if (mine) {
          state =
            kind === 'free'
              ? t('Free', 'Gratis')
              : kind === 'shop'
                ? t('Yours', 'Tuyo')
                : t('Earned', 'Ganado');
          action = `<button data-wear="${i}">${t('Wear', 'Usar')}</button>`;
        } else if (medal) {
          state = `🔒 ${medalRule(medal)} <b class="progress">${medalProgress(p, body, medal)}/${TRACKS.length}</b>`;
        } else {
          state = `<span class="coins">● ${price}</span>`;
          action =
            confirming === i
              ? `<button data-buy="${i}" class="main">${t(`Buy for ${price}?`, `¿Comprar por ${price}?`)}</button>`
              : `<button data-buy="${i}"${p.coins < price! ? ' disabled' : ''}>${t('Buy', 'Comprar')}</button>`;
        }
        const name = medal
          ? MEDAL_NAMES[medal]()
          : (paletteName(body, i) ?? `${t('Colour', 'Color')} ${i + 1}`);
        return `<div class="skin${mine ? ' mine' : ''}${worn ? ' worn' : ''}${medal ? ` medal ${medal}` : ''}" data-skin="${i}">
          <canvas width="110" height="96" aria-hidden="true"></canvas>
          <b>${name}</b><small>${state}</small>${action}
        </div>`;
      })
      .join('');
    const el = screen(
      host,
      `<header class="top">
         <h2>${t('Shop', 'Tienda')}</h2>
         <span class="coins" data-coins>● ${p.coins}</span>
       </header>
       <div class="tabs" role="tablist">${BODY_IDS.map((b) => `<button data-body="${b}" role="tab" aria-selected="${b === body}" class="${b === body ? 'on' : ''}">${bodyName(b)}</button>`).join('')}</div>
       <div class="skins">${cards}</div>
       <p class="hint" data-msg role="status">${message || (account.guest ? t('As a guest, your coins and colours stay on this device until you save your progress.', 'Como invitado, tus monedas y colores se quedan en este dispositivo hasta que guardes tu progreso.') : t('Coins are won racing. Colours change only the look.', 'Las monedas se ganan corriendo. Los colores solo cambian el aspecto.'))}</p>
       <div class="row bottom"><button data-back class="main">${t('Back', 'Volver')}</button></div>`,
      'shop',
    );
    /** Draws the figures; the metal (medal) ones again every frame, so their gleam moves. */
    const paint = (all: boolean) => {
      for (const c of el.querySelectorAll<HTMLElement>('[data-skin]')) {
        const i = Number(c.dataset.skin);
        if (!all && !medalOf(i)) continue;
        const canvas = c.querySelector('canvas')!;
        const ctx = canvas.getContext('2d')!;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        const scale = Math.min(1.9, (canvas.height - 10) / (BODIES[body].h * FIGURE));
        const w = BODIES[body].w * FIGURE * scale;
        const h = BODIES[body].h * FIGURE * scale;
        drawFigure(
          ctx,
          body,
          paletteColor(body, i),
          canvas.width / 2 - w / 2,
          canvas.height - 4 - h,
          scale,
          1,
          null,
        );
      }
    };
    paint(true);
    const shine = () => {
      if (!el.isConnected) return;
      paint(false);
      requestAnimationFrame(shine);
    };
    requestAnimationFrame(shine);
    for (const b of el.querySelectorAll<HTMLButtonElement>('[data-body]'))
      b.onclick = () => {
        body = b.dataset.body as BodyId;
        confirming = null;
        message = '';
        render(`[data-body="${body}"]`);
      };
    for (const b of el.querySelectorAll<HTMLButtonElement>('[data-wear]'))
      b.onclick = () =>
        void act(() => account.update((p) => ({ ...p, body, palette: Number(b.dataset.wear) })), '');
    for (const b of el.querySelectorAll<HTMLButtonElement>('[data-buy]'))
      b.onclick = () => {
        const i = Number(b.dataset.buy);
        if (confirming !== i) {
          confirming = i;
          message = '';
          return render(`[data-buy="${i}"]`);
        }
        confirming = null;
        void act(
          () => account.update((p) => ({ ...buy(p, body, i), body, palette: i })),
          t('Bought! You are wearing it now.', '¡Comprado! Ya lo llevas puesto.'),
          undefined,
          true,
        );
      };
    el.querySelector<HTMLButtonElement>('[data-back]')!.onclick = back;
    navigable(el, { back });
    if (focus) queueMicrotask(() => el.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true }));
  };

  /** Runs a change to the account (wear or buy), then shows the result. */
  const act = async (change: () => Promise<void>, done: string, focus?: string, sale = false) => {
    if (busy) return;
    busy = true;
    try {
      await change();
      message = done;
      if (sale) audio.play('coins');
    } catch (e) {
      message =
        e instanceof ShopError
          ? {
              coins: t('Not enough coins.', 'No tienes monedas suficientes.'),
              owned: t('You already have this colour.', 'Ya tienes este color.'),
              not_for_sale: t('This colour is not for sale.', 'Este color no se vende.'),
            }[e.code]
          : explain(e);
    } finally {
      busy = false;
    }
    render(focus ?? `[data-body="${body}"]`);
  };

  render(`[data-body="${body}"]`);
}
