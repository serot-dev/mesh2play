// Mesh2Play — developed by Serot.Dev — MIT License
/** STUN and TURN for the players. */
import { assert, expectError, type Kit } from './kit';

export async function iceChecks({ o, check, user }: Kit): Promise<void> {
  await check('ice: signed-in players get the STUN/TURN servers; TURN passwords are per account and expire', async () => {
    await expectError(o.client().call('GET', '/ice'), 'unauthorized');
    const a = await user();
    const got = await a.c.iceServers();
    assert(Array.isArray(got.iceServers) && typeof got.ttl === 'number', `shape: ${JSON.stringify(got)}`);
    for (const s of got.iceServers)
      assert(Array.isArray(s.urls) && s.urls.length > 0 && s.urls.every((u) => /^(stun|stuns|turn|turns):/.test(u)), `urls: ${JSON.stringify(s)}`);
    if (!o.ice) return;
    const stun = got.iceServers.filter((s) => s.urls.every((u) => u.startsWith('stun')));
    assert(JSON.stringify(stun.map((s) => s.urls).flat()) === JSON.stringify(o.ice.stun), `STUN as configured: ${JSON.stringify(stun)}`);
    if (o.ice.provider) {
      // TURN from a provider: per account, the same ones while they are fresh (one call to the
      // provider per player, not per request), and the provider's key never in the answer.
      const p = o.ice.provider;
      const mine = got.iceServers.find((s) => JSON.stringify(s.urls) === JSON.stringify(p.urls));
      assert(!!mine && !!mine.username && !!mine.credential, `provider TURN with credentials: ${JSON.stringify(got)}`);
      assert(got.ttl > 0, `a ttl with provider credentials: ${got.ttl}`);
      const again = (await a.c.iceServers()).iceServers.find((s) => JSON.stringify(s.urls) === JSON.stringify(p.urls));
      assert(again?.username === mine!.username && again?.credential === mine!.credential, 'cached per account');
      const b = await user();
      const theirs = (await b.c.iceServers()).iceServers.find((s) => JSON.stringify(s.urls) === JSON.stringify(p.urls));
      assert(!!theirs && theirs.credential !== mine!.credential, 'per account');
      assert(!JSON.stringify(got).includes(p.secret), 'the provider key never leaves the hub');
    }
    const turn = got.iceServers.find((s) => s.urls.some((u) => u.startsWith('turn')) && !(o.ice!.provider && JSON.stringify(s.urls) === JSON.stringify(o.ice!.provider.urls)));
    if (!o.ice.turn) return assert(!turn && (o.ice.provider || got.ttl === 0), 'no TURN when none is configured');
    assert(!!turn && JSON.stringify(turn.urls) === JSON.stringify(o.ice.turn.urls), `TURN as configured: ${JSON.stringify(turn)}`);
    assert(o.ice.provider ? got.ttl <= o.ice.turn.ttl && got.ttl > 0 : got.ttl === o.ice.turn.ttl, `ttl ${got.ttl}`);
    const [expiry, account] = (turn!.username ?? '').split(':');
    assert(account === a.id, `the username names the account: ${turn!.username}`);
    const left = Number(expiry) - Date.now() / 1000;
    assert(left > o.ice.turn.ttl - 120 && left < o.ice.turn.ttl + 120, `expires in about ttl: ${left}`);
    // The password is coturn's: base64(HMAC-SHA1(secret, username)).
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(o.ice.turn.secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(turn!.username)));
    assert(turn!.credential === btoa(String.fromCharCode(...mac)), 'the password matches the secret');
    // Another player gets its own username and password.
    const b = await user();
    const other = (await b.c.iceServers()).iceServers.find((s) => JSON.stringify(s.urls) === JSON.stringify(o.ice!.turn!.urls));
    assert(other!.username!.endsWith(`:${b.id}`) && other!.credential !== turn!.credential, 'per account');
  });
}
