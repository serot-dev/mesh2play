// Mesh2Play — developed by Serot.Dev — MIT License
/** Export and erase, and the password brake. */
import { HubError } from '../client';
import { assert, expectError, type Kit } from './kit';

export async function privacyChecks({ o, check, uniq, user, codeOf }: Kit): Promise<void> {
  await check('erasing the account re-authenticates under the password brake', async () => {
    const { c } = await user();
    for (let i = 0; i < 5; i++) await expectError(c.call('DELETE', '/me', { confirm: 'DELETE', password: `wrong-${i}-password` }), 'invalid_credentials');
    await expectError(c.call('DELETE', '/me', { confirm: 'DELETE', password: 'a-good-password' }), 'locked'); // even the right one, for now
    assert((await c.me()).id.length > 0, 'still there');
  });

  await check('the password brake counts the attempts made at once', async () => {
    const email = `brake${uniq()}@test.dev`;
    await o.client().register(email, 'a-good-password');
    const said = await Promise.all(Array.from({ length: 12 }, (_, i) => codeOf(o.client().login(email, `wrong-${i}-password`))));
    assert(said.filter((x) => x === 'invalid_credentials').length === 5 && said.filter((x) => x === 'locked').length === 7, said.join());
  });

  await check('an erased account leaves its rooms at once', async () => {
    const a = await user(), b = await user(), type = o.rooms ? 'duel' : 'default';
    const { room } = await a.c.createRoom(a.k.publicKey, { type, visibility: 'private' });
    await b.c.joinRoom(b.k.publicKey, { code: room.code });
    await a.c.call('DELETE', '/me', { confirm: 'DELETE', password: 'a-good-password' });
    const left = (await b.c.room(room.id)).room;
    assert(left.owner === b.id && left.members.length === 1, JSON.stringify(left));
  });

  await check('privacy: export and erase my data', async () => {
    const email = `gdpr${uniq()}@test.dev`;
    const c = o.client();
    const acc = (await c.register(email, 'a-good-password')).account;
    await c.save(0, { nickname: 'Ana' });
    await c.sharedPut(`player:${acc.id}`, 'house', 0, { walls: 4 });
    await c.sharedPut(`player:${acc.id}:garden`, 'bed', 0, { roses: 2 });
    const ex = await c.exportMe();
    assert((ex.account as { email: string }).email === email && (ex.save as { data: { nickname: string } }).data.nickname === 'Ana', 'export');
    const sh = ex.shared as { space: string; key: string }[];
    assert(JSON.stringify(sh.map((x) => `${x.space}/${x.key}`)) === JSON.stringify([`player:${acc.id}/house`, `player:${acc.id}:garden/bed`]), `own spaces in the export ${JSON.stringify(sh)}`);
    await expectError(c.deleteMe('wrong-password'), 'invalid_credentials');
    assert((await c.deleteMe('a-good-password')).deleted === true, 'deleted');
    await c.me().then(() => { throw new Error('still logged in'); }, (e) => assert(e instanceof HubError && ['unauthorized', 'banned'].includes(e.code), 'session revoked'));
    await expectError(o.client().login(email, 'a-good-password'), 'invalid_credentials');
    const again = await o.client().register(email, 'a-good-password');
    assert(again.account.id !== acc.id, 'the email is free again (personal data erased)');
    if (o.adminToken) await expectError(o.client().adminBan(o.adminToken, acc.id, false), 'not_found'); // there is no such account
    const other = o.client();
    await other.register(`gdpr-reader${uniq()}@test.dev`, 'a-good-password');
    assert((await other.sharedGet(`player:${acc.id}`, 'house')).version === 0 && (await other.sharedList(`player:${acc.id}:garden`)).entries.length === 0, 'own spaces erased');
  });

  if (o.adminToken) await check('privacy: erasing a seller refunds the bidder; erasing a bidder reopens the auction', async () => {
    const T = o.adminToken!;
    const fund = async (amount: number) => { const u = await user(); await o.client().adminGrant(T, u.id, { add: { gold: amount } }); return u; };
    const seller = await user(), bidder = await fund(500), other = await fund(500);
    const item = async () => { const kind = `vase.${uniq()}`; return (await o.client().adminGrant(T, seller.id, { items: [{ kind }] })).items.find((x) => x.kind === kind)!.uid; };
    const l1 = await seller.c.sell(await item(), { currency: 'gold', amount: 100 }, { auction: { ms: 600_000 } });
    const l2 = await seller.c.sell(await item(), { currency: 'gold', amount: 100 }, { auction: { ms: 600_000 } });
    await bidder.c.bid(l1.id, 150);
    await other.c.bid(l2.id, 120);
    await other.c.call('DELETE', '/me', { confirm: 'DELETE', password: 'a-good-password' });
    const v2 = await seller.c.listing(l2.id);
    assert(v2.status === 'open' && v2.auction?.bid === null && v2.auction.minBid === 100, `the erased bidder's bid is gone ${JSON.stringify(v2.auction)}`);
    assert((await bidder.c.assets()).balances.gold === 350, 'bid held');
    await seller.c.call('DELETE', '/me', { confirm: 'DELETE', password: 'a-good-password' });
    assert((await bidder.c.assets()).balances.gold === 500, 'the bid comes back when the seller is erased');
    assert((await bidder.c.listing(l1.id)).status === 'cancelled', 'and the auction is over');
  });
}
