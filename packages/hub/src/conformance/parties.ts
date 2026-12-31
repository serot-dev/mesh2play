// Mesh2Play — developed by Serot.Dev — MIT License
/** Parties. */
import { assert, expectError, type Kit } from './kit';

export async function partiesChecks({ check, uniq, user }: Kit): Promise<void> {
  await check('parties: invite, join, lead, kick, leave; a party queues as one ticket', async () => {
    const [a, b, c, x] = [await user(), await user(), await user(), await user()];
    const p = await a.c.createParty(3);
    assert(p.leader === a.id && p.members.length === 1 && p.room === `party:${p.id}`, 'created');
    await expectError(b.c.joinParty(p.id), 'not_found'); // not invited
    await expectError(b.c.inviteToParty(c.id), 'not_found'); // b has no party
    await a.c.inviteToParty(b.id);
    await a.c.inviteToParty(c.id);
    assert((await b.c.party()).invites.some((i) => i.party === p.id && i.from === a.id), 'invite seen');
    await b.c.joinParty(p.id);
    await expectError(b.c.inviteToParty(x.id), 'forbidden'); // only the leader
    const full = await c.c.joinParty(p.id);
    assert(full.members.length === 3 && full.members[0] === a.id, 'joined in order');
    await a.c.inviteToParty(x.id);
    await expectError(x.c.joinParty(p.id), 'limit_reached');
    await x.c.blockFriend(a.id);
    await expectError(a.c.inviteToParty(x.id), 'not_found'); // a block
    // The party queues together and meets one more player.
    const q = `conf-${uniq()}`;
    await expectError(b.c.findMatch(q, 4, 0, { party: true }), 'forbidden');
    assert((await a.c.findMatch(q, 4, 0, { party: true })).status === 'waiting', 'party queued');
    assert((await c.c.matchStatus()).status === 'waiting', 'members see the ticket');
    const solo = await user();
    const m = await solo.c.findMatch(q, 4, 50);
    assert(m.status === 'matched' && m.players.length === 4 && [a.id, b.id, c.id].every((id) => m.players.includes(id)), `party + 1 ${JSON.stringify(m)}`);
    // Lead, kick, leave.
    const led = await a.c.promoteInParty(b.id);
    assert(led.leader === b.id, 'promoted');
    const kicked = await b.c.kickFromParty(c.id);
    assert(!kicked.members.includes(c.id) && (await c.c.party()).party === null, 'kicked');
    await b.c.leaveParty();
    assert((await a.c.party()).party!.leader === a.id, 'the next member leads');
    await a.c.leaveParty();
    assert((await a.c.party()).party === null, 'gone');
  });
}
