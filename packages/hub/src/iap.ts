// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * In-app purchase verification on standard WebCrypto only, so it runs in
 * Node, Deno, Cloudflare Workers and bundles for the browser without Node
 * built-ins. Includes the minimal X.509 (DER) parsing it needs.
 */

/** SHA-256 fingerprint of "Apple Root CA - G3" (published by Apple). */
export const APPLE_ROOT_G3_SHA256 = '63343ABFB89A6A03EBB57E9B3F5FA7BE7C4F5C756F3017B3A8C488C3653E9179';
// Extension OIDs Apple puts on the signing chain (DER-encoded, searched in the certificate).
const OID_APPLE_LEAF = hexBytes('060a2a864886f76364060b01'); // 1.2.840.113635.100.6.11.1
const OID_APPLE_WWDR = hexBytes('060a2a864886f76364060201'); // 1.2.840.113635.100.6.2.1

/** App Store (StoreKit 2) settings. */
export interface AppleIapOptions {
  /** Your app's bundle id: transactions for any other app are refused. */
  bundleId: string;
  /** Accept only this environment (default: 'Production'; use 'Sandbox' while testing, 'any' for both). */
  environment?: 'Production' | 'Sandbox' | 'any';
  /** Pinned root fingerprints (default: Apple Root CA - G3). Only tests should change it. */
  rootFingerprints?: string[];
}

/** Google Play settings. */
export interface GoogleIapOptions {
  packageName: string;
  /** Service account with access to the Play Developer API (the JSON key's fields). */
  serviceAccount: { client_email: string; private_key: string };
  /** For tests / proxies. */
  apiBase?: string;
  tokenUrl?: string;
  fetch?: typeof fetch;
}

/** Options for in-app purchase verification (Apple and Google Play). */
export interface IapOptions {
  apple?: AppleIapOptions;
  google?: GoogleIapOptions;
  /**
   * The purchase must carry the player's account id (`appAccountToken` on iOS,
   * `obfuscatedAccountId` on Android), so a purchase made by one player can never
   * be redeemed by another. Default true.
   */
  requireAccountLink?: boolean;
}

/** What a verified store purchase says. */
export interface VerifiedPurchase {
  provider: 'apple' | 'google';
  /** Unique per purchase: used to make redemption idempotent. */
  transactionId: string;
  /** Store product id (`com.mygame.gems500`, `gems_500`…). */
  storeProductId: string;
  /** Account id linked at purchase time, if any. */
  account: string | null;
  /** Already refunded or revoked by the store. */
  revoked: boolean;
}

// ------------------------------------------------------------------ bytes

function hexBytes(h: string): Uint8Array {
  return Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));
}
const toHex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
function b64ToBytes(s: string): Uint8Array {
  const std = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(std + '='.repeat((4 - (std.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
function bytesToB64url(b: Uint8Array): string {
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const utf8 = new TextEncoder();
const b64urlJson = (s: string): Record<string, unknown> => {
  const v = JSON.parse(new TextDecoder().decode(b64ToBytes(s))) as unknown;
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('apple: bad JSON');
  return v as Record<string, unknown>;
};
const contains = (hay: Uint8Array, needle: Uint8Array) => {
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return true;
  }
  return false;
};
const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
// A copy with its own ArrayBuffer: WebCrypto wants exactly these bytes.
const own = (b: Uint8Array): Uint8Array<ArrayBuffer> => new Uint8Array(b);

// ------------------------------------------------------------------ DER / X.509

interface Tlv {
  tag: number;
  start: number;
  body: number;
  end: number;
}

function tlv(b: Uint8Array, i: number): Tlv {
  if (i + 2 > b.length) throw new Error('x509: truncated');
  const tag = b[i]!;
  let len = b[i + 1]!;
  let body = i + 2;
  if (len & 0x80) {
    const n = len & 0x7f;
    if (n < 1 || n > 4) throw new Error('x509: bad length');
    len = 0;
    for (let k = 0; k < n; k++) len = len * 256 + b[body + k]!;
    body += n;
  }
  if (body + len > b.length) throw new Error('x509: truncated');
  return { tag, start: i, body, end: body + len };
}

function children(b: Uint8Array, t: Tlv): Tlv[] {
  const out: Tlv[] = [];
  for (let i = t.body; i < t.end; ) {
    const c = tlv(b, i);
    out.push(c);
    i = c.end;
  }
  return out;
}

const oidHex = (b: Uint8Array, t: Tlv) => toHex(b.subarray(t.body, t.end));
const OID = {
  ecdsaSha256: '2a8648ce3d040302',
  ecdsaSha384: '2a8648ce3d040303',
  p256: '2a8648ce3d030107',
  p384: '2b81040022',
};

function derTime(b: Uint8Array, t: Tlv): number {
  const s = new TextDecoder().decode(b.subarray(t.body, t.end));
  const m = t.tag === 0x17 ? /^(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)Z$/.exec(s) : /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)Z$/.exec(s);
  if (!m) throw new Error('x509: bad time');
  const y = t.tag === 0x17 ? (Number(m[1]) < 50 ? 2000 : 1900) + Number(m[1]) : Number(m[1]);
  return Date.UTC(y, Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]));
}

interface Cert {
  der: Uint8Array;
  tbs: Uint8Array;
  sigAlg: string;
  sig: Uint8Array;
  issuer: Uint8Array;
  subject: Uint8Array;
  notBefore: number;
  notAfter: number;
  spki: Uint8Array;
  curve: string;
}

function parseCert(der: Uint8Array): Cert {
  const root = tlv(der, 0);
  if (root.tag !== 0x30 || root.end !== der.length) throw new Error('x509: not a certificate');
  const [tbsT, algT, sigT] = children(der, root);
  if (!tbsT || !algT || !sigT || sigT.tag !== 0x03) throw new Error('x509: bad structure');
  const tbs = children(der, tbsT);
  // [explicit version], serial, signature algorithm, issuer, validity, subject, spki
  const k = tbs[0]?.tag === 0xa0 ? 3 : 2;
  const issuer = tbs[k], validity = tbs[k + 1], subject = tbs[k + 2], spki = tbs[k + 3];
  if (!issuer || !validity || !subject || !spki) throw new Error('x509: bad structure');
  const [nb, na] = children(der, validity);
  const spkiAlg = children(der, children(der, spki)[0]!);
  return {
    der,
    tbs: der.subarray(tbsT.start, tbsT.end),
    sigAlg: oidHex(der, children(der, algT)[0]!),
    sig: der.subarray(sigT.body + 1, sigT.end), // skip the "unused bits" byte
    issuer: der.subarray(issuer.start, issuer.end),
    subject: der.subarray(subject.start, subject.end),
    notBefore: derTime(der, nb!),
    notAfter: derTime(der, na!),
    spki: der.subarray(spki.start, spki.end),
    curve: spkiAlg[1] ? oidHex(der, spkiAlg[1]) : '',
  };
}

/** DER ECDSA signature → raw r||s (what WebCrypto expects). */
function rawSig(der: Uint8Array, size: number): Uint8Array {
  const seq = tlv(der, 0);
  const [r, s] = children(der, seq);
  const part = (t: Tlv) => {
    let v = der.subarray(t.body, t.end);
    while (v.length > size && v[0] === 0) v = v.subarray(1);
    if (v.length > size) throw new Error('x509: bad signature');
    const out = new Uint8Array(size);
    out.set(v, size - v.length);
    return out;
  };
  const out = new Uint8Array(size * 2);
  out.set(part(r!), 0);
  out.set(part(s!), size);
  return out;
}

const curveOf = (c: string) => (c === OID.p256 ? { namedCurve: 'P-256', size: 32 } : c === OID.p384 ? { namedCurve: 'P-384', size: 48 } : null);

async function ecKey(c: Cert): Promise<{ key: CryptoKey; size: number }> {
  const curve = curveOf(c.curve);
  if (!curve) throw new Error('x509: unsupported key');
  const key = await crypto.subtle.importKey('spki', own(c.spki), { name: 'ECDSA', namedCurve: curve.namedCurve }, false, ['verify']);
  return { key, size: curve.size };
}

/** Does `issuer` sign `cert`? */
async function signedBy(cert: Cert, issuer: Cert): Promise<boolean> {
  if (!sameBytes(cert.issuer, issuer.subject)) return false;
  const hash = cert.sigAlg === OID.ecdsaSha256 ? 'SHA-256' : cert.sigAlg === OID.ecdsaSha384 ? 'SHA-384' : null;
  if (!hash) return false;
  const { key, size } = await ecKey(issuer);
  return crypto.subtle.verify({ name: 'ECDSA', hash }, key, own(rawSig(cert.sig, size)), own(cert.tbs));
}

// ------------------------------------------------------------------ Apple

/**
 * Verifies an App Store JWS (signed transaction or server notification):
 * ES256 signature by the leaf certificate, leaf → Apple WWDR intermediate →
 * pinned Apple root, validity at signing time, and Apple's extension OIDs.
 * Returns the decoded payload or throws.
 */
export async function verifyAppleJws(jws: string, o: Pick<AppleIapOptions, 'rootFingerprints'>, now = Date.now()): Promise<Record<string, unknown>> {
  const parts = jws.split('.');
  if (parts.length !== 3 || jws.length > 64_000) throw new Error('apple: malformed JWS');
  const header = b64urlJson(parts[0]!) as { alg?: string; x5c?: unknown };
  if (header.alg !== 'ES256' || !Array.isArray(header.x5c) || header.x5c.length !== 3 || !header.x5c.every((c) => typeof c === 'string')) throw new Error('apple: bad header');
  const [leaf, inter, root] = (header.x5c as string[]).map((c) => parseCert(b64ToBytes(c)));
  const fp = toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', own(root!.der)))).toUpperCase();
  const pins = (o.rootFingerprints ?? [APPLE_ROOT_G3_SHA256]).map((x) => x.replace(/:/g, '').toUpperCase());
  if (!pins.includes(fp)) throw new Error('apple: untrusted root');
  if (!(await signedBy(inter!, root!)) || !(await signedBy(leaf!, inter!))) throw new Error('apple: broken chain');
  if (!contains(leaf!.der, OID_APPLE_LEAF) || !contains(inter!.der, OID_APPLE_WWDR)) throw new Error('apple: not an App Store signing chain');
  const payload = b64urlJson(parts[1]!);
  const at = typeof payload.signedDate === 'number' ? payload.signedDate : now;
  for (const c of [leaf!, inter!, root!]) if (at < c.notBefore || at > c.notAfter) throw new Error('apple: certificate not valid at signing time');
  const { key } = await ecKey(leaf!);
  const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, own(b64ToBytes(parts[2]!)), own(utf8.encode(`${parts[0]}.${parts[1]}`)));
  if (!ok) throw new Error('apple: bad signature');
  return payload;
}

/** Verifies a StoreKit 2 signed transaction for this app. */
export async function verifyAppleTransaction(jws: string, o: AppleIapOptions, now = Date.now()): Promise<VerifiedPurchase> {
  const p = await verifyAppleJws(jws, o, now);
  if (p.bundleId !== o.bundleId) throw new Error('apple: other app');
  const env = o.environment ?? 'Production';
  if (env !== 'any' && p.environment !== env) throw new Error('apple: wrong environment');
  if (typeof p.transactionId !== 'string' || typeof p.productId !== 'string') throw new Error('apple: incomplete transaction');
  return {
    provider: 'apple',
    transactionId: p.transactionId,
    storeProductId: p.productId,
    account: typeof p.appAccountToken === 'string' ? p.appAccountToken.toLowerCase() : null,
    revoked: p.revocationDate !== undefined,
  };
}

// ------------------------------------------------------------------ Google

function pemBytes(pem: string): Uint8Array {
  return b64ToBytes(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''));
}

/** Google Play Developer API client: one access token, reused until it expires. */
export class GooglePlay {
  private token: { value: string; exp: number } | null = null;
  private key: Promise<CryptoKey> | null = null;

  constructor(private readonly o: GoogleIapOptions) {}

  private get f() {
    return this.o.fetch ?? fetch;
  }

  private async accessToken(now: number): Promise<string> {
    if (this.token && this.token.exp > now + 60_000) return this.token.value;
    const tokenUrl = this.o.tokenUrl ?? 'https://oauth2.googleapis.com/token';
    const enc = (v: unknown) => bytesToB64url(utf8.encode(JSON.stringify(v)));
    const iat = Math.floor(now / 1000);
    const unsigned = `${enc({ alg: 'RS256', typ: 'JWT' })}.${enc({ iss: this.o.serviceAccount.client_email, scope: 'https://www.googleapis.com/auth/androidpublisher', aud: tokenUrl, iat, exp: iat + 3600 })}`;
    // Service-account keys are PKCS#8 ("BEGIN PRIVATE KEY").
    this.key ??= crypto.subtle.importKey('pkcs8', own(pemBytes(this.o.serviceAccount.private_key)), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
    const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', await this.key, own(utf8.encode(unsigned))));
    const res = await this.f(tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${unsigned}.${bytesToB64url(sig)}`,
    });
    const j = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!res.ok || !j.access_token) throw new Error('google: no access token');
    this.token = { value: j.access_token, exp: now + (j.expires_in ?? 3600) * 1000 };
    return j.access_token;
  }

  private url(path: string) {
    return `${(this.o.apiBase ?? 'https://androidpublisher.googleapis.com').replace(/\/$/, '')}/androidpublisher/v3/applications/${encodeURIComponent(this.o.packageName)}/purchases/${path}`;
  }

  /** Verifies a one-time product purchase or a subscription with Google. */
  async verify(storeProductId: string, purchaseToken: string, kind: 'product' | 'subscription', now = Date.now()): Promise<VerifiedPurchase> {
    if (!/^[\w.-]{1,150}$/.test(storeProductId) || !/^[\w.:-]{10,2048}$/.test(purchaseToken)) throw new Error('google: bad input');
    const auth = { authorization: `Bearer ${await this.accessToken(now)}` };
    if (kind === 'product') {
      const res = await this.f(this.url(`products/${encodeURIComponent(storeProductId)}/tokens/${encodeURIComponent(purchaseToken)}`), { headers: auth });
      if (!res.ok) throw new Error('google: purchase not found');
      const p = (await res.json()) as { purchaseState?: number; orderId?: string; obfuscatedExternalAccountId?: string; acknowledgementState?: number };
      if (p.purchaseState !== 0 && p.purchaseState !== 1) throw new Error('google: not purchased');
      // Acknowledge, or Google refunds the purchase after 3 days.
      if (p.purchaseState === 0 && p.acknowledgementState !== 1)
        await this.f(this.url(`products/${encodeURIComponent(storeProductId)}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`), { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: '{}' });
      return { provider: 'google', transactionId: p.orderId ?? `token:${purchaseToken}`, storeProductId, account: p.obfuscatedExternalAccountId?.toLowerCase() ?? null, revoked: p.purchaseState === 1 };
    }
    const res = await this.f(this.url(`subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`), { headers: auth });
    if (!res.ok) throw new Error('google: subscription not found');
    const s = (await res.json()) as { subscriptionState?: string; latestOrderId?: string; lineItems?: { productId?: string }[]; externalAccountIdentifiers?: { obfuscatedExternalAccountId?: string }; acknowledgementState?: string };
    if (!s.lineItems?.some((l) => l.productId === storeProductId)) throw new Error('google: other product');
    const active = s.subscriptionState === 'SUBSCRIPTION_STATE_ACTIVE' || s.subscriptionState === 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD';
    if (active && s.acknowledgementState !== 'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED')
      await this.f(this.url(`subscriptions/${encodeURIComponent(storeProductId)}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`), { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: '{}' });
    if (!active && s.subscriptionState !== 'SUBSCRIPTION_STATE_CANCELED') throw new Error('google: subscription not active');
    // Each renewal has its own order id (…..0, …..1): every renewal is a new, idempotent grant.
    return { provider: 'google', transactionId: s.latestOrderId ?? `token:${purchaseToken}`, storeProductId, account: s.externalAccountIdentifiers?.obfuscatedExternalAccountId?.toLowerCase() ?? null, revoked: false };
  }
}
