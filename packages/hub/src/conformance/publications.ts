// Mesh2Play — developed by Serot.Dev — MIT License
/** Publications. */
import { canonicalJson } from '@mesh2play/core';
import { verifyPublications } from '../client';
import type { Publications } from '../types';
import { assert, expectError, type Kit } from './kit';

export async function publicationsChecks({ o, check, uniq }: Kit): Promise<void> {
  if (o.adminToken) await check('publications: news, events, settings and notices in one signed document; versions, limits, permissions, gifts', async () => {
    const T = o.adminToken!, anon = o.client(), n = uniq(), key = await anon.hubKey();
    /** With those roles from now on (a change of roles ends the sessions). */
    const as = async (role?: string) => {
      const c = o.client(), email = `p${uniq()}@test.dev`, { account: { id } } = await c.register(email, 'a-good-password');
      const become = async (r: string) => (await anon.adminRoles(T, id, [r]), await c.login(email, 'a-good-password'));
      if (role) await become(role);
      return { c, id, become };
    };
    const [gm, mod, player] = [await as('gm'), await as('moderator'), await as()];
    const news = { id: `news-${n}`, type: 'news' as const, title: { en: ' Hello\n', es: 'Hola \u202e' }, body: 'One\r\n\r\nTwo ', content: { big: 0.1, deep: { a: [], b: {} }, text: 'ñ / 漢 😀' } };
    // Who may: `announce` for what is read and for events, `config` for settings, `grant` too with a gift.
    await expectError(mod.c.adminPublish(undefined, news), 'forbidden');
    await expectError(player.c.adminPublish(undefined, news), 'forbidden');
    await expectError(gm.c.adminPublish(undefined, { id: `c-${n}`, type: 'config', content: { a: 1 } }), 'forbidden');
    await expectError(mod.c.adminPublications(), 'forbidden');
    const before = await anon.publications(), st = await anon.status();
    const p = await gm.c.adminPublish(undefined, news);
    assert(p.version === 1 && canonicalJson(p.title) === '{"en":"Hello","es":"Hola"}' && p.body === 'One\n\nTwo' && p.until === undefined && !('audience' in p), `cleaned ${JSON.stringify(p)}`);
    const now = await anon.status();
    assert(now.rev > st.rev && now.published >= p.from && now.published > before.at, 'the status says there is something newer');
    const doc = await anon.publications(before);
    assert(doc.at >= now.published && verifyPublications(key, doc) && canonicalJson(doc.list.find((x) => x.id === p.id)) === canonicalJson(p), 'in the document, signed');
    const same = await anon.call<Partial<Publications>>('GET', `/publications?have=${doc.at}`);
    assert(!('list' in same) && verifyPublications(key, { ...same, list: doc.list }), 'the same list is not sent again');
    // A new version replaces it; it keeps its type.
    const p2 = await gm.c.adminPublish(undefined, { id: p.id, type: 'news', body: 'New' });
    assert(p2.version === 2 && (await anon.publications(doc)).list.filter((x) => x.id === p.id && (x.until ?? Infinity) > p2.from).map((x) => x.version).join() === '2', 'version 2 goes on alone');
    await expectError(gm.c.adminPublish(undefined, { id: p.id, type: 'notice', body: 'x' }), 'conflict');
    // An event and a setting start a minute later at the earliest, and end the same way.
    const t = p2.from, ev = { id: `ev-${n}`, type: 'event' as const, until: t + 7_200_000, title: 'XP', content: { xp: 2 }, audience: { percent: 12.5, languages: ['es'], tags: ['country:es'] } };
    const e1 = await gm.c.adminPublish(undefined, { ...ev, from: t - 5000 });
    assert(e1.from >= t + 60_000 && e1.from < t + 120_000 && canonicalJson(e1.audience) === canonicalJson(ev.audience), 'a minute later');
    const far = await gm.c.adminPublish(undefined, { ...ev, id: `far-${n}`, from: t + 7_000_000 });
    const d2 = await anon.publications();
    assert(d2.list.some((x) => x.id === e1.id) && !d2.list.some((x) => x.id === far.id) && d2.next !== undefined && d2.next <= far.from - 3_600_000 && verifyPublications(key, d2), 'an hour before it starts, never sooner');
    const mine = async () => (await gm.c.adminPublications()).publications.filter((x) => x.id.endsWith(`-${n}`)).map((x) => `${x.id.split('-')[0]} ${x.version}`).join();
    assert(await mine() === 'news 1,news 2,ev 1,far 1', `in the order they start ${await mine()}`);
    const e2 = await gm.c.adminPublish(undefined, { ...ev, from: e1.from + 600_000 });
    assert(e2.version === 2 && (await anon.publications()).list.find((x) => x.id === e1.id && x.version === 1)?.until === e2.from, 'the one before goes on until then');
    await gm.c.adminWithdraw(undefined, far.id);
    await gm.c.adminWithdraw(undefined, p.id);
    await expectError(gm.c.adminWithdraw(undefined, far.id), 'not_found');
    await expectError(gm.c.adminWithdraw(undefined, p.id), 'not_found');
    const c1 = await anon.adminPublish(T, { id: `rates-${n}`, type: 'config', content: { a: 1, 'b.c': [1.5, null, 'x'] } });
    await expectError(gm.c.adminWithdraw(undefined, c1.id), 'forbidden');
    await anon.adminWithdraw(T, c1.id);
    const gone = (await anon.publications()).list.filter((x) => x.id === c1.id);
    assert(gone.every((x) => x.until !== undefined && x.until > c1.from), 'withdrawn: over a minute after it starts');
    assert(await mine() === `news 1,news 2,ev 1,${gone.length ? 'rates 1,' : ''}ev 2`, `withdrawn, kept while they went on ${await mine()}`);
    // What is not right says so.
    const bad: Record<string, unknown>[] = [
      { ...news, id: 'a b' }, { ...news, id: '' }, { ...news, type: 'other' }, { id: `x-${n}`, type: 'news' }, { id: `x-${n}`, type: 'news', title: '  ' }, { ...news, title: 'x'.repeat(201) }, { ...news, body: 'x'.repeat(4001) },
      { ...news, title: { english: 'x' } }, { ...news, title: { en: '' } }, { ...news, title: 5 }, { ...news, untill: 5 }, { ...news, until: t - 1 }, { ...news, from: 1.5 }, { ...news, content: [1] },
      { ...ev, until: undefined }, { ...ev, until: t + 30_000 }, { ...ev, audience: { percent: 101 } }, { ...ev, audience: { percent: '5' } }, { ...ev, audience: { country: ['es'] } }, { ...ev, audience: { languages: [] } }, { ...ev, audience: { devices: ['web'] } }, { ...ev, audience: [] },
      { id: `x-${n}`, type: 'config' }, { id: `x-${n}`, type: 'config', content: { a: 1 }, gift: { add: { gold: 1 } } },
      { ...news, gift: {} }, { ...news, gift: { add: { gold: -1 } } }, { ...news, gift: { items: [{ kind: 'hat', uid: 'one' }] } }, { ...news, gift: { items: [{ kind: 'hat', uid: 'gift:0:0' }] } },
    ];
    for (const [i, x] of bad.entries()) await expectError(anon.adminPublish(T, x as never), 'bad_request').catch((err: Error) => { throw new Error(`bad ${i} ${JSON.stringify(x).slice(0, 90)}: ${err.message}`); });
    await expectError(anon.adminPublish(T, { ...news, content: { x: 'x'.repeat(16_300) } }), 'too_large');
    // A gift, once for each account; guests keep nothing, so they get none.
    const gift = { id: `gift-${n}`, type: 'notice' as const, body: 'Thanks', gift: { add: { gold: 7 }, items: [{ kind: 'hat' }, { kind: 'hat', attrs: { red: true } }] } };
    const had = (await player.c.assets()).balances.gold ?? 0;
    await gm.c.adminPublish(undefined, gift);
    assert(!(await player.c.claimedGifts()).ids.includes(gift.id), 'not claimed yet');
    const both = await Promise.all([player.c.claimGift(gift.id), player.c.claimGift(gift.id)]);
    assert(both.filter((x) => x.given).length === 1 && !(await player.c.claimGift(gift.id)).given, 'given once');
    const has = await player.c.assets();
    assert(has.balances.gold === had + 7 && has.items.filter((x) => x.kind === 'hat').length === 2, 'and only once');
    assert((await player.c.claimedGifts()).ids.includes(gift.id) && (await gm.c.adminPublications()).publications.find((x) => x.id === gift.id)?.claimed === 1, 'claimed by one');
    await expectError(player.c.claimGift(p.id), 'not_found');
    await expectError(anon.claimGift(gift.id), 'unauthorized');
    await gm.c.adminPublish(undefined, { ...gift, id: `vip-${n}`, audience: { roles: ['vip'], tags: ['anything'] } });
    await expectError(player.c.claimGift(`vip-${n}`), 'forbidden');
    await player.become('vip');
    assert((await player.c.claimGift(`vip-${n}`)).given, 'now it is');
    for (const id of [gift.id, `vip-${n}`, e1.id]) await gm.c.adminWithdraw(undefined, id);
    await expectError(player.c.claimGift(gift.id), 'not_found');
    const { log } = await gm.c.adminLog();
    assert(log.some((l) => l.action === 'publish' && l.target === `${gift.id} 1` && l.actor === gm.id) && log.some((l) => l.action === 'withdraw' && l.target === gift.id), 'staff log');
  });
}
