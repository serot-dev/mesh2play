// Mesh2Play — developed by Serot.Dev — MIT License
// The colours (skins) of each body. Every body has three free colours, nine sold in the shop for the
// coins won racing, and three medal colours that cannot be bought: bronze, silver and gold, earned by
// finishing on the podium (top 3, top 2, first) on every circuit with that body, whatever colour it
// wore. A colour is only a look: it changes nothing in the race.
import { BODY_IDS, type BodyId } from './bodies';
import { TRACKS } from '../tracks';

/** Colours per body: the free ones first, then the shop's, then the medals. */
export const FREE_PALETTES = 3;
export const SHOP_PALETTES = 9;
export const MEDALS = ['bronze', 'silver', 'gold'] as const;
export type Medal = (typeof MEDALS)[number];
export const PALETTE_COUNT = FREE_PALETTES + SHOP_PALETTES + MEDALS.length;

/** Prices of the shop's colours, in coins, in their order. */
export const SHOP_PRICES: readonly number[] = [100, 150, 200, 250, 300, 400, 500, 600, 800];

/** The worst place on every circuit that earns each medal colour. */
export const MEDAL_PLACE: Record<Medal, number> = { bronze: 3, silver: 2, gold: 1 };

/** What a colour is: free, sold in the shop, or earned. */
export type PaletteKind = 'free' | 'shop' | 'medal';

export function paletteKind(palette: number): PaletteKind {
  return palette < FREE_PALETTES ? 'free' : palette < FREE_PALETTES + SHOP_PALETTES ? 'shop' : 'medal';
}

/** The price of a shop colour, or null for the others. */
export const priceOf = (palette: number): number | null =>
  paletteKind(palette) === 'shop' ? SHOP_PRICES[palette - FREE_PALETTES]! : null;

/** The medal a colour stands for, or null. */
export const medalOf = (palette: number): Medal | null =>
  paletteKind(palette) === 'medal' ? MEDALS[palette - FREE_PALETTES - SHOP_PALETTES]! : null;

/** The colour of a medal. */
export const medalPalette = (m: Medal): number => FREE_PALETTES + SHOP_PALETTES + MEDALS.indexOf(m);

/** A bought colour's key in the profile. */
export const skinKey = (body: BodyId, palette: number): string => `${body}:${palette}`;

/** What the colours depend on: the coins, the colours bought, and the best place per body and circuit. */
export interface Wardrobe {
  coins: number;
  /** Colours bought, as `body:palette`. */
  owned: string[];
  /** Best place (1 = first) reached at the finish with each body on each circuit, in races with rivals. */
  podium: Partial<Record<BodyId, Record<string, number>>>;
}

/** How many circuits the body has finished within `place` (for "2 of 5" on a medal). */
export function medalProgress(w: Wardrobe, body: BodyId, medal: Medal): number {
  const best = w.podium[body] ?? {};
  return TRACKS.filter((t) => (best[t.id] ?? Infinity) <= MEDAL_PLACE[medal]).length;
}

/** Whether a medal colour is earned: the place it asks for on every circuit, with that body. */
export const medalEarned = (w: Wardrobe, body: BodyId, medal: Medal): boolean =>
  medalProgress(w, body, medal) === TRACKS.length;

/** The medal colours earned in `after` that were not yet in `before` (a race can earn several at once). */
export function newMedals(before: Wardrobe, after: Wardrobe): { body: BodyId; medal: Medal }[] {
  const out: { body: BodyId; medal: Medal }[] = [];
  for (const body of BODY_IDS)
    for (const medal of MEDALS)
      if (medalEarned(after, body, medal) && !medalEarned(before, body, medal)) out.push({ body, medal });
  return out;
}

/** Whether this player may wear a colour on a body. */
export function canWear(w: Wardrobe, body: BodyId, palette: number): boolean {
  if (!Number.isInteger(palette) || palette < 0 || palette >= PALETTE_COUNT) return false;
  const kind = paletteKind(palette);
  if (kind === 'free') return true;
  if (kind === 'shop') return w.owned.includes(skinKey(body, palette));
  return medalEarned(w, body, medalOf(palette)!);
}

/** The colours this player may wear on a body, in order. */
export const wearable = (w: Wardrobe, body: BodyId): number[] =>
  Array.from({ length: PALETTE_COUNT }, (_, p) => p).filter((p) => canWear(w, body, p));

/** Why a colour cannot be bought. */
export class ShopError extends Error {
  constructor(readonly code: 'not_for_sale' | 'owned' | 'coins') {
    super(code);
  }
}

/**
 * Buys a shop colour: the coins go down by its price and the colour is the player's for good. Only
 * shop colours are for sale, once each, and only with enough coins. Returns the new wardrobe.
 */
export function buy<W extends Wardrobe>(w: W, body: BodyId, palette: number): W {
  const price = priceOf(palette);
  if (price === null || !BODY_IDS.includes(body)) throw new ShopError('not_for_sale');
  const key = skinKey(body, palette);
  if (w.owned.includes(key)) throw new ShopError('owned');
  if (w.coins < price) throw new ShopError('coins');
  return { ...w, coins: w.coins - price, owned: [...w.owned, key] };
}

/** Reads the bought colours of a saved profile: only real shop colours, each once. */
export function readOwned(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const ok = new Set<string>();
  for (const k of v) {
    if (typeof k !== 'string') continue;
    const [body, p] = k.split(':');
    const palette = Number(p);
    if (BODY_IDS.includes(body as BodyId) && paletteKind(palette) === 'shop' && Number.isInteger(palette))
      ok.add(skinKey(body as BodyId, palette));
  }
  return [...ok];
}

/** Reads the best places of a saved profile: known bodies and circuits, places from 1 to 8. */
export function readPodium(v: unknown): Wardrobe['podium'] {
  const out: Wardrobe['podium'] = {};
  if (!v || typeof v !== 'object') return out;
  for (const body of BODY_IDS) {
    const per = (v as Record<string, unknown>)[body];
    if (!per || typeof per !== 'object') continue;
    for (const t of TRACKS) {
      const place = (per as Record<string, unknown>)[t.id];
      if (Number.isInteger(place) && (place as number) >= 1 && (place as number) <= 8)
        (out[body] ??= {})[t.id] = place as number;
    }
  }
  return out;
}
