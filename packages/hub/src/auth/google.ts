// Mesh2Play — developed by Serot.Dev — MIT License
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

/** Verified Google identity. */
export interface GoogleIdentity {
  /** Stable Google user id (use it as the key, not the email). */
  sub: string;
  email: string | null;
  emailVerified: boolean;
  name?: string;
}

let googleKeys: JWTVerifyGetKey | null = null;
const defaultKeys = () => (googleKeys ??= createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs')));

/**
 * Verifies the ID token returned by "Sign in with Google" (Google Identity
 * Services) against Google's public keys.
 *
 * @param clientId your OAuth Client ID (Google Cloud console).
 * @param keys tests only: custom key set.
 * @returns the identity, or `null` if the token is not valid.
 */
export async function verifyGoogleIdToken(
  credential: string,
  clientId: string,
  keys: JWTVerifyGetKey = defaultKeys(),
): Promise<GoogleIdentity | null> {
  if (!credential || !clientId) return null;
  try {
    const { payload } = await jwtVerify(credential, keys, {
      audience: clientId,
      issuer: ['https://accounts.google.com', 'accounts.google.com'],
    });
    if (typeof payload.sub !== 'string') return null;
    const verified = payload.email_verified === true || payload.email_verified === 'true';
    return {
      sub: payload.sub,
      email: typeof payload.email === 'string' ? payload.email.toLowerCase() : null,
      emailVerified: verified,
      name: typeof payload.name === 'string' ? payload.name : undefined,
    };
  } catch {
    return null;
  }
}
