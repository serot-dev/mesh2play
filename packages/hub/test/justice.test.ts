// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Reports, verdicts and appeals where the conformance suite does not reach: an appeal that gives
 * back more than one answer holds, two verdicts at once, a flood of reports, a hub restarted from
 * a snapshot, and one from before, when reports took reputation.
 */
import { describe, expect, it } from 'vitest';
import { generateKeyPair, receiptId, signBatch, type Receipt } from '@mesh2play/proof';
import { HubClient, verifyBans } from '@mesh2play/hub';
import { bannedBy } from '../src/justice';
import { createHub } from '@mesh2play/hub/server';
import { JUSTICE_RULES, Justice } from '../src/justice';

const ADMIN = 'admin-token-123', HOUR = 3_600_000;

function setup(restore?: string) {
  const clock = { t: 1_800_000_000_000 };
  const make = (from?: string) => createHub({ secret: 'j'.repeat(40), adminToken: ADMIN, bcryptCost: 4, ratePerMinute: 1e9, now: () => clock.t, committeeValuePerHour: 0, ...(from ? { restore: from } : {}) });
  let hub = make(restore), n = 0;
  const client = () => new HubClient({ url: 'http://hub', fetch: (i, init) => hub.fetch(new Request(i, init)) });
  const user = async () => {
    const c = client(), email = `j${++n}@test.dev`, k = generateKeyPair();
    const { account } = await c.register(email, 'a-good-password');
    await c.registerKey(k.secretKey, k.publicKey);
    return { c, id: account.id, k, email };
  };
  const judges = async () => {
    const out = [await user(), await user(), await user()];
    for (const j of out) await client().adminTrust(ADMIN, j.k.publicKey, true);
    return out;
  };
  return { clock, client, user, judges, get hub() { return hub; }, restart: (edit = (s: string) => s) => { hub = make(edit(hub.snapshot())); } };
}

describe('reports, verdicts and appeals', () => {
  it('everything a wrong verdict took comes back, however much and however late', async () => {
    const w = setup(), admin = w.client(), [cheat, js] = [await w.user(), await w.judges()];
    const ids: string[] = [];
    for (let from = 0; from < 250; from += 50) {
      const receipts = Array.from({ length: 50 }, (_, i): Receipt => ({ kind: 'grant', player: cheat.id, data: { add: { gold: 1 }, items: [{ kind: 'ore' }] }, sector: 0, tick: from + i, checkpoint: 'c', value: 1 }));
      await js[0]!.c.submitBatch({ receipts, members: js.map((j) => j.k.publicKey), signatures: js.map((j) => signBatch(j.k.secretKey, j.k.publicKey, receipts)) });
      ids.push(...receipts.map(receiptId));
      w.clock.t += 1000;
    }
    const { verdict, undo } = await admin.adminVerdict(ADMIN, { account: cheat.id, kind: 'cheating', reason: 'Bot', until: 0, undo: { since: 0 } });
    expect([verdict!.undone, undo!.more]).toEqual([100, true]);
    for (let more = true; more; ) ({ more } = await admin.adminUndo(ADMIN, { account: cheat.id, since: 0, verdict: verdict!.id }));
    expect((await admin.adminVerdicts(ADMIN)).verdicts[0]!.undone).toBe(250);
    // Two months later (past what can be undone), after a restart: all of it, a hundred at a time.
    w.clock.t += 60 * 24 * HOUR;
    await admin.health();
    w.restart();
    const got: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await admin.adminAppeal(ADMIN, verdict!.id, false);
      got.push(...r.restored.map((x) => x.id));
      expect([r.skipped, r.more, r.verdict.undone]).toEqual([[], i < 2, 150 - i * 100 > 0 ? 150 - i * 100 : 0]);
    }
    expect([...got].sort()).toEqual([...ids].sort());
    await expect(admin.adminAppeal(ADMIN, verdict!.id, false)).rejects.toMatchObject({ code: 'conflict' });
    await cheat.c.login(cheat.email, 'a-good-password');
    const a = await cheat.c.assets();
    expect([a.balances.gold, a.items.length, a.owed]).toEqual([250, 250, undefined]);
    expect((await cheat.c.node(cheat.k.publicKey)).reputation).toBe(0);
  });

  it('a verdict overturned leaves the ban of another one that stands, for as long as that one says', async () => {
    const w = setup(), admin = w.client(), p = await w.user(), hub = await admin.hubKey();
    const judge = async (hours: number) => (await admin.adminVerdict(ADMIN, { account: p.id, kind: 'abuse', reason: 'Insults', until: hours ? w.clock.t + hours * HOUR : 0 })).verdict!;
    const end = w.clock.t + 5 * HOUR, day = await judge(5), ever = await judge(0);
    const list = async () => {
      const l = await admin.bans();
      expect(verifyBans(hub, l)).toBe(true);
      return l;
    };
    expect((await list()).bans[0]![1]).toBe(0);
    await admin.adminAppeal(ADMIN, ever.id, false);
    expect((await list()).bans[0]![1]).toBe(end);
    expect(bannedBy(await list(), p.k.publicKey, end - 1)).toBe(true);
    expect(bannedBy(await list(), p.k.publicKey, end)).toBe(false);
    await admin.adminAppeal(ADMIN, day.id, false);
    expect((await list()).bans).toEqual([]);
    await p.c.login(p.email, 'a-good-password');
  });

  it('a list of bans: each one newer than the last, though several change at the same moment, and the names only when they change', async () => {
    const w = setup(), admin = w.client(), [a, b] = [await w.user(), await w.user()];
    const first = await admin.bans();
    await admin.adminBan(ADMIN, a.id, true);
    const second = await admin.bans(first);
    await admin.adminBan(ADMIN, b.id, true);
    const third = await admin.bans(second);
    expect([second.bans.length, third.bans.length]).toEqual([1, 2]);
    expect([first.at < second.at, second.at < third.at]).toEqual([true, true]);
    w.clock.t += 2 * JUSTICE_RULES.bansMs;
    const same = await admin.bans(third);
    expect([same.at > third.at, same.bans]).toEqual([true, third.bans]);
    expect(await admin.call('GET', `/bans?have=${second.at}`)).toHaveProperty('bans');
    w.clock.t += 2 * JUSTICE_RULES.bansMs;
    expect(await admin.call('GET', `/bans?have=${third.at}`)).not.toHaveProperty('bans');
  });

  it('a flood of reports by new accounts pushes out neither those of accounts with standing nor the ones about others', () => {
    const j = new Justice();
    j.report({ by: 'known', account: 'cheat', kind: 'cheating', detail: 'seen', at: 1, standing: true });
    j.report({ by: 'new', account: 'cheat', kind: 'cheating', detail: 'seen', at: 1, standing: false });
    for (let i = 0; i < 300; i++) j.report({ by: `s${i}`, account: 'cheat', kind: 'other', detail: '', at: 2 + i, standing: false });
    expect(j.open()[0]).toMatchObject({ account: 'cheat', total: JUSTICE_RULES.perAccount, standing: 1 });
    for (let i = 0; i < JUSTICE_RULES.total; i++) if (j.reports.size < JUSTICE_RULES.total) j.reports.set(`t${i}|x${i}|other`, { by: `t${i}`, account: `x${i}`, kind: 'other', detail: '', at: 400, standing: false });
    for (let i = 0; i < 300; i++) j.report({ by: `u${i}`, account: `z${i}`, kind: 'other', detail: '', at: 400 + i, standing: false });
    expect(j.reports.size).toBe(JUSTICE_RULES.total);
    expect(j.open()[0]).toMatchObject({ account: 'cheat', standing: 1 });
    for (let i = 0; i < 80; i++) j.report({ by: 'loud', account: `y${i}`, kind: 'abuse', detail: '', at: 1e6 + i, standing: false });
    expect([...j.reports.values()].filter((r) => r.by === 'loud').length).toBe(JUSTICE_RULES.perReporter);
  });

  it('a restart keeps reports and verdicts; what hearsay took before 0.5 is given back; an erased account leaves none', async () => {
    const w = setup(), admin = w.client(), [a, b] = [await w.user(), await w.user()], [j] = await w.judges();
    await a.c.report(b.id, 'abuse', 'shouts');
    await j!.c.report(b.k.publicKey, 'agree');
    const v = (await admin.adminVerdict(ADMIN, { account: a.id, kind: 'name', reason: 'Not a name' })).verdict!;
    // As a hub of 0.4 left it: an account with standing had said it was not to be trusted.
    w.restart((s) => {
      const said = JSON.stringify([`${j!.id}|${b.k.publicKey}`, 1]).slice(1, -1), rep = JSON.stringify([b.k.publicKey, 1]).slice(1, -1);
      expect(s.split(said).length + s.split(rep).length).toBe(4);
      return s.replace(said, said.replace(/1$/, '-20')).replace(rep, rep.replace(/1$/, '-20'));
    });
    expect((await j!.c.node(b.k.publicKey)).reputation).toBe(0);
    expect((await admin.adminReports(ADMIN)).accounts.map((x) => [x.account, x.total])).toEqual([[b.id, 1]]);
    expect((await a.c.verdicts(a.k, undefined, w.clock.t)).verdicts.map((x) => x.id)).toEqual([v.id]);
    await a.c.deleteMe('a-good-password');
    expect([(await admin.adminReports(ADMIN)).accounts, (await admin.adminVerdicts(ADMIN)).verdicts]).toEqual([[], []]);
  });
});
