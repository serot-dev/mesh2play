// Mesh2Play — developed by Serot.Dev — MIT License
// The items in the boxes, and what each runner can get depending on its place: defensive items for
// the leaders, the ones that catch up for those behind. The tables are data checked by the
// library's DropTableSchema, and the roll uses the race's own random generator, so every screen
// draws the same item and nobody can roll again.
import { Rng, seedFrom } from '@mesh2play/core';
import { DropTableSchema, rollDrops, type DropTable } from '@mesh2play/rules';

export const ITEM_IDS = [
  'coins',
  'mine',
  'double',
  'fireball',
  'turbo',
  'comet',
  'seeker',
  'shield',
  'magnet',
  'bolt',
  'swap',
  'star',
  'rocket',
] as const;
export type ItemId = (typeof ITEM_IDS)[number];

/** Where a runner is in the race, for the item tables. */
export type Bucket = 'front' | 'middle' | 'back';

/**
 * Relative weights per place (0 = never). The comet is rare and only for the last ones; the seeker,
 * which goes after the runner just ahead, never for the leaders; the shield, which only helps those
 * with something to lose, mostly for the leaders and never for the last ones. The rocket and the
 * lightning are for the last ones, the star for those behind, and the swap (places with whoever is
 * just ahead) never for the first three places, whatever third they are in.
 */
const WEIGHTS: Record<Bucket, Partial<Record<ItemId, number>>> = {
  front: { coins: 5, mine: 4, double: 2, shield: 4, magnet: 3, swap: 1 },
  middle: {
    coins: 2,
    mine: 4,
    double: 4,
    fireball: 3,
    turbo: 2,
    seeker: 3,
    shield: 1,
    magnet: 2,
    swap: 2,
    star: 1,
  },
  back: {
    mine: 2,
    double: 3,
    fireball: 3,
    turbo: 3,
    comet: 1,
    seeker: 3,
    bolt: 2,
    swap: 2,
    star: 2,
    rocket: 3,
  },
};

/** The places that never get a swap: there is hardly anyone to swap with, or no point. */
export const NO_SWAP = 3;

const table = (b: Bucket, swap: boolean): DropTable =>
  DropTableSchema.parse([
    {
      chance: 10000,
      oneOf: Object.entries(WEIGHTS[b])
        .filter(([item]) => swap || item !== 'swap')
        .map(([item, weight]) => ({ item, weight })),
    },
  ]);

/** The tables, checked once when the game loads: with the swap, and without it for the first places. */
export const TABLES: Record<Bucket, DropTable> = {
  front: table('front', true),
  middle: table('middle', true),
  back: table('back', true),
};
const NO_SWAP_TABLES: Record<Bucket, DropTable> = {
  front: table('front', false),
  middle: table('middle', false),
  back: table('back', false),
};

/**
 * Which third of the race a place is in. With one runner it is the middle; with two, the leader
 * is in front and the other behind.
 */
export function bucketOf(place: number, runners: number): Bucket {
  if (runners <= 1) return 'middle';
  const third = Math.ceil(runners / 3);
  if (place <= third) return 'front';
  if (place > runners - third) return 'back';
  return 'middle';
}

/**
 * The item a box gives. The generator is seeded with the race, the box, the tick and the runner,
 * so the result is the same on every screen and fixed: taking the box again later is a new roll
 * at a new tick, never a repeat of this one. `place` (from 1) keeps the swap from the first places.
 */
export function rollItem(
  seed: number,
  box: number,
  tick: number,
  runner: string,
  bucket: Bucket,
  place = NO_SWAP + 1,
): ItemId {
  const tables = place <= NO_SWAP ? NO_SWAP_TABLES : TABLES;
  const [drop] = rollDrops(tables[bucket], new Rng(seedFrom(seed, 'box', box, tick, runner)));
  return (drop?.item ?? 'coins') as ItemId;
}
