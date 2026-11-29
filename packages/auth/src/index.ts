// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * `@mesh2play/auth`: sign-up, email/password and Google login, secure sessions.
 * @packageDocumentation
 */
export { AuthService, type AuthServiceOptions, type AuthResult, type AuthError } from './service';
export { SessionTokens, type SessionClaims, type SessionOptions } from './sessions';
export { hashPassword, verifyPassword, checkPasswordPolicy, BCRYPT_COST, type PasswordProblem } from './passwords';
export { verifyGoogleIdToken, type GoogleIdentity } from './google';
export { MemoryAccountStore, type Account, type AccountStore } from './store';
export { LoginThrottle } from './throttle';
export { sessionCookie, clearCookie, readCookie, isAllowedOrigin, type CookieOptions } from './http';
