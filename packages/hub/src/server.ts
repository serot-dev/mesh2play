// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * `@mesh2play/hub/server`: the hub itself (Node, Bun, Deno, Workers), what its options take, and the
 * conformance suite that any hub must pass (the PHP one too).
 * @packageDocumentation
 */
export { createHub, toNodeHandler, withClientIp, DEFAULT_STAFF_ROLES, type HubOptions, type HubStatus, type ExtraRoute, type NodeRequestLike, type NodeResponseLike } from './create-hub';
export { DEFAULT_ROOM_TYPES } from './rooms';
export type { EconomyOptions } from './economy';
export { cloudflareTurn, turnOnly, type CloudflareTurnOptions, type TurnProvider } from './turn';
export { verifyStripeSignature, hmacHex, type StoreOptions, type StripeOptions } from './payments';
export type { IapOptions, AppleIapOptions, GoogleIapOptions, VerifiedPurchase } from './iap';
export { runConformance, type ConformanceResult, type ConformanceOptions } from './conformance';
export { AuthService, type AuthServiceOptions, type AuthResult, type AuthError } from './auth/service';
export { SessionTokens, type SessionClaims, type SessionOptions } from './auth/sessions';
export { hashPassword, verifyPassword, checkPasswordPolicy, BCRYPT_COST, type PasswordProblem } from './auth/passwords';
export { verifyGoogleIdToken, type GoogleIdentity } from './auth/google';
export { MemoryAccountStore, type Account, type AccountStore } from './auth/store';
export { LoginThrottle } from './auth/throttle';
export { sessionCookie, clearCookie, readCookie, isAllowedOrigin, type CookieOptions } from './auth/http';
