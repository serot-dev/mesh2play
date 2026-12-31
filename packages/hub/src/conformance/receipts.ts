// Mesh2Play — developed by Serot.Dev — MIT License
/** Receipts, audits, batches, the ledger and the beacon. */
import { BeaconVerifier, MerkleTree, receiptId, signBatch, signReceipt, type KeyPair, type Receipt } from '@mesh2play/proof';
import { assert, expectError, type Kit } from './kit';

export async function receiptsChecks({ o, check, uniq, user, judge }: Kit): Promise<void> {
  await check('receipts: quorum, audit threshold, audits, leaderboards', async () => {
    const members = [await judge(), await judge(), await judge()];
    const auditor = await judge();
    const keys = members.map((m) => m.k.publicKey);
    const sign = (r: Receipt, who: { k: KeyPair }[]) => who.map((m) => signReceipt(m.k.secretKey, m.k.publicKey, r));
    const board = `board-${uniq()}`;
    const low: Receipt = { kind: 'score', player: 'p1', data: { board, score: 42 }, sector: 1, tick: 10, checkpoint: 'root-a', value: 10 };
    const high: Receipt = { ...low, data: { board, score: 99 }, tick: 11, checkpoint: 'root-b', value: (o.auditAboveValue ?? 1000) + 1 };
    const weak: Receipt = { ...low, tick: 12 };
    const { results } = await members[0]!.c.submitReceipts([
      { receipt: low, signatures: sign(low, members.slice(0, 2)), members: keys },
      { receipt: high, signatures: sign(high, members), members: keys },
      { receipt: weak, signatures: sign(weak, members.slice(0, 1)), members: keys },
    ]);
    assert(results.map((r) => r.status).join() === 'final,pending_audit,rejected', `statuses ${results.map((r) => r.status)}`);
    assert(results[1]!.id === receiptId(high), 'receipt id is the canonical hash');
    await expectError(members[1]!.c.auditAnswer(results[1]!.id, 'root-b'), 'forbidden');
    const audited = await auditor.c.auditAnswer(results[1]!.id, 'root-b');
    assert(audited.status === 'final', 'audited receipt becomes final');
    const lb = await auditor.c.leaderboard(board);
    assert(lb.entries.length === 1 && lb.entries[0]!.score === 99, `leaderboard ${JSON.stringify(lb.entries)}`);
  });

  await check('receipt batches: one signature set for many receipts', async () => {
    const members = [await judge(), await judge(), await judge()];
    const keys = members.map((m) => m.k.publicKey);
    const board = `batch-${uniq()}`;
    const batch: Receipt[] = Array.from({ length: 5 }, (_, i) => ({
      kind: 'score', player: `bp${i}`, data: { board, score: 10 + i }, sector: 2, tick: 100 + i, checkpoint: `cp-${board}`,
      value: i === 4 ? (o.auditAboveValue ?? 1000) : 3,
    }));
    const sigs = members.slice(0, 2).map((m) => signBatch(m.k.secretKey, m.k.publicKey, batch));
    const r = await members[0]!.c.submitBatch({ receipts: batch, signatures: sigs, members: keys });
    assert(r.root === new MerkleTree(batch).root, 'root is the Merkle root of the receipts');
    assert(r.results.map((x) => x.status).join() === 'final,final,final,final,pending_audit', `statuses ${r.results.map((x) => x.status)}`);
    assert(r.results[0]!.id === receiptId(batch[0]!), 'ids');
    const again = await members[0]!.c.submitBatch({ receipts: batch, signatures: sigs, members: keys });
    assert(again.results[4]!.status === 'pending_audit', 'idempotent');
    const other = batch.map((x) => ({ ...x, tick: x.tick + 1000 }));
    const weak = await members[0]!.c.submitBatch({ receipts: other, signatures: sigs, members: keys });
    assert(weak.results.every((x) => x.status === 'rejected'), 'signatures over another batch are rejected');
    const lb = await members[0]!.c.leaderboard(board);
    assert(lb.entries.length === 4 && lb.entries[0]!.score === 13, `leaderboard ${JSON.stringify(lb.entries)}`);
  });

  await check('ledger: final receipts per player, in order', async () => {
    const owner = await user();
    const members = [await judge(), await judge(), await judge()];
    const auditor = await judge();
    const keys = members.map((m) => m.k.publicKey);
    const tag = uniq();
    const list: Receipt[] = [5, 7, o.auditAboveValue ?? 1000].map((value, i) => ({
      kind: 'gold', player: owner.id, data: { gold: value, tag }, sector: 3, tick: i, checkpoint: `cp-${tag}`, value,
    }));
    const sigs = members.slice(0, 2).map((m) => signBatch(m.k.secretKey, m.k.publicKey, list));
    const r = await members[0]!.c.submitBatch({ receipts: list, signatures: sigs, members: keys });
    let l = await owner.c.ledger();
    assert(l.entries.length === 2 && l.entries[0]!.receipt.value === 5 && l.entries[1]!.seq > l.entries[0]!.seq, `ledger ${JSON.stringify(l)}`);
    await auditor.c.auditAnswer(r.results[2]!.id, `cp-${tag}`);
    l = await owner.c.ledger({ after: l.cursor });
    assert(l.entries.length === 1 && l.entries[0]!.id === r.results[2]!.id, 'audited receipt appended');
    const seen = await auditor.c.ledger({ player: owner.id });
    assert(seen.entries.length === 3, 'judges and auditors can read ledgers (they rebuild state)');
    const nosy = await user();
    await expectError(nosy.c.ledger({ player: owner.id }), 'forbidden'); // an ordinary player cannot
  });

  await check('beacon: verifiable hash chain', async () => {
    const b = await o.client().beacon();
    const v = new BeaconVerifier(b.commitment);
    assert(b.epoch >= 1 && v.accept(b.epoch, b.value), 'beacon value links to the commitment');
    assert(b.season === Math.floor(Date.now() / 604_800_000) || Date.now() % 604_800_000 < 60_000, 'a chain of its own each week');
  });
}
