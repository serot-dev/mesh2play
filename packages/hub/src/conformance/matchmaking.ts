// Mesh2Play — developed by Serot.Dev — MIT License
/** Matchmaking. */
import { assert, expectError, type Kit } from './kit';

export async function matchmakingChecks({ check, uniq, user }: Kit): Promise<void> {
  await check('matchmaking: close skills meet, far ones wait, blocks are respected, cancel leaves', async () => {
    // A player nobody is close to never holds up the others behind it.
    const q0 = `conf-${uniq()}`;
    const [loner, p1, p2] = [await user(), await user(), await user()];
    await loner.c.findMatch(q0, 2, 900_000);
    await p1.c.findMatch(q0, 2, 10);
    assert((await p2.c.findMatch(q0, 2, 20)).status === 'matched' && (await loner.c.matchStatus()).status === 'waiting', 'p1 and p2 meet past the loner');
    const q = `conf-${uniq()}`;
    const [a, b, c, d] = [await user(), await user(), await user(), await user()];
    assert((await a.c.findMatch(q, 2, 1000)).status === 'waiting', 'alone: waiting');
    assert((await b.c.findMatch(q, 2, 5000)).status === 'waiting', 'too far in skill: waiting');
    const ac = await c.c.findMatch(q, 2, 1050);
    const bd = await d.c.findMatch(q, 2, 5020);
    const am = await a.c.matchStatus();
    assert(ac.status === 'matched' && am.status === 'matched' && ac.room === am.room && ac.room.startsWith('match:'), `a and c ${JSON.stringify([ac, am])}`);
    assert(ac.status === 'matched' && JSON.stringify(ac.players) === JSON.stringify([a.id, c.id].sort()), 'players, sorted');
    assert(bd.status === 'matched' && ac.status === 'matched' && bd.room !== ac.room, 'b and d in their own match');
    const q2 = `conf-${uniq()}`;
    const [e, f, g] = [await user(), await user(), await user()];
    await e.c.blockFriend(f.id);
    await e.c.findMatch(q2, 2);
    assert((await f.c.findMatch(q2, 2)).status === 'waiting', 'a block keeps two players apart');
    // g meets whichever of e and f is first in the queue; the other one keeps waiting.
    const gm = await g.c.findMatch(q2, 2);
    const [es, fs] = [await e.c.matchStatus(), await f.c.matchStatus()];
    assert(gm.status === 'matched' && [es, fs].filter((x) => x.status === 'waiting').length === 1, `g meets one of them ${JSON.stringify([gm, es, fs])}`);
    const left = es.status === 'waiting' ? e : f;
    await expectError(left.c.matchRoom(left.k.publicKey, 'duel'), 'not_found'); // no match yet
    await left.c.cancelMatch();
    assert((await left.c.matchStatus()).status === 'none', 'cancelled');
    await expectError(left.c.findMatch(q2, 1), 'bad_request');
  });
}
