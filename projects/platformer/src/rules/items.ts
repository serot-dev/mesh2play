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
] as const;
export type ItemId = (typeof ITEM_IDS)[number];

/** Where a runner is in the race, for the item tables. */
export type Bucket = 'front' | 'middle' | 'back';

/**
 * Relative weights per place (0 = never). The comet is rare and only for the last ones; the seeker,
 * which goes after the runner just ahead, never for the leaders; the shield, which only helps those
 * with something to lose, mostly for the leaders and never for the last ones.
 */
const WEIGHTS: Record<Bucket, Partial<Record<ItemId, number>>> = {
  front: { coins: 5, mine: 4, double: 2, shield: 4 },
  middle: { coins: 2, mine: 4, double: 5, fireball: 3, turbo: 2, seeker: 3, shield: 1 },
  back: { mine: 2, double: 4, fireball: 3, turbo: 5, comet: 1, seeker: 3 },
};

const table = (b: Bucket): DropTable =>
  DropTableSchema.parse([
    { chance: 10000, oneOf: Object.entries(WEIGHTS[b]).map(([item, weight]) => ({ item, weight })) },
  ]);

/** The tables, checked once when the game loads. */
export const TABLES: Record<Bucket, DropTable> = {
  front: table('front'),
  middle: table('middle'),
  back: table('back'),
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
 * at a new tick, never a repeat of this one.
 */
export function rollItem(seed: number, box: number, tick: number, runner: string, bucket: Bucket): ItemId {
  const [drop] = rollDrops(TABLES[bucket], new Rng(seedFrom(seed, 'box', box, tick, runner)));
  return (drop?.item ?? 'coins') as ItemId;
}
