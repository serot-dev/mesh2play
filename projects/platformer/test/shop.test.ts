// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { BODY_IDS } from '../src/rules/bodies';
import {
  FREE_PALETTES,
  MEDALS,
  PALETTE_COUNT,
  SHOP_PALETTES,
  SHOP_PRICES,
  ShopError,
  buy,
  canWear,
  medalEarned,
  medalPalette,
  medalProgress,
  newMedals,
  paletteKind,
  priceOf,
  wearable,
  type Wardrobe,
} from '../src/rules/skins';
import { addRace, merge, newProfile, readProfile } from '../src/app/profile';
import { newBot, type Bot } from '../src/rules/room';
import { TRACKS } from '../src/tracks';

const empty = (coins = 0): Wardrobe => ({ coins, owned: [], podium: {} });

describe('the colours', () => {
  it('each body has 3 free colours, 9 for sale and 3 medal ones, each priced or earned', () => {
    expect(FREE_PALETTES).toBe(3);
    expect(SHOP_PALETTES).toBe(9);
    expect(PALETTE_COUNT).toBe(15);
    expect(SHOP_PRICES).toHaveLength(SHOP_PALETTES);
    expect([...SHOP_PRICES].sort((a, b) => a - b)).toEqual([...SHOP_PRICES]); // cheapest first
    for (let p = 0; p < PALETTE_COUNT; p++) {
      const kind = paletteKind(p);
      expect(priceOf(p) !== null, `${p}`).toBe(kind === 'shop');
    }
    expect(MEDALS.map(medalPalette)).toEqual([12, 13, 14]);
    for (const body of BODY_IDS) expect(wearable(empty(), body)).toEqual([0, 1, 2]);
  });

  it('a shop colour costs its price once; it cannot be bought twice or without the coins', () => {
    let w = empty(260);
    w = buy(w, 'tall', 3); // 100
    expect(w.coins).toBe(160);
    expect(canWear(w, 'tall', 3)).toBe(true);
    expect(canWear(w, 'short', 3)).toBe(false); // bought for one body only
    expect(() => buy(w, 'tall', 3)).toThrow(ShopError);
    expect(() => buy(w, 'tall', 11)).toThrowError(/coins/); // 800
    expect(() => buy(w, 'tall', 5)).toThrowError(/coins/); // 200 with 160: the balance never goes below zero
    w = buy(w, 'tall', 4); // 150
    expect(w.coins).toBe(10);
    expect(w.owned).toEqual(['tall:3', 'tall:4']);
  });

  it('free and medal colours are never sold', () => {
    const rich = empty(1_000_000);
    for (const p of [0, 1, 2, 12, 13, 14, 15, -1])
      expect(() => buy(rich, 'short', p)).toThrowError(/not_for_sale/);
  });

  it('medal colours: bronze for the top 3 on every circuit with that body, silver top 2, gold first', () => {
    const podium = (place: number, skip = 0) =>
      Object.fromEntries(TRACKS.slice(skip).map((t) => [t.id, place]));
    const w: Wardrobe = { coins: 0, owned: [], podium: { heavy: podium(2) } };
    expect(medalEarned(w, 'heavy', 'bronze')).toBe(true);
    expect(medalEarned(w, 'heavy', 'silver')).toBe(true);
    expect(medalEarned(w, 'heavy', 'gold')).toBe(false);
    expect(medalEarned(w, 'tall', 'bronze')).toBe(false); // another body's places do not count
    expect(canWear(w, 'heavy', medalPalette('silver'))).toBe(true);
    expect(canWear(w, 'heavy', medalPalette('gold'))).toBe(false);
    const almost: Wardrobe = { coins: 0, owned: [], podium: { short: podium(1, 1) } };
    expect(medalProgress(almost, 'short', 'gold')).toBe(TRACKS.length - 1);
    expect(medalEarned(almost, 'short', 'gold')).toBe(false); // one circuit missing
  });

  it('a race on the podium counts for its body and circuit; alone, or not finishing, it does not', () => {
    let p = newProfile();
    p = addRace(p, { track: 'castle', body: 'short', place: 1, players: 1, time: 7000, coins: 0 });
    expect(p.podium).toEqual({}); // alone: no rival
    p = addRace(p, { track: 'castle', body: 'short', place: 2, players: 4, time: -1, coins: 0 });
    expect(p.podium).toEqual({}); // did not finish
    p = addRace(p, { track: 'castle', body: 'short', place: 3, players: 4, time: 7000, coins: 6 });
    p = addRace(p, { track: 'castle', body: 'short', place: 1, players: 4, time: 6900, coins: 10 });
    p = addRace(p, { track: 'castle', body: 'short', place: 2, players: 4, time: 6950, coins: 8 });
    expect(p.podium).toEqual({ short: { castle: 1 } }); // the best place stays
  });

  it('a saved profile keeps only colours it may wear, and a guest keeps its colours when it saves its progress', () => {
    const cloud = { ...newProfile(), coins: 50, owned: ['tall:4'], podium: { tall: { castle: 3 } } };
    const guest = {
      ...newProfile(),
      coins: 20,
      owned: ['tall:4', 'short:7'],
      podium: { tall: { castle: 1, jungle: 2 } },
    };
    const m = merge(cloud, guest);
    expect(m.coins).toBe(70);
    expect(m.owned.sort()).toEqual(['short:7', 'tall:4']);
    expect(m.podium).toEqual({ tall: { castle: 1, jungle: 2 } });
    expect(readProfile({ ...m, body: 'short', palette: 7 }).palette).toBe(7);
    expect(readProfile({ ...m, body: 'short', palette: 8 }).palette).toBe(0); // not bought
  });

  it('a race can unlock several medal colours at once, and each is announced once', () => {
    const all = (place: number) => Object.fromEntries(TRACKS.map((tr) => [tr.id, place]));
    const before: Wardrobe = { coins: 0, owned: [], podium: { tall: { ...all(1), [TRACKS[0]!.id]: 4 } } };
    const after: Wardrobe = { coins: 0, owned: [], podium: { tall: all(1) } };
    expect(newMedals(before, after)).toEqual([
      { body: 'tall', medal: 'bronze' },
      { body: 'tall', medal: 'silver' },
      { body: 'tall', medal: 'gold' },
    ]);
    expect(newMedals(after, after)).toEqual([]); // nothing new the next time
    // A race that only improves bronze to silver announces silver alone.
    const bronze: Wardrobe = { coins: 0, owned: [], podium: { short: all(3) } };
    const silver: Wardrobe = { coins: 0, owned: [], podium: { short: all(2) } };
    expect(newMedals(bronze, silver)).toEqual([{ body: 'short', medal: 'silver' }]);
  });

  it('bots wear the free colours only', () => {
    let bots: Bot[] = [];
    for (let i = 0; i < 7; i++) bots = [...bots, newBot(bots, 'easy')];
    for (const b of bots) expect(b.palette).toBeLessThan(FREE_PALETTES);
  });
});
