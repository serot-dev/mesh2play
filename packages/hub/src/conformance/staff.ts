// Mesh2Play — developed by Serot.Dev — MIT License
/** Staff: bans, roles, mutes, maintenance, who is online. */
import { canonicalJson } from '@mesh2play/core';
import { generateKeyPair, publicKeyOf } from '@mesh2play/proof';
import { HubError, type HubClient } from '../client';
import { assert, expectError, type Kit } from './kit';

export async function staffChecks({ o, check, uniq, user }: Kit): Promise<void> {
  if (o.adminToken) {
    await check('admin: ban revokes access', async () => {
      const { c, id } = await user();
      await expectError(o.client().adminBan('wrong-token', id, true), 'forbidden');
      await o.client().adminBan(o.adminToken!, id, true);
      await c.me().then(
        () => {
          throw new Error('banned user still has access');
        },
        (e) => assert(e instanceof HubError && ['unauthorized', 'banned'].includes(e.code), 'denied'),
      );
      const g = await o.client().adminGrant(o.adminToken!, (await user()).id, { add: { gold: 5 }, entitle: { beta: 0 } });
      assert(g.balances.gold === 5 && g.entitlements.beta === null, 'admin grant');
      const flags = await o.client().adminFlags(o.adminToken!);
      assert(Array.isArray(flags.flags), 'flags list');
    });
  }

  if (o.adminToken) await check('admin: who is online, with what each player says about its connections, staff only', async () => {
    const T = o.adminToken!;
    const room = `online-${uniq()}`.slice(0, 64);
    const [a, b] = [await user(), await user()];
    await a.c.announce(room, a.k.publicKey, 'd=m;r=host;l=1;s=0;t=1;b=0;n=0;h=0;x=0;c=0;w=0');
    await b.c.announce(room, b.k.publicKey);
    await expectError(a.c.announce(room, a.k.publicKey, 'd=m;<script>'), 'bad_request'); // only the note's own characters
    await expectError(a.c.poll(room, a.k.publicKey, 0, 0, { info: 'x'.repeat(121) }), 'bad_request');
    await expectError(a.c.adminOnline(undefined), 'forbidden'); // a player is not staff
    await expectError(o.client().adminOnline('wrong-token'), 'forbidden');
    // Straight to this room: `after` is a position (room/key), and '/' sorts before every key.
    const page = await o.client().adminOnline(T, `${room}/`, 1);
    assert(page.total >= 2 && page.players.length === 1 && page.next !== null, 'a page of one');
    const next = await o.client().adminOnline(T, page.next!, 1);
    const mine = [...page.players, ...next.players].filter((p) => p.room === room);
    const keys = [a.k.publicKey, b.k.publicKey].sort();
    assert(mine.length === 2 && mine[0]!.peer === keys[0] && mine[1]!.peer === keys[1], 'by room, then key');
    const pa = mine.find((p) => p.peer === a.k.publicKey)!;
    const pb = mine.find((p) => p.peer === b.k.publicKey)!;
    assert(pa.account === a.id && pa.guest === false && pa.info === 'd=m;r=host;l=1;s=0;t=1;b=0;n=0;h=0;x=0;c=0;w=0', 'the note');
    assert(pb.account === b.id && pb.info === '', 'no note');
    await a.c.leave(room, a.k.publicKey);
    const after = await o.client().adminOnline(T, `${room}/`, 2);
    assert(!after.players.some((p) => p.peer === a.k.publicKey), 'gone once it leaves');
  });

  if (o.adminToken) await check('staff: roles and permissions, mute, kick, temporary bans, maintenance, client version, staff log', async () => {
    const T = o.adminToken!;
    const signUp = async () => {
      const email = `s${uniq()}@test.dev`;
      const c = o.client();
      const r = await c.register(email, 'a-good-password');
      return { c, id: r.account.id, relogin: async () => { await c.login(email, 'a-good-password'); } };
    };
    const mod = await signUp(), gm = await signUp(), player = await signUp(), other = await signUp(), tester = await signUp();
    assert((await o.client().adminRoles(T, mod.id, ['moderator', 'moderator'])).roles.join() === 'moderator', 'roles are set, once');
    await o.client().adminRoles(T, gm.id, ['gm']);
    await o.client().adminRoles(T, tester.id, ['tester']);
    await expectError(mod.c.me(), 'unauthorized'); // a role change ends the sessions
    await mod.relogin(); await gm.relogin(); await tester.relogin();
    assert((await mod.c.me()).roles.join() === 'moderator', 'me shows the roles');
    await expectError(o.client().adminRoles(T, player.id, ['Bad Role']), 'bad_request');
    // Permissions: a moderator mutes and kicks, but cannot grant, give roles, or touch other staff.
    await expectError(player.c.adminMute(undefined, other.id, Date.now() + 60_000), 'forbidden');
    await expectError(mod.c.adminGrant(undefined, player.id, { add: { gold: 1 } }), 'forbidden');
    await expectError(mod.c.adminRoles(undefined, player.id, ['admin']), 'forbidden');
    await expectError(mod.c.adminKick(undefined, gm.id), 'forbidden');
    await expectError(mod.c.call('POST', '/admin/mute', { accountId: player.id, until: 1 }, { 'x-admin-token': 'wrong' }), 'forbidden');
    assert((await mod.c.adminMute(undefined, player.id, Date.now() + 60_000)).mutedUntil > 0, 'muted');
    await expectError(player.c.sendChannelMessage('global', 'hello'), 'muted');
    await mod.c.adminMute(undefined, player.id, 0);
    await player.c.sendChannelMessage('global', 'hello again');
    // It judges players, not staff, nor what was decided about itself; and does with it only what it may do without it.
    await expectError(mod.c.adminVerdict(undefined, { account: player.id, kind: 'cheating', reason: 'x', undo: { since: 0 } }), 'forbidden');
    await expectError(mod.c.adminVerdict(undefined, { account: gm.id, kind: 'other', reason: 'x' }), 'forbidden');
    await expectError(player.c.adminReports(), 'forbidden');
    const warned = (await mod.c.adminVerdict(undefined, { account: player.id, kind: 'abuse', reason: 'Rude in chat' })).verdict!;
    assert(warned.by === mod.id && warned.until === undefined && !(await player.c.me()).banned, 'a warning');
    await mod.c.adminAppeal(undefined, warned.id, false, 'Not rude');
    const itself = (await o.client().adminVerdict(T, { account: mod.id, kind: 'other', reason: 'Careless' })).verdict!;
    await expectError(mod.c.adminAppeal(undefined, itself.id, false), 'forbidden');
    await mod.c.adminKick(undefined, player.id);
    await expectError(player.c.me(), 'unauthorized');
    await player.relogin();
    // A temporary ban ends by itself; a past end is refused.
    await expectError(mod.c.adminBan(undefined, player.id, true, Date.now() - 1), 'bad_request');
    const until = Date.now() + 1500;
    assert((await mod.c.adminBan(undefined, player.id, true, until)).banned, 'banned');
    await expectError(player.relogin(), 'banned');
    await new Promise((r) => setTimeout(r, Math.max(0, until - Date.now()) + 300));
    await player.relogin();
    assert(!(await player.c.me()).banned, 'the ban ran out');
    // Maintenance: everyone else is out at once and sign-ups stop; allowed roles and accounts stay.
    const edge = o.edge ? { c: o.client(), k: generateKeyPair(), pass: '' } : null;
    if (edge) {
      await player.c.registerKey(edge.k.secretKey, edge.k.publicKey);
      edge.pass = (await player.c.iceServers()).pass!;
    }
    try {
      await expectError(mod.c.adminStatus(undefined, { maintenance: true }), 'forbidden');
      const st = await gm.c.adminStatus(undefined, { maintenance: true, message: '  Back at 18:00 ', allowRoles: ['gm', 'tester'], allowAccounts: [other.id], clientVersion: '1.4.0' });
      assert(st.maintenance && st.message === 'Back at 18:00' && st.clientVersion === '1.4.0', 'status after the change');
      const pub = await o.client().status();
      assert(pub.maintenance && pub.message === 'Back at 18:00' && pub.rev === st.rev, 'public status');
      assert((await o.client().health()).st === st.rev, 'health carries the revision');
      await expectError(player.c.me(), 'maintenance');
      await expectError(player.relogin(), 'maintenance');
      if (edge) {
        // An edge hub goes on, and hears it of each player.
        await edge.c.signInAsEdge(o.edge!.secret, publicKeyOf(o.edge!.secret), (await edge.c.health()).time);
        const r = await edge.c.edgeRelay({ run: '0'.repeat(32), after: 0, enter: [{ pass: edge.pass, peer: edge.k.publicKey, room: `m-${uniq()}`, tab: 'x', info: '' }] });
        assert(r.st === st.rev && JSON.stringify(r.entered).includes('"maintenance"'), `the player waits outside: ${JSON.stringify(r)}`);
      }
      await expectError(o.client().register(`m${uniq()}@test.dev`, 'a-good-password'), 'maintenance');
      await tester.c.me();
      await other.c.me();
      await gm.c.me();
    } finally {
      await o.client().adminStatus(T, { maintenance: false, allowRoles: ['admin', 'gm', 'moderator'], allowAccounts: [], clientVersion: '' });
    }
    await player.c.me(); // the session still works after maintenance
    await expectError(gm.c.adminStatus(undefined, {}), 'bad_request');
    const { log } = await mod.c.adminLog();
    const mine = log.filter((e) => e.target === player.id);
    assert(mine.some((e) => e.action === 'mute' && e.actor === mod.id) && mine.some((e) => e.action === 'ban') && mine.some((e) => e.action === 'kick'), 'staff log');
  });

  if (o.adminToken) await check('staff page: what each may do, an account by its id, key or email, the newest flags first', async () => {
    const T = o.adminToken!, anon = o.client(), [u, other] = [await user(), await user()], email = `f${uniq()}@test.dev`, mod = o.client();
    const { account: { id } } = await mod.register(email, 'a-good-password');
    assert(canonicalJson(await anon.adminMe(T)) === '{"actor":"token","may":["*"]}', 'the token may everything');
    await expectError(anon.adminMe('not-the-token'), 'forbidden');
    await expectError(anon.adminMe(), 'forbidden');
    await expectError(mod.adminMe(), 'forbidden');
    await expectError(mod.adminAccount(undefined, u.id), 'forbidden');
    await anon.adminRoles(T, id, ['moderator', 'gm']);
    await mod.login(email, 'a-good-password');
    const me = await mod.adminMe();
    assert(me.actor === id && me.may.includes('judge') && me.may.join() === [...new Set(me.may)].sort().join(), `a moderator and gm ${me.may.join()}`);
    await anon.adminGrant(T, u.id, { add: { gold: 7 }, items: [{ kind: 'hat' }, { kind: 'hat' }] });
    await other.c.report(u.k.publicKey, 'abuse', 'shouts');
    await anon.adminMute(T, u.id, Date.now() + 600_000);
    const seen = await mod.adminAccount(undefined, u.id);
    assert(seen.account.id === u.id && seen.balances.gold === 7 && seen.items === 2 && seen.bannedUntil === null && seen.mutedUntil! > Date.now() && seen.reports?.total === 1 && seen.reports.latest[0]!.detail === 'shouts' && seen.verdicts!.length === 0, `the account ${JSON.stringify(seen)}`);
    assert((await mod.adminAccount(undefined, u.k.publicKey)).account.id === u.id && (await mod.adminAccount(undefined, ` ${email.toUpperCase()} `)).account.id === id, 'by its key, and by its email');
    const { verdict } = await mod.adminVerdict(undefined, { account: u.id, kind: 'abuse', reason: 'Shouts', until: 0 });
    const judged = await anon.adminAccount(T, u.id);
    assert(judged.bannedUntil === 0 && judged.account.banned && judged.reports === null && judged.verdicts!.map((v) => v.id).join() === verdict!.id, 'judged');
    for (const q of ['', ' ', 'x'.repeat(255)]) await expectError(anon.adminAccount(T, q), 'bad_request');
    for (const q of ['nobody', 'nobody@test.dev', 'f'.repeat(64)]) await expectError(anon.adminAccount(T, q), 'not_found');
    const { flags } = await anon.adminFlags(T);
    assert(flags.length > 1 && flags[0]!.account === u.id && flags.every((f, i) => !i || f.at <= flags[i - 1]!.at), 'the newest flags first');
  });

  if (o.adminToken) await check('staff: the accounts, the newest first, a page at a time, by their email, id, character or key; those with a role, banned or muted', async () => {
    const T = o.adminToken!, anon = o.client(), t = uniq(), made: { c: HubClient; id: string; email: string }[] = [];
    for (const n of ['a', 'b', 'c']) {
      const c = o.client(), email = `list-${t}-${n}@test.dev`;
      made.push({ c, email, id: (await c.register(email, 'a-good-password')).account.id });
      await new Promise((r) => setTimeout(r, 5)); // (each at a time of its own)
    }
    const [a, b, last] = made as [(typeof made)[0], (typeof made)[0], (typeof made)[0]], k = generateKeyPair();
    const ids = async (filter: Parameters<HubClient['adminAccounts']>[1]) => (await anon.adminAccounts(T, filter)).accounts.map((x) => x.id).join();
    const all = [last, b, a].map((x) => x.id).join();
    // By the start of the email, whatever the case and the spaces around it; what is in the middle of it does not count.
    assert((await ids({ q: ` LIST-${t}- ` })) === all && (await ids({ q: b.email })) === b.id && (await ids({ q: `${t}-a` })) === '', 'by email');
    const first = await anon.adminAccounts(T, { q: `list-${t}`, limit: 2 }), rest = await anon.adminAccounts(T, { q: `list-${t}`, limit: 2, after: first.next! });
    assert([...first.accounts, ...rest.accounts].map((x) => x.id).join() === all && first.accounts.length === 2 && rest.next === null, 'two pages');
    assert((await anon.adminAccounts(T, { limit: 1 })).accounts.length === 1, 'all of them');
    await a.c.registerKey(k.secretKey, k.publicKey);
    const letters = [...t].map((x) => String.fromCharCode(97 + (x.charCodeAt(0) % 26))).join('').slice(-14), name = `Ñu${letters}`;
    await a.c.createCharacter(name);
    assert((await ids({ q: a.id })) === a.id && (await ids({ q: a.id.slice(0, 20).toUpperCase() })) === a.id && (await ids({ q: k.publicKey })) === a.id && (await ids({ q: `ñU${letters.slice(0, 13)}` })) === a.id, 'by id, key and character');
    // Nothing in it is a pattern.
    for (const q of ['%', '_', `list-${t}-_`, `list_${t}`, "' OR 1=1 --"]) assert((await ids({ q })) === '', `not a pattern: ${q}`);
    await anon.adminRoles(T, b.id, ['tester', 'moderator']);
    await anon.adminMute(T, a.id, Date.now() + 600_000);
    await anon.adminBan(T, last.id, true);
    assert((await ids({ q: `list-${t}`, is: 'roles' })) === b.id && (await ids({ q: `list-${t}`, is: 'muted' })) === a.id && (await ids({ q: `list-${t}`, is: 'banned' })) === last.id, 'by how they are');
    const [x, y, z] = (await anon.adminAccounts(T, { q: `list-${t}` })).accounts;
    assert(x!.bannedUntil === 0 && x!.mutedUntil === null && y!.roles.join() === 'moderator,tester' && y!.bannedUntil === null && z!.mutedUntil! > Date.now(), 'how each one is');
    assert(canonicalJson({ ...z, created: 0, mutedUntil: 0 }) === canonicalJson({ id: a.id, email: a.email, created: 0, guest: false, roles: [], characters: [name], bannedUntil: null, mutedUntil: 0 }) && Math.abs(z!.created - Date.now()) < 120_000, `a row ${JSON.stringify(z)}`);
    for (const bad of [{ q: 'x'.repeat(255) }, { q: 'a\0' }, { is: 'rich' as 'roles' }, { after: 'x' }, { after: '1.' }, { after: "1.x' OR 1" }]) await expectError(anon.adminAccounts(T, bad), 'bad_request');
    // A moderator finds one account by its whole email; the list is for those with `accounts`.
    await b.c.login(b.email, 'a-good-password');
    await expectError(b.c.adminAccounts(), 'forbidden');
    await expectError(b.c.adminAccounts(undefined, { is: 'roles' }), 'forbidden');
    await expectError(b.c.adminRoleList(), 'forbidden');
    const { roles } = await anon.adminRoleList(T);
    assert(roles.admin!.join() === '*' && roles.moderator!.includes('mute'), 'the roles');
  });

  if (o.adminToken && o.leadRole) await check('staff: nobody hands out more than they have, and admins are never locked out', async () => {
    const T = o.adminToken!;
    const signUp = async () => {
      const email = `l${uniq()}@test.dev`;
      const c = o.client();
      const r = await c.register(email, 'a-good-password');
      return { c, id: r.account.id, relogin: async () => { await c.login(email, 'a-good-password'); } };
    };
    const lead = await signUp(), gm = await signUp(), p = await signUp(), q = await signUp(), boss = await signUp();
    await o.client().adminRoles(T, lead.id, ['lead']);
    await o.client().adminRoles(T, gm.id, ['gm']);
    await o.client().adminRoles(T, boss.id, ['admin']);
    await lead.relogin(); await boss.relogin();
    await expectError(lead.c.adminRoles(undefined, p.id, ['moderator']), 'forbidden'); // ban and flags are not the lead's
    await expectError(lead.c.adminRoles(undefined, p.id, ['admin']), 'forbidden');
    await expectError(lead.c.adminRoles(undefined, gm.id, []), 'forbidden');           // other staff: admins only
    assert((await lead.c.adminRoles(undefined, p.id, ['tester'])).roles.join() === 'tester', 'a role without permissions');
    assert((await lead.c.adminRoles(undefined, q.id, ['lead'])).roles.join() === 'lead', 'the same permissions');
    // It sees who has a role, and which there are; not everybody's account.
    assert((await lead.c.adminAccounts(undefined, { is: 'roles', q: gm.id })).accounts[0]?.roles.join() === 'gm' && (await lead.c.adminRoleList()).roles.lead!.length === 3, 'the staff');
    await expectError(lead.c.adminAccounts(), 'forbidden');
    try {
      await o.client().adminStatus(T, { maintenance: true, allowRoles: ['tester'], allowAccounts: [] });
      await boss.c.me(); // an admin is never locked out
      await expectError(lead.c.me(), 'maintenance');
    } finally {
      await o.client().adminStatus(T, { maintenance: false, allowRoles: ['admin', 'gm', 'moderator'] });
    }
  });
}
