// Mesh2Play — developed by Serot.Dev — MIT License
/** Accounts, sessions, device keys, Google sign-in and guests. */
import { generateKeyPair, signBatch, type KeyPair, type Receipt } from '@mesh2play/proof';
import { assert, expectError, type Kit } from './kit';

export async function accountsChecks({ o, check, uniq, user, judge, guest }: Kit): Promise<void> {
  await check('health', async () => {
    const h = await o.client().health();
    assert(h.ok === true && h.version === 'v1', 'bad health payload');
    await o.client().call('HEAD', '/health'); // load balancers and uptime monitors use HEAD (it was a 404)
  });

  await check('accounts: register, login, me, errors', async () => {
    const email = `a${uniq()}@test.dev`;
    const c = o.client();
    const r = await c.register(email, 'a-good-password');
    assert(r.token && r.account.email === email, 'register payload');
    await expectError(o.client().register(email, 'another-good-pass'), 'email_taken');
    await expectError(o.client().register(`b${uniq()}@test.dev`, 'short'), 'too_short');
    await expectError(o.client().register('not-an-email', 'a-good-password'), 'invalid_email');
    await expectError(o.client().login(email, 'wrong-password'), 'invalid_credentials');
    const l = o.client();
    await l.login(email.toUpperCase(), 'a-good-password');
    assert((await l.me()).id === r.account.id, 'me after login');
    await expectError(Object.assign(o.client(), { token: 'forged.token' }).me(), 'unauthorized');
  });

  await check('sessions: renewing a valid session; logout-all ends renewed ones too', async () => {
    const c = o.client();
    const r = await c.register(`r${uniq()}@test.dev`, 'a-good-password');
    const old = c.token!;
    const fresh = await c.renewSession();
    assert(fresh.account.id === r.account.id && c.token === fresh.token, 'renewed for the same account');
    assert((await c.me()).id === r.account.id, 'the renewed token works');
    await expectError(Object.assign(o.client(), { token: `${old}x` }).renewSession(), 'unauthorized');
    await c.logoutEverywhere();
    await expectError(Object.assign(o.client(), { token: fresh.token }).me(), 'unauthorized');
    await expectError(Object.assign(o.client(), { token: fresh.token }).renewSession(), 'unauthorized');
  });

  await check('keys: a sixth device retires the oldest key instead of locking the player out', async () => {
    const c = o.client();
    await c.register(`k${uniq()}@test.dev`, 'a-good-password');
    const ks = Array.from({ length: 7 }, () => generateKeyPair());
    let view = await c.me();
    for (const k of ks) view = await c.registerKey(k.secretKey, k.publicKey);
    assert(view.keys.length === 5 && !view.keys.includes(ks[0]!.publicKey) && !view.keys.includes(ks[1]!.publicKey) && view.keys.includes(ks[6]!.publicKey), 'the two oldest retired');
    await expectError(c.announce('room-retired', ks[0]!.publicKey), 'forbidden'); // a retired key cannot play…
    view = await c.registerKey(ks[0]!.secretKey, ks[0]!.publicKey); // …until its device registers it again
    assert(view.keys.includes(ks[0]!.publicKey) && view.keys.length === 5, 'back, and another one retired');
    const other = o.client();
    await other.register(`k${uniq()}@test.dev`, 'a-good-password');
    await expectError(other.registerKey(ks[1]!.secretKey, ks[1]!.publicKey), 'conflict'); // a retired key stays its account's
  });

  await check('devices and tabs: at most 3 devices, 3 tabs per device, by default', async () => {
    const c = o.client();
    await c.register(`dv${uniq()}@test.dev`, 'a-good-password');
    const keys = Array.from({ length: 4 }, () => generateKeyPair());
    for (const k of keys) await c.registerKey(k.secretKey, k.publicKey);
    const tab = (k: KeyPair, t: string) => c.call('POST', '/signal/announce', { room: 'seats', peer: k.publicKey, tab: t });
    for (const k of keys.slice(0, 3)) await tab(k, 'one');
    await expectError(tab(keys[3]!, 'one'), 'device_limit');
    await tab(keys[0]!, 'two');
    await tab(keys[0]!, 'three');
    await expectError(tab(keys[0]!, 'four'), 'tab_limit');
    await tab(keys[0]!, 'one'); // the same tab again: still its seat
    await expectError(c.call('GET', `/signal/poll?room=seats&peer=${keys[3]!.publicKey}&tab=one`), 'device_limit'); // polling cannot sneak in either
    await expectError(tab(keys[0]!, 'bad tab!'), 'bad_request');
  });

  await check('keys: proof of possession', async () => {
    const c = o.client();
    await c.register(`k${uniq()}@test.dev`, 'a-good-password');
    const k = generateKeyPair();
    await expectError(c.call('POST', '/keys', { publicKey: k.publicKey, proof: '00'.repeat(64) }), 'bad_signature');
    const v = await c.registerKey(k.secretKey, k.publicKey);
    assert(v.keys.includes(k.publicKey), 'key registered');
  });

  await check('accounts: the same email rule everywhere', async () => {
    const u = uniq();
    for (const bad of [`a${u}@b.c`, `a${u}@[127.0.0.1]`, `${'x'.repeat(65)}@ex.com`, `a${u}.@ex.com`, `ñ${u}@ex.com`, `a${u}@ex`])
      await expectError(o.client().register(bad, 'a-good-password-123'), 'invalid_email');
    for (const good of [`a+${u}@ex.com`, `o'b${u}@ex.co.uk`, `a${u}@xn--bcher-kva.ch`]) await o.client().register(good, 'a-good-password-123');
  });
  if (o.google) await check('Google sign-in: the hub says its client id; the same Google user, the same account; never merged with an account by its email; a credential of another site, expired or not signed by Google, never', async () => {
    const { clientId, credential } = o.google!, sub = `g-${uniq()}`, email = `g${uniq()}@test.dev`, c = o.client();
    assert((await c.status()).signIn?.google === clientId, 'the client id, for the button');
    const first = (await c.loginWithGoogle(credential({ sub, email: ` ${email.toUpperCase()}`, email_verified: true }))).account;
    assert(first.email === email && first.guest === false && first.hasPassword === false, `an account of its own (${JSON.stringify(first)})`);
    assert((await o.client().loginWithGoogle(credential({ sub, email: 'other@test.dev', email_verified: true }))).account.id === first.id, 'the same account');
    const taken = `t${uniq()}@test.dev`, owner = (await o.client().register(taken, 'a-good-password')).account;
    assert(owner.hasPassword, 'that one has a password');
    const twin = (await o.client().loginWithGoogle(credential({ sub: `${sub}-b`, email: taken, email_verified: true }))).account;
    assert(twin.id !== owner.id && twin.email === null, 'not merged with the account of that email');
    assert((await o.client().loginWithGoogle(credential({ sub: `${sub}-c`, email: `n${uniq()}@test.dev`, email_verified: false }))).account.email === null, 'an email nobody checked is not kept');
    for (const bad of [credential({ sub, aud: 'another-site' }), credential({ sub, exp: Math.floor(Date.now() / 1000) - 60 }), credential({ sub }).slice(0, -8), 'junk', '']) await expectError(o.client().loginWithGoogle(bad), 'google_invalid');
  });

  if (o.guests) await check('guests: play online, keep nothing on the hub, never reach the leaderboards, upgrade to a full account', async () => {
    const g = await guest();
    assert((await g.c.me()).guest === true, 'me says guest');
    // Online like anyone: a character with a unique name, rooms and signalling, matchmaking.
    const name = `G${uniq()}`.slice(0, 20);
    await g.c.createCharacter(name);
    const room = `room-${uniq()}`;
    const other = await user();
    await g.c.announce(room, g.k.publicKey);
    assert((await other.c.announce(room, other.k.publicKey)).peers.includes(g.k.publicKey), 'others see the guest in a room');
    await g.c.findMatch(`q-${uniq()}`, 2);
    await g.c.cancelMatch();
    // Nothing it earns is kept: saves, the economy, shared spaces, a guild of its own.
    assert((await g.c.load()).version === 0, 'an empty save to read');
    await expectError(g.c.save(0, { coins: 10 }), 'guest');
    await expectError(g.c.call('PUT', `/characters/${(await g.c.characters()).characters[0]!.id}/save`, { version: 0, data: {} }), 'guest');
    await expectError(g.c.call('POST', '/shop/buy', { sku: 'anything' }), 'guest');
    await expectError(g.c.call('PUT', `/shared/player:${g.id}/k`, { version: 0, data: 1 }), 'guest');
    await expectError(g.c.call('POST', '/guilds', { name: `Guild ${uniq()}`.slice(0, 24) }), 'guest');
    // Its results never count, so it never reaches a leaderboard (by account id or by key).
    if (o.adminToken) {
      const members = [await judge(), await judge(), await judge()];
      const keys = members.map((m) => m.k.publicKey);
      const board = `guest-${uniq()}`;
      const batch: Receipt[] = [g.id, g.k.publicKey, other.id].map((player, i) => ({ kind: 'score', player, data: { board, score: 50 - i }, sector: 4, tick: 9 + i, checkpoint: `cp-${board}`, value: 1 }));
      const r = await members[0]!.c.submitBatch({ receipts: batch, signatures: members.map((m) => signBatch(m.k.secretKey, m.k.publicKey, batch)), members: keys });
      assert(r.results.map((x) => x.status).join() === 'rejected,rejected,final', `statuses ${r.results.map((x) => x.status)}`);
      assert(JSON.stringify((await other.c.leaderboard(board)).entries) === JSON.stringify([{ player: other.id, score: 48 }]), 'only the full account on the board');
    }
    // Upgrading: only a guest, with a free email and a good password; then the same account keeps what it earns.
    await expectError(other.c.upgrade(`x${uniq()}@test.dev`, 'a-good-password'), 'not_guest');
    const taken = `t${uniq()}@test.dev`;
    await o.client().register(taken, 'a-good-password');
    await expectError(g.c.upgrade(taken, 'a-good-password'), 'email_taken');
    await expectError(g.c.upgrade(`s${uniq()}@test.dev`, 'short'), 'too_short');
    const email = `up${uniq()}@test.dev`;
    const up = await g.c.upgrade(email, 'a-good-password');
    assert(up.account.id === g.id && up.account.guest === false && up.account.email === email, `upgraded ${JSON.stringify(up.account)}`);
    assert((await g.c.characters()).characters[0]!.name === name, 'the same character');
    assert((await g.c.save(0, { coins: 10 })).version === 1, 'now its save is kept');
    const again = o.client();
    await again.login(email, 'a-good-password');
    assert((await again.me()).id === g.id, 'signs in with the new email and password');
    await expectError(g.c.upgrade(`z${uniq()}@test.dev`, 'a-good-password'), 'not_guest');
    if (o.google) {
      // With Google too: the same account; a Google user that has an account here already keeps that one.
      const sub = `up-${uniq()}`, h = await guest(), mail = `h${uniq()}@test.dev`, credential = o.google.credential({ sub, email: mail, email_verified: true });
      await expectError(g.c.upgradeWithGoogle(credential), 'not_guest');
      await expectError(h.c.upgradeWithGoogle('junk'), 'google_invalid');
      await o.client().loginWithGoogle(o.google.credential({ sub: `${sub}-had` }));
      await expectError(h.c.upgradeWithGoogle(o.google.credential({ sub: `${sub}-had` })), 'google_taken');
      const full = (await h.c.upgradeWithGoogle(credential)).account;
      assert(full.id === h.id && full.guest === false && full.email === mail, `upgraded with Google ${JSON.stringify(full)}`);
      const back = o.client();
      assert((await back.loginWithGoogle(credential)).account.id === h.id, 'signs in with Google from then on');
      // It has no password to confirm with: its session is enough to delete it.
      assert(!(await back.me()).hasPassword && (await back.deleteMe()).deleted, 'deleted');
    }
  });
}

export async function guestLimitCheck({ o, check, guest, guestsMade }: Kit): Promise<void> {
  if (o.guests) await check('guests: nobody makes them by the thousand (`perIpPerHour` from one address)', async () => {
    while (guestsMade() < o.guests!.perIpPerHour) await guest();
    await expectError(o.client().guest(), 'rate_limited');
  });
}
