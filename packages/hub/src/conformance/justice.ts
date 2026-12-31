// Mesh2Play — developed by Serot.Dev — MIT License
/** Reports, verdicts, appeals and reputation. */
import { canonicalJson } from '@mesh2play/core';
import { HubError, verifyBans } from '../client';
import { bannedBy } from '../justice';
import { assert, expectError, type Kit } from './kit';

export async function justiceChecks({ o, check, user, judge, grant }: Kit): Promise<void> {
  await check('reputation: reports, no self-rating', async () => {
    const a = await judge(), b = await user();
    assert((await a.c.report(b.k.publicKey, 'agree', 'checkpoint ok')).recorded, 'recorded');
    assert((await a.c.node(b.k.publicKey)).reputation === 1, 'agree +1');
    await expectError(b.c.report(b.k.publicKey, 'agree', 'me'), 'forbidden');
  });

  if (o.adminToken) await check('justice: reports are hints for the staff; a verdict says why, may be appealed once (banned too), and gives everything back if it was wrong', async () => {
    const T = o.adminToken, admin = o.client();
    const good = await user(), witness = await judge(), others = [await user(), await user()];
    const about = async () => (await admin.adminReports(T)).accounts.find((x) => x.account === good.id);
    // Said again, a report replaces itself; by key or by account it is the same player's.
    for (let i = 0; i < 3; i++) await witness.c.report(good.k.publicKey, 'fault', `shared boss: tick ${i}`);
    for (const x of others) await x.c.report(good.id, 'cheating', 'too fast');
    await expectError(good.c.report(good.id, 'other', 'me'), 'forbidden');
    assert((await witness.c.report('f'.repeat(64), 'abuse', 'nobody')).recorded === false, 'nobody there');
    await expectError(witness.c.report(good.id, 'dissent' as never, 'x'), 'bad_request');
    await expectError(witness.c.report(good.id, 'other', 'é'.repeat(501)), 'bad_request');
    await witness.c.report(others[0]!.id, 'other', 'é'.repeat(500));
    const said = (await about())!;
    assert(said.total === 3 && said.standing === 1 && canonicalJson(said.kinds) === '{"cheating":2,"fault":1}' && said.verdicts === 0 && said.latest.length === 3, `three reports (${JSON.stringify(said)})`);
    assert(said.latest.find((x) => x.kind === 'fault')?.detail === 'shared boss: tick 2' && said.latest.find((x) => x.kind === 'fault')?.standing === true, 'the last it said');
    await expectError(good.c.adminReports(), 'forbidden');
    const sent = await witness.c.exportMe();
    assert((sent.reports as { account: string; detail: string }[]).some((x) => x.account === good.id && x.detail === 'shared boss: tick 2'), 'in the export of who said it');
    // Nothing there: the reports go, and nothing happened to the player.
    assert((await admin.adminVerdict(T, { account: good.id, kind: 'clean' })).closed === 3 && !(await about()), 'closed');
    assert(!(await good.c.me()).banned && (await good.c.verdicts(good.k)).verdicts.length === 0, 'and nothing else');

    // Found cheating: banned, its reputation gone, what it won undone; an axe a friend had paid for stays with the friend.
    await grant(good.id, { add: { gold: 7 } });
    const won = await grant(good.id, { add: { gold: 100 }, items: [{ kind: 'weapon.sword' }, { kind: 'armor.shield', attrs: { block: 5 } }, { kind: 'weapon.axe' }] });
    const buyer = await user();
    await grant(buyer.id, { add: { gold: 50 } });
    await buyer.c.buyListing((await good.c.sell(`${won}:2`, { currency: 'gold', amount: 30 })).id);
    const paid = (await good.c.assets()).balances.gold! - 107;
    await grant(good.id, { remove: { gold: 107 + paid } }, 'consume'); // it spent it all: the sale cannot be undone
    await admin.adminTrust(T, witness.k.publicKey, true);
    await witness.c.report(good.k.publicKey, 'agree', 'before');
    await witness.c.report(good.k.publicKey, 'cheating', 'and now');
    await expectError(admin.adminVerdict(T, { account: good.id, kind: 'cheating' } as never), 'bad_request'); // it must say why
    await expectError(admin.adminVerdict(T, { account: good.id, kind: 'cheating', reason: 'x', until: 5 }), 'bad_request');
    const { verdict, closed, undo } = await admin.adminVerdict(T, { account: good.id, kind: 'cheating', reason: 'Signed loot it never won', until: 0, undo: { receipts: [won] } });
    assert(closed === 1 && verdict!.status === 'stands' && verdict!.until === 0 && verdict!.undone === 1 && !('points' in verdict!) && undo?.undone[0]?.id === won && undo.kept.length === 1, `judged (${JSON.stringify({ verdict, undo })})`);
    for (const on of [() => good.c.me(), () => o.client().login(good.email, good.password)]) await on().then(() => assert(false, 'let in'), (e) => assert(e instanceof HubError && e.code === 'banned' && e.more.account === good.id, 'told it is banned, and which account'));
    assert((await witness.c.node(good.k.publicKey)).reputation === -999, 'its reputation');
    assert((await buyer.c.assets()).items.some((x) => x.uid === `${won}:2`), 'what a friend paid for stays');
    // Who may not play, signed: anybody may check it, whoever brings it.
    const key = await admin.hubKey(), list = await admin.bans(), t = (await admin.health()).time;
    assert(verifyBans(key, list) && bannedBy(list, good.k.publicKey, t) && !bannedBy(list, buyer.k.publicKey, t), 'on the signed list');
    assert(!verifyBans(key, { ...list, bans: list.bans.slice(1) }) && !JSON.stringify(list).includes(good.k.publicKey.slice(0, 32)), 'not with a name taken out; and it does not tell the keys');
    const same = await admin.bans(list), raw = await admin.call<Record<string, unknown>>('GET', `/bans?have=${list.at}`);
    assert(verifyBans(key, same) && same.bans.length === list.bans.length && !('bans' in raw), 'not sent again while it is the same');
    // It cannot sign in, and reads why and appeals with its device key; once, and nobody in its name.
    const at = (await admin.health()).time;
    const mine = (await good.c.verdicts(good.k, undefined, at)).verdicts;
    assert(mine.length === 1 && mine[0]!.reason === 'Signed loot it never won' && mine[0]!.by === '', 'it reads why, not who');
    await expectError(good.c.verdicts({ ...others[0]!.k, publicKey: good.k.publicKey }, undefined, at), 'unauthorized');
    await expectError(good.c.verdicts(good.k, undefined, at - 600_000), 'unauthorized');
    await expectError(others[0]!.c.verdicts(others[0]!.k, { verdict: mine[0]!.id, text: 'let him in' }, at), 'not_found');
    await expectError(admin.adminAppeal(T, mine[0]!.id, true), 'conflict'); // nothing to answer yet
    // Something else it had won goes with the same verdict; nothing of another account does.
    const more = await grant(good.id, { items: [{ kind: 'pet.fox' }] }), other = await grant(buyer.id, { add: { gold: 1 } });
    await expectError(admin.adminUndo(T, { receipts: [other], verdict: mine[0]!.id }), 'bad_request');
    await expectError(admin.adminUndo(T, { receipts: [more], verdict: 'nope' }), 'not_found');
    await admin.adminUndo(T, { receipts: [more], verdict: mine[0]!.id, preview: true });
    await admin.adminUndo(T, { receipts: [more], verdict: mine[0]!.id });
    const asked = await good.c.verdicts(good.k, { verdict: mine[0]!.id, text: 'It was the lag.' }, at);
    assert(asked.verdicts[0]!.appeal?.text === 'It was the lag.', 'appealed');
    await expectError(good.c.verdicts(good.k, { verdict: mine[0]!.id, text: 'Please' }, at), 'conflict');
    assert((await admin.adminVerdicts(T, { appealed: true })).verdicts.some((v) => v.id === mine[0]!.id), 'waiting for an answer');

    // It was wrong: everything back, once.
    const back = await admin.adminAppeal(T, mine[0]!.id, false, 'You are right, sorry.');
    assert(back.verdict.status === 'overturned' && canonicalJson(back.restored.map((x) => x.id)) === canonicalJson([won, more]) && back.skipped.length === 0 && !back.more && back.verdict.undone === 0, `overturned (${JSON.stringify(back)})`);
    await expectError(admin.adminAppeal(T, mine[0]!.id, false), 'conflict');
    assert((await witness.c.node(good.k.publicKey)).reputation === 1, 'its reputation back');
    const again = o.client();
    await again.login(good.email, good.password);
    const has = await again.assets();
    // (The hundred it had won, and what its sale had brought, which it had spent and owed.)
    assert((has.balances.gold ?? 0) === 0 && has.owed === undefined, `nothing owed (${JSON.stringify(has)})`);
    assert(canonicalJson(has.items.map((x) => [x.uid, x.kind, x.attrs]).sort()) === canonicalJson([[`${won}:0`, 'weapon.sword', {}], [`${won}:1`, 'armor.shield', { block: 5 }], [`${more}:0`, 'pet.fox', {}]].sort()), 'its items, as they were');
    assert((await again.receipt(won)).status === 'final' && (await again.ledger()).entries.some((x) => x.receipt.kind === 'restore' && x.receipt.data.receipt === won), 'in the ledger');
    assert(((await again.exportMe()).verdicts as { id: string; by: string }[]).some((v) => v.id === mine[0]!.id && v.by === ''), 'in its export');
    assert((await again.verdicts(good.k, undefined, at)).verdicts[0]!.answer?.text === 'You are right, sorry.' && (await admin.adminVerdicts(T, { account: good.id })).verdicts.length === 1, 'it reads the answer');
    const now = await admin.bans(same);
    assert(now.at > list.at && verifyBans(key, now) && !bannedBy(now, good.k.publicKey, t), 'off the list');
    // Undone and given back by hand, as often as need be; never what was not undone.
    for (let i = 0; i < 2; i++) {
      assert((await admin.adminUndo(T, { receipts: [won] })).undone.length === 1, 'undone again');
      assert((await admin.adminRestore(T, [won, won, 'f'.repeat(64)])).restored.length === 1, 'and given back');
    }
    const no = await admin.adminRestore(T, [won, 'f'.repeat(64)]);
    assert(canonicalJson(no) === canonicalJson({ restored: [], skipped: [{ id: won, reason: 'not_undone' }, { id: 'f'.repeat(64), reason: 'not_found' }] }), `nothing given twice (${JSON.stringify(no)})`);
    assert(canonicalJson((await again.assets()).items.map((x) => x.uid).sort()) === canonicalJson([`${won}:0`, `${won}:1`, `${more}:0`].sort()), 'the same three');
  });
}
