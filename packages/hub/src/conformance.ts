// Mesh2Play — developed by Serot.Dev — MIT License
import type { HubClient } from './client';
import { accountsChecks, guestLimitCheck } from './conformance/accounts';
import { charactersChecks } from './conformance/characters';
import { economyChecks } from './conformance/economy';
import { friendsChecks } from './conformance/friends';
import { guildsChecks } from './conformance/guilds';
import { iceChecks } from './conformance/ice';
import { judgingChecks } from './conformance/judging';
import { justiceChecks } from './conformance/justice';
import { conformanceKit } from './conformance/kit';
import { leaderboardsChecks } from './conformance/leaderboards';
import { matchmakingChecks } from './conformance/matchmaking';
import { messagesChecks } from './conformance/messages';
import { offlineChecks } from './conformance/offline';
import { partiesChecks } from './conformance/parties';
import { privacyChecks } from './conformance/privacy';
import { publicationsChecks } from './conformance/publications';
import { receiptsChecks } from './conformance/receipts';
import { requestsChecks } from './conformance/requests';
import { roomsChecks } from './conformance/rooms';
import { sharedChecks } from './conformance/shared';
import { signallingChecks } from './conformance/signalling';
import { staffChecks } from './conformance/staff';
import { storeChecks } from './conformance/store';
import { undoChecks } from './conformance/undo';

/** Result of one conformance check. */
export interface ConformanceResult {
  name: string;
  ok: boolean;
  error?: string;
}

/** Options for `runConformance`. */
export interface ConformanceOptions {
  /** Creates a fresh client pointing at the hub under test. */
  client: () => HubClient;
  /** Admin token configured on the hub (admin checks are skipped without it). */
  adminToken?: string;
  /** `auditAboveValue` configured on the hub (default 1000). */
  auditAboveValue?: number;
  /**
   * Optional edge hub sharing the secret: creates a client for it with the
   * given token. Enables the cross-hub edge-ticket check.
   */
  edgeClient?: (token: string) => HubClient;
  /**
   * The edge pulls revocations from the anchor hub with no delay (test setting:
   * `revocationPollMs: 0` / `revocation_poll_seconds => 0`). Enables the
   * "banned tickets stop working on edges at once" check.
   */
  edgeRevokes?: boolean;
  /** World ids configured on the hub (enables the worlds check). */
  worlds?: string[];
  /** Market fee configured on the hub, in basis points (default 0). */
  marketFeeBp?: number;
  /** Real-money store under test: a product id and the custom webhook secret (+ Stripe webhook secret if Stripe is configured). */
  store?: { product: string; webhookSecret: string; stripeWebhookSecret?: string };
  /**
   * The hub is configured with the test economy: `currencies: { crystals: { earnable: false, tradeable: false } }`,
   * `exchange: [{ from: 'silver', to: 'gold', give: 100, get: 1 }, { from: 'gold', to: 'silver', give: 1, get: 100 }]`,
   * `markets: { global: {}, desert: { currencies: ['sand'], feeBp: 1000, auctions: false }, fast: { bidStepBp: 1000, auctionMaxMs: 60000, noteMax: 0 } }`,
   * and an economy policy that refuses any action on an item whose kind starts with `cursed` (`cursed_item`).
   */
  money?: boolean;
  /** The hub has `lowerIsBetter: ['laps.*']`. */
  lowerBoards?: boolean;
  /** The hub has `sumBoards: ['kills.*']`. */
  sumBoards?: boolean;
  /** The hub's `guildMaxMembers` when it is small enough to fill in a test (e.g. 3). */
  guildCap?: number;
  /** The hub's `committeeValuePerHour` (`committee_value_per_hour`) when it is set: 1000 in the tests. */
  committeeCap?: number;
  /** The hub's `witnessedValuePerHour` (10 times `committeeCap`, say): checks what a witness it drew allows. */
  witnessedCap?: number;
  /** An edge hub the hub lists (`edges`), and its secret key: checks how it comes in, and what it watches. */
  edge?: { url: string; region?: string; secret: string };
  /** The hub's `committeeKeepDays`, in ms (short, 15 s or so: a check waits for a value to lapse). */
  committeeKeepMs?: number;
  /** The hub has `committeeBoards: ['race.*']`: checks what a committee may put on a leaderboard. */
  committeeBoards?: boolean;
  /** Google sign-in under test: the hub's client id, and a credential for it signed by a key that the hub trusts. */
  google?: { clientId: string; credential(claims: { sub: string; email?: string; email_verified?: boolean; aud?: string; exp?: number }): string };
  /** The hub has `committeeSpaces: ['sleep']` (and `guestAccounts` on, for the guest that may not sign). */
  committeeSpaces?: boolean;
  /**
   * The hub has guests on with this `perIpPerHour` (small, e.g. 4: the checks use them all and
   * then expect `rate_limited`), and the tests reach it from one address.
   */
  guests?: { perIpPerHour: number };
  /** The hub limits signalling rooms starting with `prefix` to `max` players (`roomLimits: { [prefix]: max }`, `max` small, e.g. 2), and no others. */
  roomCap?: { prefix: string; max: number };
  /**
   * The hub has these room types (`roomTypes` / `room_types`):
   * `duel: { max: 2, spectators: 1, visibility: ['public', 'private', 'friends', 'guild', 'invite'], holdSeconds: 10 }`,
   * `trio: { max: 3, reserved: 1, visibility: ['private'] }` and
   * `hall: { max: 20, visibility: ['guild', 'invite'], persistent: true, guests: false }`.
   * Without it, only the default type's basics are checked.
   */
  rooms?: boolean;
  /**
   * The hub's STUN/TURN settings, to check `GET /v1/ice` exactly: these STUN urls (`iceServers`), a
   * TURN with time-limited credentials made from `secret`, valid `ttl` seconds (`turn`), and a TURN
   * provider whose servers have these `urls` and whose API key is `secret` (`turnProvider`; the
   * provider makes new credentials on every call, like `cloudflareTurnMock`). Without it, only the
   * answer's shape is checked.
   */
  ice?: { stun: string[]; turn?: { urls: string[]; secret: string; ttl: number }; provider?: { urls: string[]; secret: string } };
  /** The hub's staff roles are the defaults plus `lead: ['roles', 'mute', 'kick']`. */
  leadRole?: boolean;
  /**
   * In-app purchases under test. The hub must map `com.mesh2play.test.gems`
   * (App Store) and `gems_test` (Google Play) to a product that grants 100 gems.
   */
  iap?: {
    /** Signs an App Store transaction payload with a chain the hub trusts. */
    apple?: (account: string, transactionId: string, extra?: Record<string, unknown>) => string;
    /** A purchase token the hub's Google endpoint accepts for that account. */
    google?: (account: string, n: number, refunded?: boolean) => string;
  };
}

/**
 * Runs the hub conformance suite against any hub. A hub is compatible with
 * Mesh2Play when every check passes — this is how the TypeScript and PHP hubs
 * are kept identical.
 *
 * @example
 * ```ts
 * const results = await runConformance({ client: () => new HubClient({ url: 'https://api.mygame.com' }), adminToken });
 * console.table(results);
 * ```
 */
export async function runConformance(o: ConformanceOptions): Promise<ConformanceResult[]> {
  const kit = conformanceKit(o);
  await accountsChecks(kit);
  await signallingChecks(kit);
  await iceChecks(kit);
  await roomsChecks(kit);
  await charactersChecks(kit);
  await receiptsChecks(kit);
  await leaderboardsChecks(kit);
  await requestsChecks(kit);
  await offlineChecks(kit);
  await friendsChecks(kit);
  await guildsChecks(kit);
  await partiesChecks(kit);
  await messagesChecks(kit);
  await matchmakingChecks(kit);
  await sharedChecks(kit);
  await economyChecks(kit);
  await judgingChecks(kit);
  await justiceChecks(kit);
  await undoChecks(kit);
  await storeChecks(kit);
  await publicationsChecks(kit);
  await privacyChecks(kit);
  await staffChecks(kit);
  await guestLimitCheck(kit); // last: it uses up the guests this address may make
  return kit.results;
}
