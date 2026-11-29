// Mesh2Play — developed by Serot.Dev — MIT License
import bcrypt from 'bcryptjs';

/** bcrypt cost. 12 ≈ 250 ms per hash: slow for attackers, fine for a login. */
export const BCRYPT_COST = 12;

// Dummy hash: when the email does not exist we still compare, at the same cost as real hashes,
// so response time does not reveal which accounts exist (a fixed cost of 12 did, on hubs set to
// another cost). Same string as the PHP hub.
const dummy = (cost: number) => `$2b$${String(Math.min(31, Math.max(4, Math.floor(cost)))).padStart(2, '0')}$abcdefghijklmnopqrstuuJ3k1PE0lUo0Uq7l2V4Xk8sPS0yYq1C2`;

/** Why a password is not acceptable. */
export type PasswordProblem = 'too_short' | 'too_long' | 'too_common';

const COMMON = new Set(['12345678', '123456789', 'password', 'password1', 'qwertyui', '11111111', 'iloveyou', 'contraseña']);

/**
 * Checks the password policy.
 * bcrypt only uses the first 72 bytes, so longer passwords are rejected.
 */
export function checkPasswordPolicy(pw: string, minLength = 8): PasswordProblem | null {
  if ([...pw].length < minLength) return 'too_short'; // characters (code points), as in the PHP hub; an emoji counts once
  if (new TextEncoder().encode(pw).length > 72) return 'too_long';
  if (COMMON.has(pw.toLowerCase())) return 'too_common';
  return null;
}

/** Hashes a password (never store passwords in plain text). */
export const hashPassword = (pw: string, cost = BCRYPT_COST): Promise<string> => bcrypt.hash(pw, cost);

/**
 * Constant-time comparison. With a null hash it compares against a dummy of cost `cost` (pass
 * the cost your hashes use) and returns false.
 */
export async function verifyPassword(pw: string, hash: string | null | undefined, cost = BCRYPT_COST): Promise<boolean> {
  const ok = await bcrypt.compare(pw, hash ?? dummy(cost));
  return ok && !!hash;
}
