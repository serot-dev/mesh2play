// Mesh2Play — developed by Serot.Dev — MIT License
import { z } from 'zod';
import { verifyGoogleIdToken, type GoogleIdentity } from './google';
import { checkPasswordPolicy, hashPassword, verifyPassword, type PasswordProblem } from './passwords';
import { SessionTokens } from './sessions';
import type { Account, AccountStore } from './store';
import { LoginThrottle } from './throttle';

/** Possible errors (stable codes: translate them on the client). */
export type AuthError =
  | 'invalid_email'
  | PasswordProblem
  | 'email_taken'
  | 'invalid_credentials'
  | 'locked'
  | 'banned'
  | 'google_disabled'
  | 'google_invalid';

/** Result of an authentication operation. */
export type AuthResult =
  | { ok: true; account: Account; token: string }
  | { ok: false; error: AuthError; retryAfterMs?: number };

/** Options for `AuthService`. */
export interface AuthServiceOptions {
  store: AccountStore;
  /** Session secret (≥ 32 characters). */
  sessionSecret: string;
  sessionTtlSeconds?: number;
  /** Google OAuth Client ID. Without it, Google sign-in is disabled. */
  googleClientId?: string;
  /** Replaces Google verification (tests). */
  verifyGoogle?: (credential: string, clientId: string) => Promise<GoogleIdentity | null>;
  throttle?: LoginThrottle;
  /** Minimum password length (default 8). */
  minPasswordLength?: number;
}

// ASCII only, as in both hubs: an accented look-alike (`exámple.com`) would be a second account
// that looks like someone else's.
const emailSchema = z.string().trim().toLowerCase().max(254).regex(/^[\x21-\x7e]+$/).email();

/**
 * Complete, framework-independent authentication service.
 *
 * - Email + password sign-up and login (bcrypt, attempt brake; a login never tells whether the email has an account).
 * - Google sign-in (ID token verified against Google).
 * - Signed sessions with global revocation.
 *
 * @example
 * ```ts
 * const auth = new AuthService({ store, sessionSecret: process.env.SESSION_SECRET!, googleClientId });
 * const r = await auth.register('ana@mail.com', 'a-long-password');
 * if (r.ok) res.setHeader('Set-Cookie', sessionCookie('sid', r.token, { secure: true, maxAgeSeconds: auth.sessions.ttlSeconds }));
 * ```
 */
export class AuthService {
  readonly sessions: SessionTokens;
  private throttle: LoginThrottle;

  constructor(private o: AuthServiceOptions) {
    this.sessions = new SessionTokens({ secret: o.sessionSecret, ttlSeconds: o.sessionTtlSeconds });
    this.throttle = o.throttle ?? new LoginThrottle();
  }

  private async success(account: Account): Promise<AuthResult> {
    if (account.banned) return { ok: false, error: 'banned' };
    return { ok: true, account, token: await this.sessions.issue(account.id, account.sessionVersion) };
  }

  /** Creates an account with email and password. */
  async register(emailRaw: string, password: string): Promise<AuthResult> {
    const email = emailSchema.safeParse(emailRaw);
    if (!email.success) return { ok: false, error: 'invalid_email' };
    const problem = checkPasswordPolicy(password, this.o.minPasswordLength);
    if (problem) return { ok: false, error: problem };
    const account = await this.o.store.create({ email: email.data, passwordHash: await hashPassword(password), googleSub: null });
    if (!account) return { ok: false, error: 'email_taken' };
    return this.success(account);
  }

  /** Logs in with email and password. */
  async login(emailRaw: string, password: string): Promise<AuthResult> {
    const email = emailSchema.safeParse(emailRaw);
    if (!email.success) return { ok: false, error: 'invalid_credentials' };
    const key = `email:${email.data}`;
    const locked = this.throttle.lockedFor(key);
    if (locked) return { ok: false, error: 'locked', retryAfterMs: locked };
    // Counted before the slow comparison: many attempts at once would all be let through otherwise.
    const lock = this.throttle.fail(key);
    const account = await this.o.store.findByEmail(email.data);
    // ALWAYS compare (even if it does not exist) so registered emails do not leak.
    const ok = await verifyPassword(password, account?.passwordHash);
    if (!ok || !account) {
      return lock ? { ok: false, error: 'locked', retryAfterMs: lock } : { ok: false, error: 'invalid_credentials' };
    }
    this.throttle.succeed(key);
    return this.success(account);
  }

  /**
   * Logs in (or signs up) with a Google ID token.
   * For safety it does NOT auto-merge with an existing email account: if the
   * email is already registered, the Google account is created without email.
   */
  async loginWithGoogle(credential: string): Promise<AuthResult> {
    if (!this.o.googleClientId) return { ok: false, error: 'google_disabled' };
    const verify = this.o.verifyGoogle ?? verifyGoogleIdToken;
    const id = await verify(credential, this.o.googleClientId);
    if (!id) return { ok: false, error: 'google_invalid' };
    const existing = await this.o.store.findByGoogleSub(id.sub);
    if (existing) return this.success(existing);
    const email = id.emailVerified && id.email && !(await this.o.store.findByEmail(id.email)) ? id.email : null;
    const created =
      (await this.o.store.create({ email, passwordHash: null, googleSub: id.sub })) ??
      (await this.o.store.findByGoogleSub(id.sub)); // race: another request created it
    if (!created) return { ok: false, error: 'google_invalid' };
    return this.success(created);
  }

  /**
   * Validates a session token and returns the account, or `null`.
   * Rejects banned accounts and revoked sessions.
   */
  async authenticate(token: string | undefined | null): Promise<Account | null> {
    const claims = await this.sessions.verify(token);
    if (!claims) return null;
    const account = await this.o.store.findById(claims.accountId);
    if (!account || account.banned || account.sessionVersion !== claims.version) return null;
    return account;
  }

  /** Closes every session of an account (password change, theft, ban…). */
  async revokeAllSessions(accountId: string): Promise<void> {
    const a = await this.o.store.findById(accountId);
    if (a) await this.o.store.update(accountId, { sessionVersion: a.sessionVersion + 1 });
  }

  /** Changes the password after checking the current one; revokes other sessions. */
  async changePassword(accountId: string, current: string, next: string): Promise<AuthResult> {
    // Throttled like a login: someone holding a stolen session must not get unlimited guesses at the password.
    const key = `password:${accountId}`;
    const locked = this.throttle.lockedFor(key);
    if (locked) return { ok: false, error: 'locked', retryAfterMs: locked };
    const lock = this.throttle.fail(key);
    const a = await this.o.store.findById(accountId);
    if (!a || !(await verifyPassword(current, a.passwordHash))) {
      return lock ? { ok: false, error: 'locked', retryAfterMs: lock } : { ok: false, error: 'invalid_credentials' };
    }
    this.throttle.succeed(key);
    const problem = checkPasswordPolicy(next, this.o.minPasswordLength);
    if (problem) return { ok: false, error: problem };
    await this.o.store.update(accountId, { passwordHash: await hashPassword(next), sessionVersion: a.sessionVersion + 1 });
    return this.success((await this.o.store.findById(accountId))!);
  }
}
