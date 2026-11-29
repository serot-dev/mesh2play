// Mesh2Play — developed by Serot.Dev — MIT License
import type { OrderView, Product } from './types';
import type { IapOptions } from './iap';

/** Stripe settings for real-money purchases (web). */
export interface StripeOptions {
  /** Secret API key (`sk_live_…` / `sk_test_…`). Never ship it to clients. */
  secretKey: string;
  /** Signing secret of your webhook endpoint (`whsec_…`). */
  webhookSecret: string;
  /** For tests / proxies (default https://api.stripe.com). */
  apiBase?: string;
  fetch?: typeof fetch;
}

/** Real-money store configuration. */
export interface StoreOptions {
  products: Product[];
  /** Where Stripe sends the player after paying / cancelling (`{order}` is replaced). */
  successUrl?: string;
  cancelUrl?: string;
  stripe?: StripeOptions;
  /**
   * Shared secret for the generic webhook (`POST /v1/store/webhook/custom`):
   * any payment backend — your own server, a mobile-store relay, a reseller —
   * confirms payments by signing the body with HMAC-SHA256.
   */
  webhookSecret?: string;
  /** In-app purchases: App Store and Google Play, verified by the hub itself. */
  iap?: IapOptions;
}

const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

/** HMAC-SHA256 of `msg` with `secret`, in hex (used to verify payment webhooks). */
export async function hmacHex(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(msg)));
}

/** Constant-time string comparison. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/**
 * Verifies a `Stripe-Signature` header (`t=…,v1=…`): HMAC-SHA256 of
 * `${t}.${rawBody}` with the webhook secret, within `toleranceSec` of now.
 */
export async function verifyStripeSignature(header: string | null, rawBody: string, secret: string, nowSec: number, toleranceSec = 300): Promise<boolean> {
  // An empty secret (a misconfigured hub) would let anyone sign: refused, as in the PHP hub.
  if (!header || !secret) return false;
  const parts = header.split(',').map((p) => { const i = p.trim().indexOf('='); return i < 0 ? [p.trim()] : [p.trim().slice(0, i), p.trim().slice(i + 1)]; });
  const t = parts.find(([k]) => k === 't')?.[1];
  const sigs = parts.filter(([k]) => k === 'v1').map(([, v]) => v ?? '');
  if (!t || !/^\d+$/.test(t) || Math.abs(nowSec - Number(t)) > toleranceSec || !sigs.length) return false;
  const expected = await hmacHex(secret, `${t}.${rawBody}`);
  return sigs.some((s) => safeEqual(s, expected));
}

/** Creates a Stripe Checkout Session for an order and returns the payment page URL. */
export async function stripeCheckout(s: StripeOptions, store: StoreOptions, order: OrderView, product: Product): Promise<{ id: string; url: string }> {
  const fill = (u: string | undefined, fallback: string) => (u ?? fallback).replace('{order}', order.id);
  const form = new URLSearchParams({
    mode: 'payment',
    success_url: fill(store.successUrl, 'https://example.com/paid?order={order}'),
    cancel_url: fill(store.cancelUrl, 'https://example.com/cancelled?order={order}'),
    client_reference_id: order.id,
    'metadata[order]': order.id,
    'payment_intent_data[metadata][order]': order.id,
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': product.price.currency,
    'line_items[0][price_data][unit_amount]': String(product.price.amount),
    'line_items[0][price_data][product_data][name]': product.name,
  });
  const res = await (s.fetch ?? fetch)(`${(s.apiBase ?? 'https://api.stripe.com').replace(/\/$/, '')}/v1/checkout/sessions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${s.secretKey}`, 'content-type': 'application/x-www-form-urlencoded', 'idempotency-key': order.id },
    body: form.toString(),
  });
  const json = (await res.json().catch(() => ({}))) as { id?: string; url?: string };
  if (!res.ok || !json.url || !json.id) throw new Error(`stripe ${res.status}`);
  return { id: json.id, url: json.url };
}
