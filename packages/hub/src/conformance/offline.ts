// Mesh2Play — developed by Serot.Dev — MIT License
/** Sealed loot and offline sessions. */
import { AttemptChain } from '@mesh2play/proof';
import { assert, expectError, type Kit } from './kit';

export async function offlineChecks({ o, check, user }: Kit): Promise<void> {
  await check('sealed loot: stable until claimed, never re-rolled', async () => {
    const { c } = await user();
    const a1 = await c.revealLoot('box-1'), a2 = await c.revealLoot('box-1'), b = await c.revealLoot('box-2');
    assert(a1.seed === a2.seed && a1.n === 0 && a1.seed !== b.seed && /^[0-9a-f]{64}$/.test(a1.seed), 'seeds');
    assert((await c.claimLoot('box-1', 0)).n === 1, 'claimed');
    await expectError(c.claimLoot('box-1', 0), 'conflict');
    const next = await c.revealLoot('box-1');
    assert(next.n === 1 && next.seed !== a1.seed && (await c.revealLoot('box-1')).seed === next.seed, 'new seed only after a claim');
  });

  await check('offline: replayed sessions from the same checkpoint are flagged', async () => {
    const { c } = await user();
    const first = await c.offlineSync({ checkpoint: 'cp-1', head: 'h-1', length: 5 });
    const same = await c.offlineSync({ checkpoint: 'cp-1', head: 'h-1', length: 5 });
    const other = await c.offlineSync({ checkpoint: 'cp-1', head: 'h-2', length: 5 });
    assert(first.accepted && !first.flagged && same.branches === 1, 'first session');
    assert(other.flagged && !other.accepted && other.branches === 2, 'branch detected');
    if (o.adminToken) {
      const id = (await c.me()).id;
      for (let i = 0; i < 5; i++) assert((await c.offlineSync({ checkpoint: 'cp-1', head: 'h-2', length: 5 })).flagged, 'still flagged');
      const flags = (await o.client().adminFlags(o.adminToken)).flags.filter((f) => f.kind === 'offline_branch' && f.account === id);
      assert(flags.length === 1, `one flag per new branch, not per resend (${flags.length})`);
    }
  });

  await check('offline: a proven longer session is one session; a diverging one is still flagged', async () => {
    const { c } = await user();
    const chain = new AttemptChain('cp-ext');
    chain.append(1, { a: 1 });
    const short = chain.syncRequest();
    assert((await c.offlineSync(short)).accepted, 'first part');
    chain.append(2, { a: 2 });
    chain.append(3, { a: 3 });
    const entries = chain.toJSON().entries.slice(1);
    // A made-up continuation (entries that do not hash to the head) is not an extension: flagged.
    const fake = await c.offlineSync({ ...chain.syncRequest(), head: 'f'.repeat(64), from: { head: short.head, length: 1 }, entries });
    assert(fake.flagged, 'unproven extension flagged');
    const c2 = (await user()).c;
    const again = new AttemptChain('cp-ext2');
    again.append(1, { a: 1 });
    const s1 = again.syncRequest();
    await c2.offlineSync(s1);
    again.append(2, { a: 2 });
    const longer = await c2.offlineSync({ ...again.syncRequest(), from: { head: s1.head, length: 1 }, entries: again.toJSON().entries.slice(1) });
    assert(longer.accepted && !longer.flagged && longer.branches === 1, 'proven extension accepted as the same session');
    // Rewriting the past (a different entry 0) cannot pass for an extension.
    const replay = new AttemptChain('cp-ext2');
    replay.append(1, { a: 'other' });
    replay.append(2, { a: 2 });
    const r = await c2.offlineSync({ ...replay.syncRequest(), from: { head: s1.head, length: 1 }, entries: replay.toJSON().entries.slice(1) });
    assert(r.flagged, 'replay flagged');
  });

  await check('offline: endless branches are capped at 16 per checkpoint', async () => {
    const { c } = await user();
    let last = { branches: 0, flagged: false };
    for (let i = 0; i < 20; i++) last = await c.offlineSync({ checkpoint: 'cp-cap', head: `h-${i}`, length: 1 });
    assert(last.branches === 16 && last.flagged, `branches capped (${last.branches})`);
  });
}
