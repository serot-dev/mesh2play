// Mesh2Play — developed by Serot.Dev — MIT License
/** What the checks of every topic use: people to try with, and how a check is written down. */
import { generateKeyPair, signBatch, type Receipt } from '@mesh2play/proof';
import { HubError, type HubClient } from '../client';
import type { ConformanceOptions, ConformanceResult } from '../conformance';

export const expectError = async (p: Promise<unknown>, code: string) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof HubError && e.code === code) return;
    throw new Error(`expected ${code}, got ${e instanceof HubError ? e.code : String(e)}`, { cause: e });
  }
  throw new Error(`expected ${code}, got success`);
};
export const assert = (cond: unknown, msg: string) => {
  if (!cond) throw new Error(msg);
};

export type Kit = ReturnType<typeof conformanceKit>;
export function conformanceKit(o: ConformanceOptions) {
  const results: ConformanceResult[] = [];
  const check = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
      results.push({ name, ok: true });
    } catch (e) {
      results.push({ name, ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  };
  // Unique test identities (not game logic, so OS randomness is fine).
  const uniq = () => `${Date.now().toString(36)}${crypto.getRandomValues(new Uint32Array(1))[0]!.toString(36)}`;
  const user = async () => {
    const c = o.client(), email = `u${uniq()}@test.dev`, password = 'a-good-password';
    const r = await c.register(email, password);
    const k = generateKeyPair();
    await c.registerKey(k.secretKey, k.publicKey);
    return { c, id: r.account.id, k, email, password };
  };
  /** A judge/auditor: an account whose key the operator marked trusted (fresh accounts cannot judge). */
  const judge = async () => {
    const u = await user();
    if (!o.adminToken) throw new Error('needs adminToken (judges must be trusted or have reputation)');
    await o.client().call('POST', '/admin/trust', { key: u.k.publicKey, trusted: true }, { 'x-admin-token': o.adminToken });
    return u;
  };

  let judgePanel: Awaited<ReturnType<typeof user>>[] | null = null;
  /** Credits currencies/items through a quorum-signed `grant` receipt (the only way value is created). */
  const grant = async (player: string, data: Record<string, unknown>, kind = 'grant') => {
    judgePanel ??= [await judge(), await judge(), await judge(), await judge()];
    const keys = judgePanel.map((j) => j.k.publicKey);
    const r: Receipt = { kind, player, data, sector: 9, tick: Date.now(), checkpoint: `eco-${uniq()}`, value: 1 };
    const panel = judgePanel.slice(0, 3), auditor = judgePanel[3]!;
    const res = await panel[0]!.c.submitBatch({ receipts: [r], members: keys.slice(0, 3), signatures: panel.slice(0, 2).map((j) => signBatch(j.k.secretKey, j.k.publicKey, [r])) });
    // Big grants are always audited (value floor): an independent trusted auditor confirms them.
    if (res.results[0]!.status === 'pending_audit') await auditor.c.auditAnswer(res.results[0]!.id, r.checkpoint);
    assert((await panel[0]!.c.receipt(res.results[0]!.id)).status === 'final', 'grant receipt final');
    return res.results[0]!.id;
  };
  /** A receipt signed by judges with standing that the hub refuses all the same. */
  const expectGrantRejected = async (r: Receipt) => {
    const panel = judgePanel!.slice(0, 3);
    const res = await panel[0]!.c.submitBatch({ receipts: [r], members: panel.map((j) => j.k.publicKey), signatures: panel.map((j) => signBatch(j.k.secretKey, j.k.publicKey, [r])) });
    assert(res.results[0]!.status === 'rejected', `refused (${res.results[0]!.status})`);
  };
  const codeOf = async (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof HubError ? e.code : String(e)));

  /** A guest with a device key (`perIpPerHour` of them at most from here in all the checks: the last one uses up the rest). */
  let guestsMade = 0;
  const guest = async () => {
    const c = o.client();
    const r = await c.guest();
    guestsMade++;
    assert(r.account.guest === true && r.account.email === null && r.token, `guest payload ${JSON.stringify(r.account)}`);
    const k = generateKeyPair();
    await c.registerKey(k.secretKey, k.publicKey);
    return { c, id: r.account.id, k };
  };
  /** Five more devices: the one the account had is retired. */
  const retire = async (c: HubClient) => {
    for (let i = 0; i < 5; i++) {
      const k = generateKeyPair();
      await c.registerKey(k.secretKey, k.publicKey);
    }
  };

  return { o, results, check, uniq, user, judge, grant, expectGrantRejected, codeOf, guestsMade: () => guestsMade, guest, retire };
}
