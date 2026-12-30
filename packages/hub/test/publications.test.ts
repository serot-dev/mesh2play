// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Publications over time, which the conformance suite cannot wait for: what a document says of the
 * next minute never changes, each player's screen turns things on by itself, and a restart keeps all.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '@mesh2play/core';
import { generateKeyPair } from '@mesh2play/proof';
import { HubClient, Published, type NewPublication, type Publications } from '@mesh2play/hub';
import { PUBLICATION_RULES, isFor, textIn } from '../src/publications';
import { verifyPublications } from '../src/client';
import { createHub } from '@mesh2play/hub/server';
import { share } from '../src/publications';

const ADMIN = 'admin-token-123', MIN = 60_000, HOUR = 60 * MIN;

function setup() {
  const clock = { t: 1_800_000_000_000 };
  const make = (from?: string) => createHub({ secret: 'p'.repeat(40), adminToken: ADMIN, bcryptCost: 4, ratePerMinute: 1e9, guests: { perIpPerHour: 100 }, now: () => clock.t, ...(from ? { restore: from } : {}) });
  let hub = make(), asked = 0;
  const client = () => new HubClient({ url: 'http://hub', fetch: (i, init) => (String(i).includes('/publications') && !String(i).includes('admin') && asked++, hub.fetch(new Request(i, init))) });
  const admin = client();
  return {
    clock, client, admin, asked: () => asked,
    publish: (p: NewPublication) => admin.adminPublish(ADMIN, p),
    withdraw: (id: string) => admin.adminWithdraw(ADMIN, id),
    screen: async (reader = {}) => new Published({ hub: client(), hubKey: await admin.hubKey(), now: () => clock.t, reader }),
    restart: () => { hub = make(hub.snapshot()); },
  };
}

describe('publications', () => {
  it('news and notices are seen at once; an event and a setting a minute later at the earliest, and what was there goes on until then', async () => {
    const w = setup(), s = await w.screen(), t0 = w.clock.t;
    expect((await w.publish({ id: 'hello', type: 'news', title: 'Hello' })).from).toBe(t0);
    expect((await w.publish({ id: 'rates', type: 'config', content: { gold: 1 } })).from).toBe(t0 + MIN);
    await s.refresh();
    expect([s.news.map((n) => n.title), s.config('gold', 0)]).toEqual([['Hello'], 0]);
    w.clock.t += MIN;
    expect(s.config('gold', 0)).toBe(1);
    // Changed: the one before for a minute more. Withdrawn: the same.
    expect(await w.publish({ id: 'rates', type: 'config', content: { gold: 2 } })).toMatchObject({ version: 2, from: t0 + 2 * MIN });
    await s.refresh();
    expect([s.config('gold', 0), s.configAt(w.clock.t + MIN).gold]).toEqual([1, 2]);
    w.clock.t += MIN;
    await w.withdraw('rates');
    await s.refresh();
    expect(s.config('gold', 0)).toBe(2);
    w.clock.t += MIN;
    expect(s.config('gold', 0)).toBe(0);
    await w.withdraw('hello');
    await s.refresh();
    expect(s.news).toEqual([]);
  });

  it('whatever the staff does, two screens never play the same moment by other settings, one with a document up to a minute older', async () => {
    const w = setup(), rng = new Rng(5), ids = ['a', 'b', 'event'];
    const docs: { at: number; p: Published }[] = [];
    for (let i = 0; i < 400; i++) {
      w.clock.t += rng.int(0, 25_000);
      const id = ids[rng.int(0, 2)]!, type = id === 'event' ? 'event' : 'config';
      if (rng.float() < 0.3) await w.withdraw(id).catch(() => {});
      else {
        const from = rng.float() < 0.5 ? w.clock.t + rng.int(-50_000, 200_000) : undefined;
        const until = type === 'event' || rng.float() < 0.3 ? Math.max(from ?? 0, w.clock.t + MIN) + rng.int(1, 150_000) : undefined;
        await w.publish({ id, type, content: { [`k${rng.int(0, 1)}`]: i }, ...(from !== undefined ? { from } : {}), ...(until !== undefined ? { until } : {}) });
      }
      const s = await w.screen();
      await s.refresh();
      for (const old of docs) for (let t = w.clock.t; t < old.at + MIN; t += 1999) expect(old.p.configAt(t), `document of ${old.at}, at ${t}`).toEqual(s.configAt(t));
      docs.push({ at: w.clock.t, p: s });
      while (docs[0]!.at < w.clock.t - MIN) docs.shift();
    }
  });

  it('what waits is in the document an hour before it starts, never sooner; what ended leaves it; the same list is not sent twice', async () => {
    const w = setup(), s = await w.screen(), key = await w.admin.hubKey();
    await w.publish({ id: 'secret', type: 'event', from: w.clock.t + 3 * HOUR, until: w.clock.t + 4 * HOUR, title: 'Dragons!', content: { dragons: true } });
    const first = await w.admin.publications();
    expect([first.list, first.next, JSON.stringify(first).includes('ragons')]).toEqual([[], w.clock.t + 2 * HOUR, false]);
    await s.refresh();
    // A game open all the while asks by itself, not all at the same moment (ten minutes at most).
    w.clock.t += 2 * HOUR;
    for (let i = 0; i < 11 * 60 && !s.coming.length; i++) {
      w.clock.t += 1000;
      s.tick();
      await new Promise((r) => setTimeout(r, 0));
    }
    expect(s.coming.map((e) => e.title)).toEqual(['Dragons!']);
    const doc = await w.admin.publications(), again = await w.client().call<Partial<Publications>>('GET', `/publications?have=${doc.at}`);
    expect([doc.list.length, 'list' in again, verifyPublications(key, doc)]).toEqual([1, false, true]);
    expect(verifyPublications(key, { ...doc, list: [] })).toBe(false);
    expect(verifyPublications(key, { ...doc, next: 5 })).toBe(false);
    // The same signed again later: a client that has it gets the new signature, and it holds.
    w.clock.t += 11 * MIN;
    const later = await w.admin.publications(doc);
    expect([later.at > doc.at, verifyPublications(key, later)]).toEqual([true, true]);
    w.clock.t += 3 * HOUR;
    expect((await w.admin.publications(later)).list).toEqual([]);
  });

  it('a screen is told when something starts and ends, without asking the hub', async () => {
    const w = setup(), s = await w.screen({ language: 'es-MX' });
    await w.publish({ id: 'xp', type: 'event', until: w.clock.t + 5 * MIN, title: { en: 'Double XP', es: 'Doble XP' }, content: { xp: 2 } });
    await w.publish({ id: 'base', type: 'config', content: { xp: 1, name: 'x', list: [1] } });
    const told: string[] = [];
    s.onChange(() => told.push(`${(w.clock.t - 1_800_000_000_000) / MIN}:${s.events.map((e) => e.title)}:${s.config('xp', 0)}`));
    await s.refresh();
    const asked = w.asked();
    for (let i = 0; i < 400; i++) {
      w.clock.t += 1000;
      s.tick();
    }
    expect(told).toEqual(['0::0', '1:Doble XP:2', '5::1']);
    expect(w.asked()).toBe(asked);
    // Something of another type than expected is not taken.
    expect([s.config('name', 5), s.config('list', {}), s.config('list', [0]), s.config<unknown>('name', null)]).toEqual([5, {}, [1], 'x']);
    expect(Object.isFrozen(s.configAt(w.clock.t))).toBe(true);
  });

  it('settings only for some never reach what everybody plays (`configAt`), and one of a world, that world', async () => {
    const w = setup(), s = await w.screen({ language: 'es', world: 'eu' });
    await w.publish({ id: 'es', type: 'config', audience: { languages: ['es'] }, content: { menu: 'new' } });
    await w.publish({ id: 'eu', type: 'config', audience: { worlds: ['eu'] }, content: { bosses: 3 } });
    await w.publish({ id: 'us', type: 'config', audience: { worlds: ['us'] }, content: { bosses: 9 } });
    await s.refresh();
    w.clock.t += MIN;
    expect([s.config('menu', ''), s.config('bosses', 0)]).toEqual(['new', 3]);
    expect(s.configAt(w.clock.t)).toEqual({ bosses: 3 });
  });

  it('who it is for: every condition, languages and versions with what is under them, a share that only grows', () => {
    const is = (audience: NonNullable<NewPublication['audience']>, who = {}) => isFor({ id: 'p', audience }, who);
    expect([is({}), is({ languages: ['es'] }, { language: 'es-MX' }), is({ languages: ['es-MX'] }, { language: 'es' }), is({ languages: ['es'] })]).toEqual([true, true, false, false]);
    expect([is({ versions: ['1.4'] }, { version: '1.4.2' }), is({ versions: ['1.4'] }, { version: '1.41' })]).toEqual([true, false]);
    expect([is({ tags: ['a', 'b'], devices: ['phone'] }, { tags: ['b'], device: 'phone' }), is({ tags: ['a'], devices: ['phone'] }, { tags: ['a'], device: 'tablet' })]).toEqual([true, false]);
    const accounts = [...Array(4000)].map((_, i) => `account-${i}`), within = (percent: number) => accounts.filter((account) => is({ percent }, { account }));
    const [ten, half] = [within(10), within(50)];
    expect(Math.abs(ten.length - 400) < 80 && Math.abs(half.length - 2000) < 150).toBe(true);
    expect([ten.every((a) => half.includes(a)), within(100).length, within(0).length, is({ percent: 100 })]).toEqual([true, 4000, 0, false]);
    expect(share('p', 'x')).not.toBe(share('q', 'x'));
    expect([textIn({ es: 'a', en: 'b' }, 'fr'), textIn({ pt: 'c', es: 'a' }, 'fr'), textIn({ es: 'a', 'es-MX': 'd' }, 'es-MX'), textIn(undefined)]).toEqual(['b', 'a', 'd', '']);
  });

  it('a gift is given once to each account it is for, while it lasts, whatever restarts; erasing an account forgets it', async () => {
    const w = setup(), a = w.client(), b = w.client(), g = w.client();
    await a.register('a@test.dev', 'a-good-password');
    await b.register('b@test.dev', 'a-good-password');
    await g.guest();
    await w.publish({ id: 'gift', type: 'news', title: 'Thanks', from: w.clock.t + HOUR, until: w.clock.t + 2 * HOUR, gift: { add: { gold: 100 }, items: [{ kind: 'hat' }] } });
    await expect(a.claimGift('gift')).rejects.toMatchObject({ code: 'not_found' });
    w.clock.t += HOUR;
    expect((await Promise.all([a.claimGift('gift'), a.claimGift('gift')])).map((x) => x.given).sort()).toEqual([false, true]);
    await expect(g.claimGift('gift')).rejects.toMatchObject({ code: 'guest' });
    w.restart();
    w.clock.t += 1000;
    await w.publish({ id: 'gift', type: 'news', title: 'Thank you', until: w.clock.t + HOUR, gift: { add: { gold: 100 }, items: [{ kind: 'hat' }] } });
    const s = new Published({ hub: b, hubKey: await b.hubKey(), now: () => w.clock.t });
    expect([(await a.claimGift('gift')).given, await s.claimed('gift'), await s.claim('gift'), await s.claimed('gift'), await s.claim('gift')]).toEqual([false, false, true, true, false]);
    const mine = await a.assets();
    expect([mine.balances.gold, mine.items.length, (await b.assets()).items.length]).toEqual([100, 1, 1]);
    expect((await w.admin.adminPublications(ADMIN)).publications.map((p) => [p.version, p.claimed])).toEqual([[1, 2], [2, 2]]);
    await b.call('DELETE', '/me', { confirm: 'DELETE', password: 'a-good-password' });
    expect((await w.admin.adminPublications(ADMIN)).publications[0]!.claimed).toBe(1);
    // Only for some: what the hub can check, it checks.
    await w.publish({ id: 'testers', type: 'notice', body: 'Hi', audience: { roles: ['tester'], languages: ['fr'] }, gift: { add: { gold: 5 } } });
    await expect(a.claimGift('testers')).rejects.toMatchObject({ code: 'forbidden' });
    await w.admin.adminRoles(ADMIN, (await a.me()).id, ['tester']);
    await a.login('a@test.dev', 'a-good-password');
    expect((await a.claimGift('testers')).given).toBe(true);
  });

  it('somebody knows at once: a few of the polls waiting end when something is published (the rest hear it from them)', async () => {
    const w = setup(), players = await Promise.all(Array.from({ length: 40 }, async (_, i) => {
      const c = w.client(), k = generateKeyPair();
      await c.register(`w${i}@test.dev`, 'a-good-password');
      await c.registerKey(k.secretKey, k.publicKey);
      await c.announce('m:game', k.publicKey);
      return { c, key: k.publicKey };
    }));
    let ended = 0;
    const polls = players.map(({ c, key }) => c.poll('m:game', key, 0, 3).then((r) => (ended++, r.st)));
    await new Promise((r) => setTimeout(r, 200));
    const t = Date.now();
    await w.publish({ id: 'now', type: 'notice', body: 'Back in five minutes' });
    while (!ended && Date.now() - t < 2000) await new Promise((r) => setTimeout(r, 5));
    expect(Date.now() - t).toBeLessThan(500);
    await new Promise((r) => setTimeout(r, 200));
    expect(ended).toBeGreaterThanOrEqual(16);
    expect(ended).toBeLessThanOrEqual(20);
    expect(new Set(await Promise.all(polls))).toEqual(new Set([(await w.admin.status()).rev]));
  });

  it('keeps the newest: a flood of publications never pushes out one that goes on', async () => {
    const w = setup();
    await w.publish({ id: 'first', type: 'news', title: 'First' });
    for (let i = 0; i < PUBLICATION_RULES.kept + 20; i++) {
      await w.publish({ id: 'again', type: 'news', title: `${i}` });
      w.clock.t += 1000;
    }
    const all = (await w.admin.adminPublications(ADMIN)).publications;
    expect([all.length, all.some((p) => p.id === 'first'), all.at(-1)!.version]).toEqual([PUBLICATION_RULES.kept, true, PUBLICATION_RULES.kept + 20]);
    // And too many at once are refused, not dropped.
    let refused = '';
    for (let i = 0; i < PUBLICATION_RULES.kept && !refused; i++) await w.publish({ id: `n${i}`, type: 'news', title: 'x' }).catch((e: { code: string }) => (refused = e.code));
    expect([refused, (await w.admin.publications()).list.length]).toEqual(['limit_reached', PUBLICATION_RULES.kept]);
  });
});
