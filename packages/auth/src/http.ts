// Mesh2Play — developed by Serot.Dev — MIT License
/** Dependency-free HTTP helpers (work with Express, Fastify, Hono, Workers…). */

export interface CookieOptions {
  /** HTTPS only. Always enable it in production. */
  secure: boolean;
  /** Lifetime in seconds. */
  maxAgeSeconds: number;
  /** Default 'Lax': blocks cross-site POST requests from carrying it. */
  sameSite?: 'Strict' | 'Lax';
  path?: string;
}

/**
 * `Set-Cookie` header for the session: `HttpOnly` (JavaScript cannot read it,
 * so an XSS cannot steal the session).
 */
export function sessionCookie(name: string, token: string, o: CookieOptions): string {
  const parts = [
    `${name}=${encodeURIComponent(token)}`,
    `Path=${o.path ?? '/'}`,
    `Max-Age=${Math.floor(o.maxAgeSeconds)}`,
    'HttpOnly',
    `SameSite=${o.sameSite ?? 'Lax'}`,
  ];
  if (o.secure) parts.push('Secure');
  return parts.join('; ');
}

/** `Set-Cookie` header that deletes the cookie. Pass the same `path` it was set with: a browser only clears a cookie with the same path. */
export const clearCookie = (name: string, secure: boolean, path = '/'): string =>
  `${name}=; Path=${path}; Max-Age=0; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;

/** Reads a cookie from the `Cookie` header. */
export function readCookie(header: string | undefined | null, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

/**
 * CSRF protection: on state-changing requests, `Origin` must be one of yours.
 * Together with `SameSite=Lax` and `Content-Type: application/json` it is enough.
 */
export function isAllowedOrigin(origin: string | undefined | null, allowed: readonly string[]): boolean {
  return !!origin && allowed.includes(origin);
}
