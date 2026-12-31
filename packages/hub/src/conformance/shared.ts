// Mesh2Play — developed by Serot.Dev — MIT License
/** Shared data, and the spaces a committee writes. */
import { signValue } from '@mesh2play/proof';
import { assert, expectError, type Kit } from './kit';

export async function sharedChecks({ o, check, uniq, user, judge, guest, retire }: Kit): Promise<void> {
  await check('shared data: your player space, authority spaces, versions, listing in byte order', async () => {
    const [p, other] = [await user(), await user()];
    const space = `player:${p.id}`;
    const w = await p.c.sharedPut(space, 'house', 0, { walls: 4 });
    assert(w.version === 1, 'created');
    await expectError(p.c.sharedPut(space, 'house', 0, { walls: 5 }), 'conflict'); // stale version
    assert((await p.c.sharedPut(space, 'house', 1, { walls: 5 })).version === 2, 'updated');
    assert(JSON.stringify((await other.c.sharedGet(space, 'house')).data) === '{"walls":5}', 'anyone signed in reads it');
    await expectError(other.c.sharedPut(space, 'house', 2, { walls: 0 }), 'forbidden'); // not yours
    const town = `town-${uniq()}`;
    await expectError(p.c.sharedPut(town, 'chunk:0:0', 0, {}), 'forbidden'); // needs standing
    if (o.adminToken) {
      const host = await judge();
      for (const k of ['b', 'A', 'a', 'chunk:0:1', 'chunk:0:0']) await host.c.sharedPut(town, k, 0, { k });
      const l1 = await p.c.sharedList(town, '', 3);
      assert(JSON.stringify(l1.entries.map((e) => e.key)) === '["A","a","b"]' && l1.cursor === 'b', `byte order, A and a are different keys ${JSON.stringify(l1)}`);
      const l2 = await p.c.sharedList(town, l1.cursor);
      assert(JSON.stringify(l2.entries.map((e) => e.key)) === '["chunk:0:0","chunk:0:1"]', 'cursor');
    }
    assert((await p.c.sharedGet(town, 'missing')).version === 0, 'missing: version 0');
    // A player's own spaces have a quota of 4 MiB: 64 values of ~64 KB fit, the 65th does not.
    const q = await user();
    const big = 'x'.repeat(65_000);
    for (let i = 0; i < 64; i++) await q.c.sharedPut(`player:${q.id}:${i % 2 ? 'a' : 'b'}`, `k${i}`, 0, big);
    await expectError(q.c.sharedPut(`player:${q.id}`, 'one-more', 0, big), 'limit_reached');
    assert((await q.c.sharedPut(`player:${q.id}:a`, 'k1', 1, 'small')).version === 2, 'replacing a value counts its new size only');
  });

  if (o.committeeSpaces) await check('committee spaces: a value signed by two accounts is written by a player without standing; one signature, a guest, a banned player, a retired device, another value or another space, never; two that agree, 30 a minute at most; what nobody writes for long lapses', async () => {
    const a = await user(), b = await user(), writer = await user();
    const key = `boss-${uniq()}`;
    const signed = (version: number, data: unknown, by: (typeof a)[], space = 'sleep') => by.map((x) => [x.k.publicKey, signValue(x.k.secretKey, { t: 'm2p.shared', space, key, version, data })] as [string, string]);
    const state = { s: { hp: 0, by: 'someone' }, at: 1 };
    const put = (version: number, data: unknown, signers: [string, string][], space = 'sleep') => writer.c.sharedPut(space, key, version, data, signers);
    // Nothing without two accounts' signatures (the writer has no standing).
    await expectError(writer.c.sharedPut('sleep', key, 0, state), 'forbidden');
    await expectError(put(0, state, signed(0, state, [a])), 'forbidden');
    await expectError(put(0, state, signed(0, state, [a, a])), 'forbidden');
    await expectError(put(0, state, signed(0, { ...state, at: 2 }, [a, b])), 'forbidden');
    await expectError(put(0, state, signed(0, state, [a, b], 'other'), 'other'), 'forbidden');
    const ok = await put(0, state, signed(0, state, [a, b]));
    assert(ok.version === 1, 'written');
    const back = (await writer.c.sharedGet('sleep', key)).data as typeof state;
    assert(back.at === 1 && back.s.hp === 0 && back.s.by === 'someone', 'read back');
    // Signed for the version before: a conflict (or not this version's signature).
    await expectError(put(0, state, signed(0, state, [a, b])), 'conflict');
    await expectError(put(1, state, signed(0, state, [a, b])), 'forbidden');
    assert((await put(1, { ...state, at: 2 }, signed(1, { ...state, at: 2 }, [a, b]))).version === 2, 'the next one');
    // A guest's signature counts for nothing, nor a retired device's.
    if (o.guests) await expectError(put(2, state, signed(2, state, [a, { ...a, ...(await guest()) }])), 'forbidden');
    const old = await user();
    await retire(old.c);
    await expectError(put(2, state, signed(2, state, [a, old])), 'forbidden');
    // Nor a banned player's.
    if (o.adminToken) {
      await o.client().adminBan(o.adminToken, b.id, true);
      await expectError(put(2, state, signed(2, state, [a, b])), 'forbidden');
      await o.client().adminBan(o.adminToken, b.id, false);
    }
    // Two that agree write 30 a minute at most there (they cannot rewrite a whole world).
    const c = await user(), d = await user();
    const many = `many-${uniq()}`;
    const sign2 = (version: number) => [c, d].map((x) => [x.k.publicKey, signValue(x.k.secretKey, { t: 'm2p.shared', space: 'sleep', key: many, version, data: version })] as [string, string]);
    for (let v = 0; v < 30; v++) await writer.c.sharedPut('sleep', many, v, v, sign2(v));
    await expectError(writer.c.sharedPut('sleep', many, 30, 30, sign2(30)), 'rate_limited');
    // Not written for `committeeKeepDays`: as if it never was (and written again from nothing).
    if (o.committeeKeepMs) {
      const e = await user(), f = await user(), gone = `gone-${uniq()}`;
      assert((await put(2, state, signed(2, state, [e, f]))).version === 3, 'kept until then');
      const signGone = (version: number) => [e, f].map((x) => [x.k.publicKey, signValue(x.k.secretKey, { t: 'm2p.shared', space: 'sleep', key: gone, version, data: version })] as [string, string]);
      await writer.c.sharedPut('sleep', gone, 0, 0, signGone(0));
      await writer.c.sharedPut('sleep', gone, 1, 1, signGone(1));
      const has = async () => (await writer.c.call<{ entries: { key: string }[] }>('GET', `/shared/sleep?after=${gone.slice(0, -1)}`)).entries.some((x) => x.key === gone);
      assert(await has(), 'listed');
      await new Promise((r) => setTimeout(r, o.committeeKeepMs! + 1000));
      const back2 = await writer.c.sharedGet('sleep', gone);
      assert(back2.version === 0 && back2.data === null, `lapsed (${JSON.stringify(back2)})`);
      assert(!(await has()), 'not listed');
      await expectError(writer.c.sharedPut('sleep', gone, 2, 2, signGone(2)), 'conflict');
      assert((await writer.c.sharedPut('sleep', gone, 0, 0, signGone(0))).version === 1, 'written again');
    }
  });
}
