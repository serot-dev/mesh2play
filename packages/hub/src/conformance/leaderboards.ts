// Mesh2Play — developed by Serot.Dev — MIT License
/** Leaderboards. */
import { canonicalJson } from '@mesh2play/core';
import { generateKeyPair, signBatch, type Receipt } from '@mesh2play/proof';
import { assert, type Kit } from './kit';

export async function leaderboardsChecks({ o, check, uniq, user, judge }: Kit): Promise<void> {
  await check('leaderboards: an erased account leaves them (scored by account id or by key)', async () => {
    const members = [await judge(), await judge(), await judge()];
    const keys = members.map((m) => m.k.publicKey);
    const gone = await user();
    const board = `erase-${uniq()}`;
    const batch: Receipt[] = [gone.id, gone.k.publicKey, 'someone-else'].map((player, i) => ({ kind: 'score', player, data: { board, score: 50 - i }, sector: 3, tick: 7 + i, checkpoint: `cp-${board}`, value: 1 }));
    await members[0]!.c.submitBatch({ receipts: batch, signatures: members.map((m) => signBatch(m.k.secretKey, m.k.publicKey, batch)), members: keys });
    assert((await members[0]!.c.leaderboard(board)).entries.length === 2, 'its best, and the other');
    await gone.c.deleteMe('a-good-password');
    const { entries } = await members[0]!.c.leaderboard(board);
    assert(JSON.stringify(entries) === JSON.stringify([{ player: 'someone-else', score: 48 }]), `after erasure ${JSON.stringify(entries)}`);
  });

  if (o.lowerBoards) await check('leaderboards where the lowest score wins (lap times)', async () => {
    const a = await user(), b = await user(), j = [await judge(), await judge(), await judge()];
    const board = `laps.${uniq()}`;
    const post = async (player: string, score: number) => {
      const r: Receipt = { kind: 'score', player, data: { board, score }, sector: 1, tick: 1, checkpoint: `lap-${uniq()}`, value: 1 };
      await j[0]!.c.submitBatch({ receipts: [r], members: j.map((x) => x.k.publicKey), signatures: j.map((x) => signBatch(x.k.secretKey, x.k.publicKey, [r])) });
    };
    await post(a.id, 6200); await post(a.id, 5900); await post(a.id, 6100); await post(b.id, 6000);
    const { entries } = await a.c.leaderboard(board);
    assert(entries.map((e) => `${e.player === a.id ? 'a' : 'b'}:${e.score}`).join() === 'a:5900,b:6000', `best (lowest) time first: ${JSON.stringify(entries)}`);
  });

  if (o.sumBoards) await check('leaderboards that add up (kills): each receipt once, only whole numbers from 1 to 10^12', async () => {
    const a = await user(), b = await user(), j = [await judge(), await judge(), await judge()];
    const board = `kills.${uniq()}`;
    const post = async (player: string, score: unknown, r: Receipt = { kind: 'score', player, data: { board, score }, sector: 1, tick: 1, checkpoint: `kill-${uniq()}`, value: 1 }) => {
      await j[0]!.c.submitBatch({ receipts: [r], members: j.map((x) => x.k.publicKey), signatures: j.map((x) => signBatch(x.k.secretKey, x.k.publicKey, [r])) });
      return r;
    };
    const first = await post(a.id, 3);
    await post(a.id, 5); await post(b.id, 7);
    // The same receipt again, and what is not a whole number from 1 to 10^12: nothing more.
    await post(a.id, 3, first);
    for (const bad of [0, -5, 1.5, 2e12, '9']) await post(a.id, bad);
    const { entries } = await a.c.leaderboard(board);
    assert(entries.map((e) => `${e.player === a.id ? 'a' : 'b'}:${e.score}`).join() === 'a:8,b:7', `added up: ${JSON.stringify(entries)}`);
  });

  if (o.adminToken) await check('leaderboards: one row for each player, whichever of its devices it played on, with the name of its first character; and where the one that asks is, on the list or not', async () => {
    const members = [await judge(), await judge(), await judge()], keys = members.map((m) => m.k.publicKey), board = `devices-${uniq()}`;
    const p = await user(), q = await user(), phone = generateKeyPair(), name = `L${uniq()}`.slice(0, 20);
    await p.c.registerKey(phone.secretKey, phone.publicKey);
    await p.c.createCharacter(name);
    await p.c.createCharacter(`Z${uniq()}`.slice(0, 20));
    const batch: Receipt[] = [[p.k.publicKey, 40], [phone.publicKey, 70], [p.id, 50], [q.k.publicKey, 60]].map(([player, score], i) => ({ kind: 'score', player: String(player), data: { board, score }, sector: 4, tick: i, checkpoint: `cp-${board}`, value: 1 }));
    const r = await members[0]!.c.submitBatch({ receipts: batch, signatures: members.map((m) => signBatch(m.k.secretKey, m.k.publicKey, batch)), members: keys });
    assert(r.results.every((x) => x.status === 'final'), `statuses ${r.results.map((x) => x.status)}`);
    assert(canonicalJson(await q.c.leaderboard(board, 1)) === canonicalJson({ entries: [{ player: p.id, score: 70, name }], mine: { score: 60, place: 2 } }), `one row, its best (${JSON.stringify(await q.c.leaderboard(board, 1))})`);
    assert(canonicalJson(await p.c.leaderboard(board)) === canonicalJson({ entries: [{ player: p.id, score: 70, name }, { player: q.id, score: 60 }], mine: { score: 70, place: 1 } }), 'both, and it is the first');
    assert((await members[0]!.c.leaderboard(board)).mine === undefined, 'nothing for one with no score');
  });
}
