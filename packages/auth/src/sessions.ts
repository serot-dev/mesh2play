// Mesh2Play — developed by Serot.Dev — MIT License
import { SignJWT, jwtVerify } from 'jose';

/** Verified content of a session. */
export interface SessionClaims {
  accountId: string;
  /** Account session version: bumping it invalidates every session ("log out everywhere"). */
  version: number;
  /** Expiry (seconds since epoch). */
  expiresAt: number;
}

/** Options for `SessionTokens`. */
export interface SessionOptions {
  /** Secret of at least 32 characters. Keep it in an environment variable. */
  secret: string;
  /** Lifetime in seconds (default 7 days). */
  ttlSeconds?: number;
  /** Token issuer (default 'mesh2play'). */
  issuer?: string;
}

/**
 * Signed session tokens (JWT HS256). Work on Node, browsers and edge runtimes
 * (Cloudflare Workers, Deno…).
 *
 * @example
 * ```ts
 * const sessions = new SessionTokens({ secret: process.env.SESSION_SECRET! });
 * const token = await sessions.issue(account.id, account.sessionVersion);
 * const claims = await sessions.verify(token); // null if invalid or expired
 * ```
 */
export class SessionTokens {
  private key: Uint8Array;
  private ttl: number;
  private issuer: string;

  constructor(o: SessionOptions) {
    if (!o.secret || o.secret.length < 32) throw new Error('SessionTokens: secret must be at least 32 characters');
    this.key = new TextEncoder().encode(o.secret);
    this.ttl = o.ttlSeconds ?? 7 * 24 * 3600;
    this.issuer = o.issuer ?? 'mesh2play';
  }

  /** Session lifetime in seconds. */
  get ttlSeconds(): number {
    return this.ttl;
  }

  async issue(accountId: string, version = 0): Promise<string> {
    return new SignJWT({ v: version })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(accountId)
      .setIssuer(this.issuer)
      .setIssuedAt()
      .setExpirationTime(`${this.ttl}s`)
      .sign(this.key);
  }

  /** Checks signature, issuer and expiry. Never throws. */
  async verify(token: string | undefined | null): Promise<SessionClaims | null> {
    if (!token) return null;
    try {
      const { payload } = await jwtVerify(token, this.key, { issuer: this.issuer, algorithms: ['HS256'] });
      if (typeof payload.sub !== 'string' || typeof payload.exp !== 'number') return null;
      return { accountId: payload.sub, version: typeof payload.v === 'number' ? payload.v : 0, expiresAt: payload.exp };
    } catch {
      return null;
    }
  }
}
