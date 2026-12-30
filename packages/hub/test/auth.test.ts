// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { AuthService, MemoryAccountStore, readCookie, sessionCookie } from '@mesh2play/hub/server';
import { LoginThrottle } from '../src/auth/throttle';
import { SessionTokens } from '../src/auth/sessions';
import { checkPasswordPolicy } from '../src/auth/passwords';
import { verifyGoogleIdToken } from '../src/auth/google';

const SECRET = 'x'.repeat(40);
const fast = { minPasswordLength: 8 };

function service(extra: Partial<ConstructorParameters<typeof AuthService>[0]> = {}) {
  return new AuthService({ store: new MemoryAccountStore(), sessionSecret: SECRET, ...fast, ...extra });
}

describe('passwords', () => {
  it('enforces the policy', () => {
    expect(checkPasswordPolicy('corta')).toBe('too_short');
    expect(checkPasswordPolicy('password')).toBe('too_common');
    expect(checkPasswordPolicy('ñ'.repeat(40))).toBe('too_long'); // 80 bytes
    expect(checkPasswordPolicy('a-good-password')).toBeNull();
  });
});

describe('AuthService', () => {
  it('registers, logs in and authenticates', async () => {
    const auth = service();
    const r = await auth.register('  Ana@Mail.com ', 'a-good-password');
    expect(r.ok).toBe(true);
    expect(await auth.register('ana@mail.com', 'another-good-pass')).toEqual({ ok: false, error: 'email_taken' });
    const l = await auth.login('ana@mail.com', 'a-good-password');
    expect(l.ok).toBe(true);
    if (l.ok) expect((await auth.authenticate(l.token))?.email).toBe('ana@mail.com');
    expect((await auth.login('ana@mail.com', 'mala')).ok).toBe(false);
    expect((await auth.login('nadie@mail.com', 'mala')).ok).toBe(false);
  }, 20_000);

  it('locks after several failures', async () => {
    const auth = service({ throttle: new LoginThrottle({ maxFailures: 3 }) });
    await auth.register('b@mail.com', 'a-good-password');
    for (let i = 0; i < 2; i++) expect((await auth.login('b@mail.com', 'x')).ok).toBe(false);
    const third = await auth.login('b@mail.com', 'x');
    expect(third).toMatchObject({ ok: false, error: 'locked' });
    expect(await auth.login('b@mail.com', 'a-good-password')).toMatchObject({ ok: false, error: 'locked' });
  }, 20_000);

  it('revokes every session', async () => {
    const auth = service();
    const r = await auth.register('c@mail.com', 'a-good-password');
    if (!r.ok) throw new Error();
    await auth.revokeAllSessions(r.account.id);
    expect(await auth.authenticate(r.token)).toBeNull();
  }, 20_000);

  it('Google login creates and reuses the account without merging existing emails', async () => {
    const store = new MemoryAccountStore();
    await store.create({ email: 'd@mail.com', passwordHash: 'h', googleSub: null });
    const auth = service({
      store,
      googleClientId: 'client',
      verifyGoogle: async (cred) => (cred === 'ok' ? { sub: 'g1', email: 'd@mail.com', emailVerified: true } : null),
    });
    const a = await auth.loginWithGoogle('ok');
    const b = await auth.loginWithGoogle('ok');
    expect(a.ok && b.ok && a.account.id === b.account.id).toBe(true);
    if (a.ok) expect(a.account.email).toBeNull();
    expect(await auth.loginWithGoogle('bad')).toEqual({ ok: false, error: 'google_invalid' });
    expect(await service().loginWithGoogle('ok')).toEqual({ ok: false, error: 'google_disabled' });
  });
});

describe('verifyGoogleIdToken', () => {
  it('checks audience, issuer and signature', async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
    const keys = createLocalJWKSet({ keys: [jwk] });
    const make = (aud: string, iss = 'https://accounts.google.com') =>
      new SignJWT({ email: 'E@x.com', email_verified: true })
        .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
        .setSubject('123').setAudience(aud).setIssuer(iss).setExpirationTime('5m').sign(privateKey);
    expect(await verifyGoogleIdToken(await make('cid'), 'cid', keys)).toEqual({ sub: '123', email: 'e@x.com', emailVerified: true, name: undefined });
    expect(await verifyGoogleIdToken(await make('otro'), 'cid', keys)).toBeNull();
    expect(await verifyGoogleIdToken(await make('cid', 'https://evil.com'), 'cid', keys)).toBeNull();
  });
});

describe('sessions and cookies', () => {
  it('rejects tampered tokens', async () => {
    const s = new SessionTokens({ secret: SECRET });
    const t = await s.issue('acc1', 2);
    expect(await s.verify(t)).toMatchObject({ accountId: 'acc1', version: 2 });
    // Change a real character of each part. (Not the last one: in base64 its low bits are padding,
    // so replacing it can leave the bytes unchanged — that made this test fail 1 time in 256.)
    const flip = (part: string) => (part[0] === 'A' ? 'B' : 'A') + part.slice(1);
    const [h, p, sig] = t.split('.') as [string, string, string];
    for (const bad of [`${flip(h)}.${p}.${sig}`, `${h}.${flip(p)}.${sig}`, `${h}.${p}.${flip(sig)}`]) {
      expect(await s.verify(bad)).toBeNull();
    }
    expect(await new SessionTokens({ secret: 'y'.repeat(40) }).verify(t)).toBeNull();
    expect(() => new SessionTokens({ secret: 'short' })).toThrow();
  });
  it('builds and reads cookies', () => {
    const c = sessionCookie('sid', 'a b', { secure: true, maxAgeSeconds: 60 });
    expect(c).toContain('HttpOnly');
    expect(c).toContain('Secure');
    expect(readCookie('x=1; sid=a%20b', 'sid')).toBe('a b');
  });
});

describe('LoginThrottle memory', () => {
  it('two failures on each of many random emails do not grow it without end', () => {
    let t = 0;
    const th = new LoginThrottle({ maxKeys: 1000, now: () => t });
    th.fail('victim'); for (let i = 0; i < 4; i++) th.fail('victim'); // locked now
    for (let i = 0; i < 10_000; i++) { th.fail(`rand${i}`); th.fail(`rand${i}`); t++; }
    expect((th as unknown as { state: Map<string, unknown> }).state.size).toBeLessThanOrEqual(1001);
    expect(th.lockedFor('victim')).toBeGreaterThan(0); // an account under attack stays locked
  });
});

describe('review: AuthService matches the hubs', () => {
  it('throttles wrong current passwords and refuses non-ASCII emails', async () => {
    const svc = new AuthService({ store: new MemoryAccountStore(), sessionSecret: 's'.repeat(40), throttle: new LoginThrottle({ maxFailures: 3 }) });
    expect((await svc.register('ana@exámple.com', 'a-good-password')).ok).toBe(false);
    const r = await svc.register('ana@example.com', 'a-good-password');
    if (!r.ok) throw new Error('register');
    for (let i = 0; i < 2; i++) expect(await svc.changePassword(r.account.id, 'wrong-pass', 'another-good-one')).toMatchObject({ error: 'invalid_credentials' });
    expect(await svc.changePassword(r.account.id, 'wrong-pass', 'another-good-one')).toMatchObject({ error: 'locked' });
    expect(await svc.changePassword(r.account.id, 'a-good-password', 'another-good-one')).toMatchObject({ error: 'locked' });
  });
});

describe('verifyPassword without an account', () => {
  it('compares against a dummy of the given cost: as slow as a real hash of that cost, and false', async () => {
    const { hashPassword, verifyPassword } = await import('../src/auth/passwords');
    const real = await hashPassword('right-password-123', 6);
    const time = async (f: () => Promise<boolean>) => { const t = performance.now(); const ok = await f(); return [performance.now() - t, ok] as const; };
    const [missing, okMissing] = await time(() => verifyPassword('anything', null, 6));
    const [wrong, okWrong] = await time(() => verifyPassword('wrong-password', real, 6));
    expect(okMissing).toBe(false);
    expect(okWrong).toBe(false);
    expect(missing / wrong).toBeGreaterThan(0.33); // same cost: same order of time (cost 12 was ~64× slower)
    expect(missing / wrong).toBeLessThan(3);
  });
});
