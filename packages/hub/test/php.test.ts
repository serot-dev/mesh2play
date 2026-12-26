// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { HubClient } from '@mesh2play/hub';
import { runConformance } from '@mesh2play/hub/server';
import { GOOGLE_CLIENT, appleTx, googleCredential, googleToken } from './iap-fixture';
import { CF_TOKEN, CF_TURN_URLS } from './cloudflare-turn-mock.mjs';
import { ADMIN_PAGE, ADMIN_PAGE_HEADERS } from '../src/admin-page';

/** Runs the same suite against the PHP hub when M2P_PHP_HUB points at it. */
const url = process.env.M2P_PHP_HUB;
describe.skipIf(!url)('PHP hub', () => {
  it('passes the conformance suite', async () => {
    const edge = process.env.M2P_PHP_EDGE;
    const results = await runConformance({
      client: () => new HubClient({ url: url! }),
      edgeClient: edge ? (token) => new HubClient({ url: edge, token }) : undefined,
      edgeRevokes: process.env.M2P_PHP_EDGE_REVOKES === '1',
      iap: process.env.M2P_PHP_IAP === '1' ? { apple: appleTx, google: googleToken } : undefined,
      adminToken: process.env.M2P_PHP_ADMIN ?? 'admin-token-123',
      // The hub's config has the matching extras (see the CI workflow): these checks are skipped without them.
      money: process.env.M2P_PHP_MONEY === '1',
      leadRole: process.env.M2P_PHP_STAFF === '1',
      lowerBoards: process.env.M2P_PHP_LOWER === '1',
      sumBoards: process.env.M2P_PHP_LOWER === '1',
      ...(process.env.M2P_PHP_COMMITTEE !== undefined ? { committeeBoards: true, google: { clientId: GOOGLE_CLIENT, credential: googleCredential } } : {}),
      committeeSpaces: process.env.M2P_PHP_COMMITTEE !== undefined, ...(process.env.M2P_PHP_COMMITTEE !== undefined ? { committeeKeepMs: 15_000 } : {}),
      guildCap: Number(process.env.M2P_PHP_GUILD_CAP ?? 0) || undefined,
      committeeCap: Number(process.env.M2P_PHP_COMMITTEE ?? 0) || undefined,
      ...(process.env.M2P_PHP_COMMITTEE ? { anchor: { url: 'wss://anchor.test/eu', region: 'eu', secret: 'a5'.repeat(32) } } : {}),
      witnessedCap: 5 * Number(process.env.M2P_PHP_COMMITTEE ?? 0) || undefined,
      guests: Number(process.env.M2P_PHP_GUESTS ?? 0) ? { perIpPerHour: Number(process.env.M2P_PHP_GUESTS) } : undefined,
      roomCap: process.env.M2P_PHP_ROOMCAP ? { prefix: 'cap-', max: 2 } : undefined,
      rooms: process.env.M2P_PHP_ROOMS === '1',
      ice: process.env.M2P_PHP_TURN
        ? {
            stun: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'],
            turn: { urls: ['turn:turn.test:3478'], secret: process.env.M2P_PHP_TURN, ttl: 3600 },
            // turn_provider pointing at the Cloudflare stand-in of stripe-mock.mjs (see the CI workflow).
            provider: process.env.M2P_PHP_TURN_PROVIDER === '1' ? { urls: CF_TURN_URLS, secret: CF_TOKEN } : undefined,
          }
        : undefined,
      worlds: process.env.M2P_PHP_WORLDS?.split(','),
      store: process.env.M2P_PHP_STORE_SECRET
        ? { product: 'starter', webhookSecret: process.env.M2P_PHP_STORE_SECRET, stripeWebhookSecret: process.env.M2P_PHP_STRIPE_SECRET }
        : undefined,
    });
    const failed = results.filter((r) => !r.ok);
    expect(failed, JSON.stringify(failed, null, 2)).toEqual([]);
  }, 120_000);

  it('serves the same staff page as the Node hub, with the same headers, and none on an edge hub', async () => {
    const r = await fetch(`${url}/admin`);
    expect(r.status).toBe(200);
    for (const [k, v] of Object.entries(ADMIN_PAGE_HEADERS)) expect(r.headers.get(k)).toBe(v);
    expect(await r.text()).toBe(ADMIN_PAGE);
    const edge = process.env.M2P_PHP_EDGE;
    if (edge) expect((await fetch(`${edge}/admin`)).status).toBe(404);
  });
});
