// Mesh2Play — developed by Serot.Dev — MIT License
/** Friends, blocks and invitations. */
import { assert, expectError, type Kit } from './kit';

export async function friendsChecks({ check, user }: Kit): Promise<void> {
  await check('invites: friends only, one per friend, gone after a block or a dismiss', async () => {
    const a = await user(), b = await user(), c = await user();
    await a.c.requestFriend(b.id);
    await b.c.requestFriend(a.id);
    await a.c.invite(b.id, 'room-one');
    await a.c.invite(b.id, 'room-two'); // replaces the first
    await expectError(c.c.invite(b.id, 'spam'), 'not_found'); // not a friend
    let got = (await b.c.invites()).invites;
    assert(got.length === 1 && got[0]!.from === a.id && got[0]!.room === 'room-two', 'one invite, the newest room');
    assert((await a.c.invites()).invites.length === 0, 'the sender has none');
    await b.c.dismissInvite(a.id);
    assert((await b.c.invites()).invites.length === 0, 'dismissed');
    await a.c.invite(b.id, 'room-three');
    await b.c.blockFriend(a.id);
    got = (await b.c.invites()).invites;
    assert(got.length === 0, 'a block hides invites at once');
    await expectError(a.c.invite(b.id, 'again'), 'not_found');
  });

  await check('friends: request and accept', async () => {
    const a = await user(), b = await user();
    await a.c.requestFriend(b.id);
    assert((await b.c.friends()).friends[0]?.status === 'pending_in', 'pending');
    await b.c.requestFriend(a.id);
    assert((await a.c.friends()).friends[0]?.status === 'friends', 'friends');
  });

  await check('friends: blocking hides you and stops requests', async () => {
    const a = await user(), b = await user();
    await b.c.requestFriend(a.id);
    const blocked = await a.c.blockFriend(b.id);
    assert(blocked.friends.length === 1 && blocked.friends[0]!.status === 'blocked', 'blocked is listed for the blocker');
    assert((await b.c.friends()).friends.length === 0, 'the blocked player sees nothing (not even the block)');
    await expectError(b.c.requestFriend(a.id), 'not_found'); // looks like an unknown account
    await expectError(a.c.requestFriend(b.id), 'not_found'); // unblock first
    // No trade offers either way: asking a blocked player for 1 gold cost the harasser nothing.
    await expectError(b.c.offerTrade({ to: a.id, give: {}, get: { currency: { gold: 1 } } }), 'not_found');
    await expectError(a.c.offerTrade({ to: b.id, give: {}, get: { currency: { gold: 1 } } }), 'not_found');
    await a.c.removeFriend(b.id);
    await b.c.requestFriend(a.id);
    assert((await a.c.friends()).friends[0]?.status === 'pending_in', 'unblocked');
  });
}
