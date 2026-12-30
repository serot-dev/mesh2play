// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * The Node hub on Cloudflare Workers. It keeps its state in memory, and Cloudflare runs a Worker
 * in many isolates at once and stops them when it likes: a hub in the Worker itself would give
 * each isolate its own accounts and rooms, and forget them. So the hub lives in one Durable
 * Object (one instance, one thread, requests in order), which saves a snapshot to its own
 * storage 5 s after a change and loads it when it starts again (a restart within those 5 s loses them).
 *
 * Fine for small games and prototypes: one Durable Object serves every request, in one region.
 * Large games: the PHP hub with MariaDB or PostgreSQL.
 *
 * wrangler.toml:
 *   main = "examples/server/cloudflare-worker.ts"
 *   compatibility_flags = ["nodejs_compat"]          # bcryptjs imports "crypto"
 *   [[durable_objects.bindings]]
 *   name = "HUB"
 *   class_name = "HubObject"
 *   [[migrations]]
 *   tag = "v1"
 *   new_sqlite_classes = ["HubObject"]
 * Secrets: `wrangler secret put HUB_SECRET` and `wrangler secret put ADMIN_TOKEN`.
 */
import { createHub } from '@mesh2play/hub/server';

/** The parts of the Workers runtime used here (install @cloudflare/workers-types for all of them). */
interface DurableObjectStorage {
  get<T>(key: string): Promise<T | undefined>;
  get<T>(keys: string[]): Promise<Map<string, T>>;
  put(entries: Record<string, unknown>): Promise<void>;
  delete(keys: string[]): Promise<number>;
  getAlarm(): Promise<number | null>;
  setAlarm(at: number): Promise<void>;
  transaction<T>(fn: (txn: DurableObjectStorage) => Promise<T>): Promise<T>;
}
interface DurableObjectState {
  storage: DurableObjectStorage;
  blockConcurrencyWhile<T>(fn: () => Promise<T>): Promise<T>;
}
interface DurableObjectNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(req: Request): Promise<Response> };
}
interface Env {
  HUB: DurableObjectNamespace;
  HUB_SECRET: string;
  ADMIN_TOKEN?: string;
  ORIGINS?: string;
}

/** Storage values are limited in size (128 KiB on the oldest storage backend): the snapshot is kept in pieces. */
const PIECE = 100_000;
const SAVE_AFTER_MS = 5_000;

export class HubObject {
  private hub!: ReturnType<typeof createHub>;
  private changed = false;

  constructor(private readonly state: DurableObjectState, env: Env) {
    void state.blockConcurrencyWhile(async () => {
      const n = (await state.storage.get<number>('snapshot.pieces')) ?? 0;
      const keys = Array.from({ length: n }, (_, i) => `snapshot.${i}`);
      const pieces = n ? await state.storage.get<string>(keys) : new Map<string, string>();
      const restore = n ? keys.map((k) => pieces.get(k) ?? '').join('') : undefined;
      this.hub = createHub({
        secret: env.HUB_SECRET,
        adminToken: env.ADMIN_TOKEN,
        allowedOrigins: env.ORIGINS?.split(','),
        trustedIpHeaders: ['cf-connecting-ip'], // Cloudflare writes the player's address there: for the limits
        restore,
      });
    });
  }

  async fetch(req: Request): Promise<Response> {
    const res = await this.hub.fetch(req);
    // Anything but a read may have changed the state: save it soon (one alarm for many requests).
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
      this.changed = true;
      if ((await this.state.storage.getAlarm()) === null) await this.state.storage.setAlarm(Date.now() + SAVE_AFTER_MS);
    }
    return res;
  }

  async alarm(): Promise<void> {
    if (!this.changed) return;
    this.changed = false;
    const snap = this.hub.snapshot();
    const n = Math.ceil(snap.length / PIECE);
    const old = (await this.state.storage.get<number>('snapshot.pieces')) ?? 0;
    // One transaction: a crash never leaves half an old and half a new snapshot. A put takes at most 128 keys.
    try {
      await this.state.storage.transaction(async (txn) => {
        for (let i = 0; i < n; i += 100) {
          const entries: Record<string, unknown> = {};
          for (let j = i; j < Math.min(n, i + 100); j++) entries[`snapshot.${j}`] = snap.slice(j * PIECE, (j + 1) * PIECE);
          await txn.put(entries);
        }
        await txn.put({ 'snapshot.pieces': n });
        if (old > n) await txn.delete(Array.from({ length: old - n }, (_, i) => `snapshot.${n + i}`));
      });
    } catch (e) {
      this.changed = true; // not saved: Cloudflare runs the alarm again
      throw e;
    }
  }
}

export default {
  fetch: (req: Request, env: Env) => env.HUB.get(env.HUB.idFromName('main')).fetch(req),
};
