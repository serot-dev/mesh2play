// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * TEST ONLY: signs App Store-style JWS with the fake chain in
 * fixtures/apple-test-chain, and fakes the Google Play Developer API.
 */
import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dirOf = (chain: string) => fileURLToPath(new URL(`./fixtures/${chain}/`, import.meta.url));
let dir = dirOf('apple-test-chain');
const pem = (f: string, d = dir) => readFileSync(d + f, 'utf8');
const der = (f: string, d = dir) => pem(f, d).replace(/-----[^-]+-----|\s/g, '');

/** The P-384 / SHA-384 chain, shaped like Apple's real one. */
export const TEST_ROOT_P384_FP = 'AD5CCDB40C045E3DAC822D136E044F884DFD0C219A2CC010A11F6712D741B620';
export function signAppleP384(payload: Record<string, unknown>): string {
  const keep = dir;
  dir = dirOf('apple-test-chain-p384');
  try {
    return signApple(payload);
  } finally {
    dir = keep;
  }
}

/** SHA-256 fingerprint of the fake root, to pin in tests instead of Apple's. */
export const TEST_ROOT_FP = '22CA47ECCBDEDEB1BE5AACCD5FE4F9FB115C2F5D032390CE5899DBB76981B55A';
export const TEST_BUNDLE = 'com.mesh2play.test';

export function signApple(payload: Record<string, unknown>, o: { leaf?: 'leaf.pem' | 'other-leaf.pem' } = {}): string {
  const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const head = enc({ alg: 'ES256', x5c: [der(o.leaf ?? 'leaf.pem'), der('inter.pem'), der('root.pem')] });
  const body = enc({ signedDate: Date.now(), ...payload });
  const sig = sign('sha256', Buffer.from(`${head}.${body}`), { key: createPrivateKey(pem('leaf.key')), dsaEncoding: 'ieee-p1363' });
  return `${head}.${body}.${sig.toString('base64url')}`;
}

export const appleTx = (account: string, tx: string, extra: Record<string, unknown> = {}) =>
  signApple({ bundleId: TEST_BUNDLE, environment: 'Sandbox', transactionId: tx, originalTransactionId: tx, productId: 'com.mesh2play.test.gems', appAccountToken: account, type: 'Consumable', ...extra });

/** The key of the test service account, as Google's signing key in the tests of Google sign-in: its public half is what `/google/certs` of `google-play-mock.mjs` gives. */
export const GOOGLE_CLIENT = 'test-client.apps.googleusercontent.test';
export function googleCredential(claims: Record<string, unknown>): string {
  const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const now = Math.floor(Date.now() / 1000), text = `${enc({ alg: 'RS256', kid: 'test', typ: 'JWT' })}.${enc({ iss: 'https://accounts.google.com', aud: GOOGLE_CLIENT, iat: now, exp: now + 600, ...claims })}`;
  return `${text}.${sign('sha256', Buffer.from(text), createPrivateKey(readFileSync(new URL('./fixtures/google-test-sa.key', import.meta.url)))).toString('base64url')}`;
}

/** Google tokens used by the fake API: `gp-<account>-<n>[-refunded]`. */
export const googleToken = (account: string, n: number, refunded = false) => `gp-${account}-${n}${refunded ? '-refunded' : ''}`;
