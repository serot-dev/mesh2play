// Mesh2Play — developed by Serot.Dev — MIT License
/** The code of the "Drops and loot" recipe, played: what a boss gives to those that fought it, and what it leaves on the ground. */
import { seedFrom } from '@mesh2play/core';
import { type DropTable } from '@mesh2play/core';
import { distributeLoot, lootGrants, pickUpError, pickedUp, type GroundDrop, type LootAward } from '../../../examples/game-kit';
import { shared, type World } from 'mesh2play';
import { describe, expect, it } from 'vitest';
import { play, setup } from './players.js';

type Boss = { fight: number; hp: number; damage: Record<string, number>; ground: GroundDrop[]; taken: LootAward[] };

const forEach: DropTable = [{ item: 'gold', chance: 10000, min: 200, max: 400 }];
const forOne: DropTable = [{ chance: 10000, oneOf: [{ item: 'crown', weight: 1 }, { item: 'cape', weight: 3 }] }];

/** Who gets what: the same on every member of the committee. */
const lootOf = (b: Boss, onGround = false) => distributeLoot({
  id: `boss-7:${b.fight}`,
  seed: seedFrom('boss-7', b.fight),
  participants: Object.entries(b.damage).map(([id, contribution]) => ({ id, contribution })),
  personal: forEach,
  shared: forOne,
  assign: 'top',
  minShareBp: 300,
  onGround,
});

const gifts = (awards: LootAward[]) => lootGrants({ awards }, { currencies: ['gold'] });

const boss = (onGround: boolean) => shared<Boss, string>({
  importance: 'high',
  spawn: () => ({ fight: 1, hp: 100, damage: {}, ground: [], taken: [] }),
  step: (b, actions, _near, ctx) => {
    let { hp, ground, taken } = b;
    const damage = { ...b.damage };
    for (const [player, n] of ctx.added) if (hp > 0) {
      hp = Math.max(0, hp - n);
      damage[player] = (damage[player] ?? 0) + n;
    }
    const now = { ...b, hp, damage, taken };
    if (b.hp > 0 && hp === 0) ground = lootOf(now, onGround).ground;
    for (const a of actions) {
      const drop = ground.find((d) => d.uid === a.data);
      if (pickUpError(drop, a.by)) ctx.refuse(a); // not there, or somebody else's
      else {
        taken = [...taken, pickedUp(drop!, a.by)];
        ground = ground.filter((d) => d !== drop);
      }
    }
    return { ...now, ground, taken };
  },
  gives: (before, after) => [
    ...(!onGround && before.hp > 0 && after.hp === 0 ? gifts(lootOf(after).awards).map((g) => ({ id: `boss-7:${after.fight}:${g.player}`, player: g.player, ...g.data })) : []),
    ...after.taken.slice(before.taken.length).map((t) => ({ id: t.uid, player: t.player, ...gifts([t])[0]!.data })),
  ],
});

/** Plays until `ok`, 15 s at most (a busy machine takes longer to get there). */
async function until(ws: World[], ok: () => boolean | Promise<boolean>): Promise<void> {
  for (const end = Date.now() + 15_000; !(await ok()) && Date.now() < end; ) await play(ws, 200);
}

describe('the drops recipe', () => {
  const party = async (kind: ReturnType<typeof boss>) => {
    const { join } = setup();
    const a = await join({ account: true, things: { boss: kind }, room: { create: { type: 'party', visibility: 'private' } } }), ws: World[] = [a];
    for (let i = 0; i < 3; i++) ws.push(await join({ account: true, things: { boss: kind }, room: { join: a.room!.code } }));
    const bosses = ws.map((w) => w.shared<Boss, string>('boss'));
    await until(ws, () => bosses.every((b) => b.leader && b.members.length === 3 && b.leader === bosses[0]!.leader));
    // The third does most of it; the fourth, nothing.
    bosses[0]!.add(20);
    bosses[1]!.add(30);
    bosses[2]!.add(60);
    await until(ws, () => bosses.every((b) => b.state.hp === 0));
    return { ws, bosses, holds: () => Promise.all(ws.map(async (w) => { const x = await w.hub.assets(); return { gold: x.balances.gold ?? 0, items: x.items.map((i) => i.kind) }; })) };
  };

  it('gold for each that fought and the crown or the cape for the one that did most, in the hub once; nothing for the one that did nothing', async () => {
    const { ws, holds } = await party(boss(false));
    await until(ws, async () => (await holds()).slice(0, 3).every((h) => h.gold > 0));
    await play(ws, 500); // (what would come twice, or for the fourth)
    const all = await holds();
    for (const h of all.slice(0, 3)) expect(h.gold).toBeGreaterThanOrEqual(200);
    expect(all[3]).toEqual({ gold: 0, items: [] });
    expect(all.map((h) => h.items.length)).toEqual([0, 0, 1, 0]);
    expect(['crown', 'cape']).toContain(all[2]!.items[0]);
    for (const w of ws) await w.leave();
  }, 30_000);

  it('on the ground: each picks up its own, once; what is another\'s, or already taken, is refused', async () => {
    const { ws, bosses, holds } = await party(boss(true));
    const mine = (i: number) => bosses[i]!.state.ground.filter((d) => d.owner === ws[i]!.me);
    const [prize] = mine(2).filter((d) => d.item !== 'gold'), [gold] = mine(0);
    expect((await holds()).every((h) => !h.gold && !h.items.length)).toBe(true);
    const tries = [bosses[3]!.attempt('pick', prize!.uid), bosses[2]!.attempt('pick', prize!.uid), bosses[2]!.attempt('pick', prize!.uid), bosses[0]!.attempt('pick', gold!.uid)];
    await until(ws, async () => { const all = await holds(); return all[0]!.gold > 0 && all[2]!.items.length > 0; });
    const how = await Promise.all(tries.map((t) => t.outcome));
    expect(how[0]).toBe('conflict');
    expect(how.slice(1, 3).sort()).toEqual(['confirmed', 'conflict']);
    expect(how[3]).toBe('confirmed');
    const all = await holds();
    expect(all.map((h) => [h.gold > 0, h.items.length])).toEqual([[true, 0], [false, 0], [false, 1], [false, 0]]);
    for (const w of ws) await w.leave();
  }, 30_000);
});
