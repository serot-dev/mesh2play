// Mesh2Play — developed by Serot.Dev — MIT License
/** Who may give value: judges, committees, witnesses and edge hubs. */
import { canonicalJson } from '@mesh2play/core';
import { generateKeyPair, publicKeyOf, signBatch, signReceipt, signValue, type Receipt } from '@mesh2play/proof';
import { edgeHello } from '../edges';
import type { WitnessDraw } from '../types';
import { verifyDraw } from '../witness';
import { assert, expectError, type Kit } from './kit';

export async function judgingChecks({ o, check, uniq, user, judge, grant, guest, retire }: Kit): Promise<void> {
  await check('security: fresh or self-interested judges cannot mint value', async () => {
    const me = await user(), alt1 = await user(), alt2 = await user();
    const mint: Receipt = { kind: 'grant', player: me.id, data: { add: { gold: 1_000_000 } }, sector: 1, tick: 1, checkpoint: `s-${uniq()}`, value: 1 };
    const sybil = await me.c.submitBatch({ receipts: [mint], members: [alt1, alt2, me].map((x) => x.k.publicKey), signatures: [alt1, alt2, me].map((x) => signBatch(x.k.secretKey, x.k.publicKey, [mint])) });
    assert(sybil.results[0]!.status === 'rejected', 'untrusted Sybil judges rejected');
    await expectError(me.c.call('GET', `/receipts/${sybil.results[0]!.id}`), 'not_found'); // and leave nothing: anybody could fill the hub with them
    const j = [await judge(), await judge()];
    const self = [me, ...j];
    if (o.adminToken) await o.client().call('POST', '/admin/trust', { key: me.k.publicKey, trusted: true }, { 'x-admin-token': o.adminToken });
    const own: Receipt = { ...mint, tick: 2, data: { add: { gold: 5 } } };
    const r2 = await me.c.submitBatch({ receipts: [own], members: self.map((x) => x.k.publicKey), signatures: self.map((x) => signBatch(x.k.secretKey, x.k.publicKey, [own])) });
    assert(r2.results[0]!.status === 'rejected', 'the beneficiary cannot judge');
    const twice: Receipt = { ...mint, player: alt1.id, tick: 3, data: { add: { gold: 5 } } };
    const sameAcc = [j[0]!, j[0]!, j[1]!];
    const r3 = await me.c.submitBatch({ receipts: [twice], members: sameAcc.map((x) => x.k.publicKey), signatures: sameAcc.map((x) => signBatch(x.k.secretKey, x.k.publicKey, [twice])) });
    assert(r3.results[0]!.status === 'rejected', 'one account cannot fill several judge seats');
    // A judge's own device key is the judge too: no score (or anything) for itself through it.
    const mine: Receipt = { kind: 'score', player: j[0]!.k.publicKey, data: { board: `self-${uniq()}`, score: 99 }, sector: 1, tick: 5, checkpoint: `s-${uniq()}`, value: 0 };
    const r4 = await me.c.submitBatch({ receipts: [mine], members: self.map((x) => x.k.publicKey), signatures: self.map((x) => signBatch(x.k.secretKey, x.k.publicKey, [mine])) });
    assert(r4.results[0]!.status === 'rejected', "a judge's own key cannot be the beneficiary");
    assert((await me.c.assets()).balances.gold === undefined && (await alt1.c.assets()).balances.gold === undefined, 'nothing minted');
  });

  await check('security: value floor, auditor standing, one vote per auditor', async () => {
    const me = await user(), j = [await judge(), await judge(), await judge()], aud = await judge(), lazy = await user();
    const big: Receipt = { kind: 'grant', player: me.id, data: { add: { gold: 50_000 } }, sector: 1, tick: 4, checkpoint: `s-${uniq()}`, value: 1 };
    const res = await j[0]!.c.submitBatch({ receipts: [big], members: j.map((x) => x.k.publicKey), signatures: j.map((x) => signBatch(x.k.secretKey, x.k.publicKey, [big])) });
    assert(res.results[0]!.status === 'pending_audit', 'declared value cannot dodge the audit');
    await expectError(lazy.c.auditAnswer(res.results[0]!.id, big.checkpoint), 'forbidden');
    await expectError(me.c.auditAnswer(res.results[0]!.id, big.checkpoint), 'forbidden');
    assert((await me.c.assets()).balances.gold === undefined, 'nothing before the audit');
    await aud.c.auditAnswer(res.results[0]!.id, big.checkpoint);
    assert((await me.c.assets()).balances.gold === 50_000, 'credited after an independent audit');
  });

  await check('security: reputation cannot be farmed by repeating reports', async () => {
    const node = await user(), fan = await judge(), crowd = [await user(), await user(), await user()];
    for (const c of crowd) assert((await c.c.report(node.k.publicKey, 'agree', 'sybil')).recorded === false, 'not recorded');
    assert((await fan.c.node(node.k.publicKey)).reputation === 0, 'accounts without standing move nothing');
    assert(!(await fan.c.node(node.k.publicKey)).canJudge && (await node.c.node(fan.k.publicKey)).canJudge, 'who may judge: with standing, or marked by the operator');
    for (let i = 0; i < 5; i++) await fan.c.report(node.k.publicKey, 'agree', 'ok');
    assert((await fan.c.node(node.k.publicKey)).reputation === 1, 'one opinion per account');
    await fan.c.report(node.k.publicKey, 'fault', 'another hash');
    for (const c of crowd) await c.c.report(node.id, 'cheating', 'he cheats');
    assert((await fan.c.node(node.k.publicKey)).reputation === 1, 'what anybody says takes nothing from anybody');
  });

  if (o.committeeCap && o.adminToken) await check('committees: what they give is on hold for a while: used at once, but it goes to nobody else, nor does what is bought or made with it; undone meanwhile, it touches nobody', async () => {
    const T = o.adminToken, a = await user(), b = await user(), p = await user(), other = await user();
    const by = async (data: Record<string, unknown>, tag: string) => {
      const r: Receipt = { kind: 'grant', player: p.k.publicKey, data, sector: -1, tick: 0, checkpoint: `hold-${uniq()}/${tag}`, value: 0 };
      const res = (await a.c.submitReceipts([{ receipt: r, members: [a, b].map((x) => x.k.publicKey), signatures: [a, b].map((x) => signReceipt(x.k.secretKey, x.k.publicKey, r)) }])).results[0]!;
      assert(res.status === 'final', `given (${res.status})`);
      return res.id;
    };
    await grant(p.id, { add: { gold: 20 }, items: [{ kind: 'hat' }] });
    const loot = await by({ add: { gold: 50 }, items: [{ kind: 'loot.chest' }] }, 'chest');
    const v = await p.c.assets(), chest = v.items.find((i) => i.kind === 'loot.chest')!, hat = v.items.find((i) => i.kind === 'hat')!;
    assert(v.balances.gold === 70 && v.held?.gold?.amount === 50 && v.held.gold.until > 0 && (chest.until ?? 0) > 0 && hat.until === undefined, `on hold (${JSON.stringify(v)})`);
    // It cannot go to anybody: not given, not sold, nor its gold beyond what is free.
    await expectError(p.c.offerTrade({ to: other.id, give: { items: [chest.uid] }, get: {} }), 'on_hold');
    await expectError(p.c.sell(chest.uid, { currency: 'gold', amount: 5 }), 'on_hold');
    await expectError(p.c.offerTrade({ to: other.id, give: { currency: { gold: 21 } }, get: {} }), 'on_hold');
    await expectError(p.c.offerTrade({ to: other.id, give: { currency: { gold: 71 } }, get: {} }), 'insufficient');
    const offer = await other.c.offerTrade({ to: p.id, give: {}, get: { currency: { gold: 21 } } });
    await expectError(p.c.acceptTrade(offer.id), 'on_hold');
    await other.c.cancelTrade(offer.id);
    await grant(other.id, { items: [{ kind: 'cap' }, { kind: 'cape' }] });
    const [cap, cape] = (await other.c.assets()).items.map((i) => i.uid) as [string, string];
    const fixed = await other.c.sell(cap, { currency: 'gold', amount: 21 });
    await expectError(p.c.buyListing(fixed.id), 'on_hold');
    const auction = await other.c.sell(cape, { currency: 'gold', amount: 5 }, { auction: { ms: 60_000 } });
    await expectError(p.c.bid(auction.id, 21), 'on_hold');
    // What is free does (what was there before), and it can be used for anything of one's own.
    await other.c.acceptTrade((await p.c.offerTrade({ to: other.id, give: { items: [hat.uid], currency: { gold: 20 } }, get: {} })).id);
    const made = await grant(p.id, { remove: { gold: 10 }, items: [{ kind: 'potion' }], add: { silver: 3 } }, 'transact');
    const w = await p.c.assets();
    assert(w.balances.gold === 40 && w.held?.gold?.amount === 40 && w.held.silver?.amount === 3 && (w.items.find((i) => i.uid === `${made}:0`)?.until ?? 0) > 0, `what comes of it is on hold too (${JSON.stringify(w)})`);
    assert((await other.c.assets(p.id)).held === undefined, 'nobody else sees it');
    // Undone meanwhile, all of it: whoever traded with it has what it had.
    const out = await o.client().adminUndo(T, { receipts: [made, loot] });
    assert(out.undone.length === 2 && out.kept.length === 0 && out.money.every((m) => m.owed === 0), `whole (${JSON.stringify(out)})`);
    const z = await p.c.assets();
    assert(z.items.length === 0 && Object.keys(z.balances).length === 0 && z.held === undefined && z.owed === undefined, `nothing left of it (${JSON.stringify(z)})`);
    assert((await other.c.assets()).balances.gold === 20, 'nobody else lost anything');
  });

  await check('security: front-running, hostile auditors, overflow', async () => {
    const me = await user(), j = [await judge(), await judge(), await judge()], attacker = await user();
    const keys = j.map((x) => x.k.publicKey);
    const r: Receipt = { kind: 'grant', player: me.id, data: { add: { gold: 10 } }, sector: 1, tick: 1, checkpoint: `f-${uniq()}`, value: 1 };
    await attacker.c.submitReceipts([{ receipt: r, signatures: [], members: keys }]);
    const ok = await j[0]!.c.submitBatch({ receipts: [r], members: keys, signatures: j.map((x) => signBatch(x.k.secretKey, x.k.publicKey, [r])) });
    assert(ok.results[0]!.status === 'final', 'a rejected copy cannot block the legit receipt');
    const twin: Receipt = { ...r, tick: 9, data: { add: { gems: 7 } } };
    const all = await Promise.all(Array.from({ length: 10 }, () => j[0]!.c.submitBatch({ receipts: [twin], members: keys, signatures: j.map((x) => signBatch(x.k.secretKey, x.k.publicKey, [twin])) })));
    assert((await me.c.assets()).balances.gems === 7, 'ten parallel submissions credit exactly once');
    // Every copy answers with the receipt's real status (MariaDB's repeatable read once gave null here).
    assert(all.every((b) => b.results[0]!.status === 'final'), `every parallel submission sees the status: ${all.map((b) => b.results[0]!.status).join(',')}`);
    const big: Receipt = { ...r, tick: 2, data: { add: { gold: 5000 } } };
    const id = (await j[0]!.c.submitBatch({ receipts: [big], members: keys, signatures: j.map((x) => signBatch(x.k.secretKey, x.k.publicKey, [big])) })).results[0]!.id;
    const [hater, good1, good2] = [await judge(), await judge(), await judge()];
    await hater.c.auditAnswer(id, 'lies');
    assert((await good1.c.auditAnswer(id, big.checkpoint)).status === 'pending_audit', 'dissent must be outvoted');
    assert((await good2.c.auditAnswer(id, big.checkpoint)).status === 'final', 'outvoted');
    const huge: Receipt = { ...r, tick: 3, data: { add: { gold: 2 ** 52 } } };
    await j[0]!.c.submitBatch({ receipts: [huge], members: keys, signatures: j.map((x) => signBatch(x.k.secretKey, x.k.publicKey, [huge])) });
    assert((await me.c.assets()).balances.gold === 5010, 'amounts above the per-operation cap are refused');
    await expectError(me.c.sell('x', { currency: 'gold', amount: 2 ** 53 }), 'bad_request');
    // Unsafe integers would hash differently in JavaScript and PHP: refused everywhere.
    await expectError(j[0]!.c.call('POST', '/receipts/batch', JSON.parse(`{"receipts":[{"kind":"x","player":"p","data":{"n":9007199254740993},"sector":1,"tick":1,"checkpoint":"c","value":1}],"signatures":[],"members":["${keys[0]}"]}`)), 'bad_request');
  });

  if (o.committeeCap) await check('committees: players without standing give loot within what a player may get an hour, each signing for a whole group, two accounts at least (that of a guest or of a retired device counts for none; nothing with a banned player), never to one of them; they never take, nor score', async () => {
    const a = await user(), b = await user(), c = await user(), winner = await user();
    const fight = `fight-${uniq()}`;
    const grant = (n: number, tag: string, to = winner.k.publicKey): Receipt => ({ kind: 'grant', player: to, data: { items: [...Array(n).keys()].map(() => ({ kind: 'loot.chest' })) }, sector: 0, tick: 1, checkpoint: `${fight}/${tag}`, value: 1 });
    const signed = (r: Receipt, by: (typeof a)[]) => ({ receipt: r, members: by.map((x) => x.k.publicKey), signatures: by.map((x) => signReceipt(x.k.secretKey, x.k.publicKey, r)) });
    // Two players of the committee give the winner three items (worth 300, within 1000 an hour).
    const first = grant(3, 'chest-1');
    const ok = await a.c.submitReceipts([signed(first, [a, b])]);
    assert(ok.results[0]!.status === 'final', `given (${ok.results[0]!.status})`);
    assert((await winner.c.assets()).items.length === 3, "the items are the winner's");
    // One alone (a committee of two, the other the winner) gives nothing.
    const alone = await a.c.submitReceipts([signed(grant(1, 'chest-2'), [c])]);
    assert(alone.results[0]!.status === 'rejected', 'one signer is not enough');
    // Never to one of them.
    const own = await a.c.submitReceipts([signed(grant(1, 'chest-3', a.k.publicKey), [a, b])]);
    assert(own.results[0]!.status === 'rejected', 'a signer cannot give itself loot');
    // Past what the winner may get in an hour (300 + 800 > 1000): refused; what is left still goes.
    const over = await a.c.submitReceipts([signed(grant(8, 'chest-4'), [b, c])]);
    assert(over.results[0]!.status === 'rejected', "past the hour's cap");
    const left = await a.c.submitReceipts([signed(grant(7, 'chest-5'), [b, c])]);
    assert(left.results[0]!.status === 'final', 'within it');
    if (o.adminToken) {
      // The staff is told, once an hour for each player: a limit too low for the game takes loot from honest ones.
      const { flags } = await a.c.adminFlags(o.adminToken);
      assert(flags.filter((f) => f.account === winner.id && f.kind === 'gift_over_limit').length === 1, 'the staff is told once');
    }
    // What a player signs for others is not what it is given: a group whose members all win as much as they may.
    const group = await Promise.all([...Array(5).keys()].map(() => user())), most = Math.floor(o.committeeCap! / 100) - 1; // (worth less than what waits for an audit)
    for (const [i, x] of group.entries()) {
      const by = group.filter((y) => y !== x).slice(0, 3);
      const all = await by[0]!.c.submitReceipts([signed(grant(most, `group-${i}`, x.k.publicKey), by)]);
      assert(all.results[0]!.status === 'final', `player ${i} of a group gets its loot (${all.results[0]!.status})`);
    }
    // But only so much (20 times that an hour): then its signature counts for none, and two others are needed.
    const [s1, s2, s3, s4] = [await user(), await user(), await user(), await user()];
    for (let i = 0; i < Math.floor((20 * o.committeeCap!) / (most * 100)); i++) assert((await s1.c.submitReceipts([signed(grant(most, `many-${i}`, (await user()).k.publicKey), [s1, s2])])).results[0]!.status === 'final', `signs for ${i + 1}`);
    const last = await user();
    for (const [by, status] of [[[s1, s2], 'rejected'], [[s1, s2, s3], 'rejected'], [[s1, s3, s4], 'final']] as const) {
      const r = (await s1.c.submitReceipts([signed(grant(most, `last-${by.length}-${status}`, last.k.publicKey), [...by])])).results[0]!;
      assert(r.status === status, `signed by ${by.length}: ${r.status}`);
    }
    // The first one again (another member sends it too): the same answer, nothing twice.
    const again = await b.c.submitReceipts([signed(first, [a, b])]);
    assert(again.results[0]!.status === 'final' && again.results[0]!.id === ok.results[0]!.id, 'the same receipt');
    assert((await winner.c.assets()).items.length === 10, 'ten items in all');
    // The same gift to somebody else (another committee for the same thing, cut from the first): refused, whoever signs; also by judges with standing.
    const else1 = await user(), else2 = await user(), else3 = await user();
    const twice = await else1.c.submitReceipts([signed(grant(3, 'chest-1', else3.k.publicKey), [else1, else2])]);
    assert(twice.results[0]!.status === 'rejected', 'a gift is given once');
    if (o.adminToken) {
      const js = [await judge(), await judge(), await judge()];
      const gift = (to: string, sector = -1): Receipt => ({ ...grant(1, 'chest-judged', to), sector });
      const by = async (r: Receipt) => (await js[0]!.c.submitReceipts([{ receipt: r, members: js.map((x) => x.k.publicKey), signatures: js.map((x) => signReceipt(x.k.secretKey, x.k.publicKey, r)) }])).results[0]!.status;
      assert((await by(gift(else1.k.publicKey))) === 'final' && (await by(gift(else2.k.publicKey))) === 'rejected', 'once, with judges too');
    }
    // A quest step: kept in the player's ledger (worth nothing).
    const d = await user(), e = await user(), victim = await user();
    const quest: Receipt = { kind: 'quest', player: victim.k.publicKey, data: { quest: 'wolves', step: 1 }, sector: 0, tick: 0, checkpoint: `${fight}/quest`, value: 0 };
    assert((await d.c.submitReceipts([signed(quest, [d, e])])).results[0]!.status === 'final', 'a quest step is kept');
    assert((await victim.c.ledger()).entries.some((x) => x.receipt.kind === 'quest'), "in the player's ledger");
    // Gold given, then never taken back, moved or changed by them; nor a score on a leaderboard.
    const gold: Receipt = { kind: 'grant', player: victim.k.publicKey, data: { add: { gold: 50 } }, sector: 0, tick: 0, checkpoint: `${fight}/gold`, value: 0 };
    assert((await d.c.submitReceipts([signed(gold, [d, e])])).results[0]!.status === 'final', 'gold given');
    const takes: Receipt[] = [
      { kind: 'consume', player: victim.k.publicKey, data: { remove: { gold: 50 } }, sector: 0, tick: 0, checkpoint: `${fight}/take`, value: 0 },
      { kind: 'transact', player: victim.k.publicKey, data: { remove: { gold: 50 }, add: { gems: 1 } }, sector: 0, tick: 0, checkpoint: `${fight}/swap`, value: 0 },
      { kind: 'score', player: victim.k.publicKey, data: { board: `kills-${uniq()}`, score: 1_000_000 }, sector: 0, tick: 0, checkpoint: `${fight}/score`, value: 0 },
    ];
    for (const r of takes) assert((await d.c.submitReceipts([signed(r, [d, e])])).results[0]!.status === 'rejected', `a ${r.kind} is refused`);
    assert((await victim.c.assets()).balances.gold === 50, 'the gold is still there');
    // A guest's or a retired device's signature counts for none: not enough with one other, no harm with two.
    const old = await user(), p = await user(), q = await user(), lucky = await user();
    await retire(old.c);
    for (const [i, none] of [old, ...(o.guests ? [await guest()] : [])].entries()) {
      const status = async (by: (typeof a)[], tag: string) => (await p.c.submitReceipts([signed(grant(1, tag, lucky.k.publicKey), by)])).results[0]!.status;
      assert((await status([p, none as typeof a], `none-${i}`)) === 'rejected', `one signature that counts is not enough (${i})`);
      const with2 = await status([p, q, none as typeof a], `two-${i}`);
      assert(with2 === 'final', `two that count are (${i}: ${with2})`);
    }
    // Nothing from a committee with a banned player in it.
    if (o.adminToken) {
      const g = await user(), h = await user(), banned = await user(), to = await user();
      await o.client().adminBan(o.adminToken, banned.id, true);
      for (const by of [[g, banned], [g, h, banned]]) assert((await g.c.submitReceipts([signed(grant(1, `chest-${by.length}`, to.k.publicKey), by)])).results[0]!.status === 'rejected', 'with a banned player');
      await o.client().adminBan(o.adminToken, banned.id, false);
    }
  });

  if (o.committeeBoards) await check('committee boards: those who ran a race put its times on the boards the operator says, two accounts at least, once, a hundred an hour for each player; on no other board', async () => {
    const a = await user(), b = await user(), winner = await user(), race = `race-${uniq()}`, board = `race.${uniq()}`;
    const score = (n: number, tag: string, on = board): Receipt => ({ kind: 'score', player: winner.k.publicKey, data: { board: on, score: n }, sector: -1, tick: 0, checkpoint: `${race}/${tag}`, value: 0 });
    const send = async (r: Receipt[], by = [a, b]) => (await a.c.submitReceipts(r.map((receipt) => ({ receipt, members: by.map((x) => x.k.publicKey), signatures: by.map((x) => signReceipt(x.k.secretKey, x.k.publicKey, receipt)) })))).results.map((x) => x.status);
    const [ok, alone, other, twice] = [await send([score(70, 'time')]), await send([score(99, 'alone')], [a]), await send([score(99, 'other', `kills.${race}`)]), await send([score(99, 'time')])];
    assert([ok, alone, other, twice].join() === 'final,rejected,rejected,rejected', `statuses ${[ok, alone, other, twice].join()}`);
    const top = (await b.c.leaderboard(board)).entries;
    assert(top.length === 1 && top[0]!.score === 70, `on the board once (${JSON.stringify(top)})`);
    const many: string[] = [];
    for (let i = 0; i < 6; i++) many.push(...(await send([...Array(20).keys()].map((k) => score(1, `more-${i}-${k}`)))));
    assert(many.filter((x) => x === 'final').length === 99, `a hundred an hour (${many.filter((x) => x === 'final').length + 1})`);
  });

  if (o.committeeCap && o.witnessedCap) await check('witnesses: the hub draws them among the computers there, the same for whoever asks again; with one, a committee gives more and nothing is on hold; not with one it did not draw, for another thing, one of its own, a guest, nor one that says another thing', async () => {
    const room = `m:wit-${uniq()}`, key = await o.client().hubKey(), now = async () => (await o.client().health()).time;
    const [a, b, winner] = [await user(), await user(), await user()], far = [await user(), await user(), await user(), await user(), await user()], phone = await user();
    for (const x of [a, b, winner]) await x.c.announce(room, x.k.publicKey, 'd=p;l=1');
    assert((await a.c.drawWitnesses(room, 'boss')).by.every((k) => [b, winner].some((x) => x.k.publicKey === k)), 'only those there, never who asks');
    await phone.c.announce(room, phone.k.publicKey, 'd=m;l=1');
    for (const x of far) await x.c.announce(room, x.k.publicKey, 'd=p;l=1');
    const draw = await a.c.drawWitnesses(room, 'boss'), t = await now();
    assert(draw.by.length === 3 && new Set(draw.by).size === 3 && !draw.by.includes(a.k.publicKey) && !draw.by.includes(phone.k.publicKey) && verifyDraw(key, draw, 'boss', t), `drawn, signed (${JSON.stringify(draw)})`);
    assert(!verifyDraw(key, draw, 'chest', t) && !verifyDraw(key, { ...draw, by: [a.k.publicKey] }, 'boss', t) && !verifyDraw(key, draw, 'boss', draw.until + 1), 'for that thing, those players and that time only');
    // Asking for another thing gets the same players: nobody shops for a friend (a draw of the next period aside).
    const other = await a.c.drawWitnesses(room, 'another');
    assert(other.at !== draw.at || canonicalJson(other.by) === canonicalJson(draw.by), 'it goes by who asks, not by the thing');

    // Witnesses of a draw among players that are not of the committee.
    const all = [a, b, winner, ...far], of = (k: string) => all.find((x) => x.k.publicKey === k)!;
    const wins = far.find((x) => !draw.by.includes(x.k.publicKey))!, seen = draw.by.map(of).find((x) => far.includes(x))!;
    const committee = [await user(), await user()];
    const gift = (n: number, tag: string, thing = 'boss', to = wins.k.publicKey): Receipt => ({ kind: 'grant', player: to, data: { items: [...Array(n).keys()].map(() => ({ kind: 'loot.chest' })) }, sector: -1, tick: 0, checkpoint: `${thing}|${uniq()}-${tag}`, value: 0 });
    const send = async (r: Receipt, w?: { x: typeof a; draw?: WitnessDraw; of?: Receipt }, by = committee) =>
      (await by[0]!.c.submitReceipts([{ receipt: r, members: by.map((x) => x.k.publicKey), signatures: by.map((x) => signReceipt(x.k.secretKey, x.k.publicKey, r)), ...(w ? { witness: { draw: w.draw ?? draw, node: w.x.k.publicKey, sig: signReceipt(w.x.k.secretKey, w.x.k.publicKey, w.of ?? r).sig } } : {}) }])).results[0]!;
    // With a witness: given, and not on hold. Then past what a committee gives by itself in an hour.
    const n = Math.min(9, Math.floor(o.committeeCap! / 100));
    assert(2 * n * 100 > o.committeeCap! && 2 * n * 100 <= o.witnessedCap!, 'the caps this check needs');
    const first = await send(gift(n, 'first'), { x: seen });
    assert(first.status === 'final', `given with a witness (${first.status})`);
    const had = (await wins.c.assets()).items;
    assert(had.length === n && had.every((x) => x.until === undefined), 'and not on hold');
    // A signature that is not worth one: as if there were none.
    const none: [string, Receipt, { x: typeof a; draw?: WitnessDraw; of?: Receipt }?][] = [
      ['no witness', gift(n, 'a')],
      ['a player it did not draw', gift(n, 'b'), { x: await user() }],
      ['a draw the hub did not sign', gift(n, 'c'), { x: seen, draw: { ...draw, until: draw.until + 1 } }],
      ['signed another receipt', gift(n, 'd'), { x: seen, of: gift(n, 'e') }],
      ['a draw for another thing', gift(n, 'f', 'another'), { x: seen }],
    ];
    for (const [why, r, w] of none) assert((await send(r, w)).status === 'rejected', why);
    const own = await send(gift(1, 'g', 'boss', seen.k.publicKey), { x: seen }, [await user(), await user()]);
    assert(own.status === 'final' && (await seen.c.assets()).items.every((x) => (x.until ?? 0) > 0), `the one that gets it is no witness: on hold (${own.status})`);
    const r = gift(n, 'h'), members = [seen, await user()];
    const mine = await seen.c.submitReceipts([{ receipt: r, members: members.map((x) => x.k.publicKey), signatures: members.map((x) => signReceipt(x.k.secretKey, x.k.publicKey, r)), witness: { draw, node: seen.k.publicKey, sig: signReceipt(seen.k.secretKey, seen.k.publicKey, r).sig } }]);
    assert(mine.results[0]!.status === 'rejected', 'nor one of the committee');
    // Of a committee of two, one gets it and the other signs, with the witness.
    const [one, two] = [await user(), await user()];
    assert((await send(gift(1, 'j', 'boss', two.k.publicKey), undefined, [one])).status === 'rejected' && (await send(gift(1, 'j2', 'boss', two.k.publicKey), { x: seen }, [one])).status === 'final', 'one signer and a witness');
    assert((await send(gift(n, 'i'), { x: seen })).status === 'final' && (await wins.c.assets()).items.length === 2 * n, 'past what a committee gives by itself');
  });

  if (o.edge && o.committeeCap) await check('edge hubs: told to the players; one comes in by its key alone, is drawn before anybody else, and what it watched is given with no limit', async () => {
    const { secret, ...info } = o.edge!, key = publicKeyOf(secret), hub = await o.client().hubKey();
    const [asks, wins] = [await user(), await user()], committee = [await user(), await user()], others = [await user(), await user(), await user(), await user()];
    assert(canonicalJson((await asks.c.iceServers()).edges) === canonicalJson([{ ...info, key }]), 'listed as configured');
    const now = async () => (await o.client().health()).time;
    const c = o.client(), at = await now();
    const hello = (k: string, when: number, sig: string) => o.client().call('POST', '/auth/edge', { key: k, at: when, sig });
    const stranger = generateKeyPair();
    await expectError(hello(stranger.publicKey, at, signValue(stranger.secretKey, edgeHello(hub, at))), 'unauthorized'); // not one of its edge hubs
    await expectError(hello(key, at, signValue(stranger.secretKey, edgeHello(hub, at))), 'unauthorized');
    await expectError(hello(key, at, signValue(secret, edgeHello('f'.repeat(64), at))), 'unauthorized'); // said to another hub
    await expectError(hello(key, at - 120_000, signValue(secret, edgeHello(hub, at - 120_000))), 'unauthorized'); // long ago
    const first = await c.signInAsEdge(secret, key, at), again = await o.client().signInAsEdge(secret, key, at);
    assert(first.account.id === again.account.id && first.account.keys.includes(key) && !first.account.guest && first.account.email === null, 'one account of its own');
    // Drawn first, whoever else is there; and as anybody, only while it is there.
    const room = `m:edge-${uniq()}`;
    for (const x of [asks, ...others]) await x.c.announce(room, x.k.publicKey, 'd=p;l=1');
    assert(!(await asks.c.drawWitnesses(room, 'chest')).by.includes(key), 'not there yet');
    await c.announce(room, key, 'd=p;l=1');
    const draw = await asks.c.drawWitnesses(room, 'chest');
    assert(draw.by[0] === key && draw.by.length === 3, `first (${JSON.stringify(draw.by)})`);
    const n = Math.floor(Math.max(o.witnessedCap ?? 0, o.committeeCap!) / 100) + 1;
    const gift: Receipt = { kind: 'grant', player: wins.k.publicKey, data: { items: [...Array(n).keys()].map(() => ({ kind: 'loot.chest' })) }, sector: -1, tick: 0, checkpoint: `chest|${uniq()}`, value: 0 };
    const send = async (r: Receipt, node: string, by: string) =>
      (await committee[0]!.c.submitReceipts([{ receipt: r, members: committee.map((x) => x.k.publicKey), signatures: committee.map((x) => signReceipt(x.k.secretKey, x.k.publicKey, r)), witness: { draw, node, sig: signReceipt(by, node, r).sig } }])).results[0]!.status;
    const player = others.find((x) => draw.by.includes(x.k.publicKey))!;
    assert((await send(gift, player.k.publicKey, player.k.secretKey)) === 'rejected', 'past what a player drawn may watch');
    assert((await send(gift, key, stranger.secretKey)) === 'rejected', 'not signed by the edge hub');
    assert((await send(gift, key, secret)) === 'final', 'watched by the edge hub: given');
    const has = (await wins.c.assets()).items;
    assert(has.length === n && has.every((x) => x.until === undefined), 'and not on hold');
  });
}
