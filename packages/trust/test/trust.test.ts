// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { hexToBytes } from '@noble/hashes/utils.js';
import { World, defineComponent, type WorldSnapshot } from '@mesh2play/ecs';
import {
  BeaconVerifier, BondLedger, CheckpointChain, HashChainBeacon, InputLedger, MerkleTree, ReputationBook,
  answerAudit, arbitrateStep, evaluateBatch, evaluateReceipt, evasionProbability, findDivergence, generateKeyPair, hashValue,
  judgeAudit, latencyWeight, resolveSortition, runAudit, selectTribunal, shadowMembership, shouldAudit,
  signCheckpoint, signInput, signReceipt, signValue, snapshotLeaves, snapshotMerkleRoot, sortitionTicket,
  tallyVotes, verifyMerkleProof, verifyTicket, verifyValue, vrfProve, vrfVerify,
  type AuditTask, type Receipt, type ReplayableSim,
} from '@mesh2play/trust';

describe('signatures', () => {
  it('signs, verifies and detects tampering', () => {
    const k = generateKeyPair();
    const sig = signValue(k.secretKey, { gold: 10 });
    expect(verifyValue(k.publicKey, { gold: 10 }, sig)).toBe(true);
    expect(verifyValue(k.publicKey, { gold: 11 }, sig)).toBe(false);
    expect(verifyValue(k.publicKey, { gold: 10 }, 'zz')).toBe(false);
  });
});

describe('VRF (RFC 9381, ECVRF-EDWARDS25519-SHA512-TAI)', () => {
  // Official test vectors, RFC 9381 Appendix B.3 (examples 16–18).
  const vectors = [
    ['9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60', 'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a', '',
      '8657106690b5526245a92b003bb079ccd1a92130477671f6fc01ad16f26f723f26f8a57ccaed74ee1b190bed1f479d9727d2d0f9b005a6e456a35d4fb0daab1268a1b0db10836d9826a528ca76567805',
      '90cf1df3b703cce59e2a35b925d411164068269d7b2d29f3301c03dd757876ff66b71dda49d2de59d03450451af026798e8f81cd2e333de5cdf4f3e140fdd8ae'],
    ['4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb', '3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c', '72',
      'f3141cd382dc42909d19ec5110469e4feae18300e94f304590abdced48aed5933bf0864a62558b3ed7f2fea45c92a465301b3bbf5e3e54ddf2d935be3b67926da3ef39226bbc355bdc9850112c8f4b02',
      'eb4440665d3891d668e7e0fcaf587f1b4bd7fbfe99d0eb2211ccec90496310eb5e33821bc613efb94db5e5b54c70a848a0bef4553a41befc57663b56373a5031'],
    ['c5aa8df43f9f837bedb7442f31dcb7b166d38535076f094b85ce3a2e0b4458f7', 'fc51cd8e6218a1a38da47ed00230f0580816ed13ba3303ac5deb911548908025', 'af82',
      '9bc0f79119cc5604bf02d23b4caede71393cedfbb191434dd016d30177ccbf8096bb474e53895c362d8628ee9f9ea3c0e52c7a5c691b6c18c9979866568add7a2d41b00b05081ed0f58ee5e31b3a970e',
      '645427e5d00c62a23fb703732fa5d892940935942101e456ecca7bb217c61c452118fec1219202a0edcf038bb6373241578be7217ba85a2687f7a0310b2df19f'],
  ] as const;

  it.each(vectors)('matches the RFC vectors (%#)', (sk, pk, alpha, pi, beta) => {
    const r = vrfProve(sk, hexToBytes(alpha));
    expect(r.proof).toBe(pi);
    expect(r.output).toBe(beta);
    expect(vrfVerify(pk, hexToBytes(alpha), pi)).toBe(beta);
  });

  it('rejects wrong inputs, keys and corrupted proofs', () => {
    const k = generateKeyPair(), other = generateKeyPair();
    const { proof } = vrfProve(k.secretKey, 'epoch-1');
    expect(vrfVerify(k.publicKey, 'epoch-2', proof)).toBeNull();
    expect(vrfVerify(other.publicKey, 'epoch-1', proof)).toBeNull();
    // Flip one bit of c (a byte that can be any value), so the proof is always really corrupted.
    const flipByte = (hex: string, at: number) => hex.slice(0, at * 2) + (parseInt(hex.slice(at * 2, at * 2 + 2), 16) ^ 1).toString(16).padStart(2, '0') + hex.slice(at * 2 + 2);
    expect(vrfVerify(k.publicKey, 'epoch-1', flipByte(proof, 40))).toBeNull();
    expect(vrfVerify(k.publicKey, 'epoch-1', flipByte(proof, 70))).toBeNull(); // and one bit of s
    expect(vrfVerify(k.publicKey, 'epoch-1', 'xyz')).toBeNull();
  });
});

describe('InputLedger', () => {
  it('accepts valid actions and rejects replays and forgeries', () => {
    const k = generateKeyPair();
    const ledger = new InputLedger();
    const a = signInput(k.secretKey, k.publicKey, 0, 100, { move: 2 });
    expect(ledger.accept(a, 100)).toBeNull();
    expect(ledger.accept(a, 100)).toBe('replayed');
    const forged = { ...signInput(k.secretKey, k.publicKey, 1, 100, { move: 2 }), input: { drop: 'sword' } };
    expect(ledger.accept(forged, 100)).toBe('bad_signature');
    expect(ledger.accept(signInput(k.secretKey, k.publicKey, 2, 10, {}), 100)).toBe('too_old');
  });
});

describe('beacon', () => {
  it('reveals verifiable, unpredictable values', () => {
    const b = HashChainBeacon.create(50, 'secret');
    const v = new BeaconVerifier(b.commitment);
    expect(v.accept(1, b.reveal(1))).toBe(true);
    expect(v.accept(5, b.reveal(5))).toBe(true); // skipped epochs
    expect(v.accept(6, 'f'.repeat(64))).toBe(false);
    expect(v.accept(7, 'not-hex')).toBe(false);
  });
});

describe('checkpoints and Merkle', () => {
  it('chains and detects tampering with the past', () => {
    const c = new CheckpointChain(3);
    c.append(10, { a: 1 }, []);
    c.append(20, { a: 2 }, [{ x: 1 }]);
    c.append(30, { a: 3 }, []);
    expect(CheckpointChain.verify(c.items)).toBe(true);
    const tampered = structuredClone(c.items);
    tampered[1]!.state = hashValue({ a: 999 });
    expect(CheckpointChain.verify(tampered)).toBe(false);
  });

  it('proves single leaves for any tree size', () => {
    for (const n of [1, 2, 3, 5, 8, 13]) {
      const values = Array.from({ length: n }, (_, i) => ({ id: i, hp: i * 3 }));
      const tree = new MerkleTree(values);
      for (let i = 0; i < n; i++) expect(verifyMerkleProof(tree.root, values[i], tree.proof(i))).toBe(true);
      expect(verifyMerkleProof(tree.root, { id: 0, hp: 999 }, tree.proof(0))).toBe(false);
    }
  });

  it('builds entity leaves from an ECS snapshot', () => {
    const Hp = defineComponent('hp', { hp: 10 });
    const Pos = defineComponent('pos', { x: 0 });
    const w = new World();
    const a = w.spawn(), b = w.spawn();
    w.add(a, Hp);
    w.add(b, Pos, { x: 4 });
    w.add(b, Hp, { hp: 3 });
    const leaves = snapshotLeaves(w.snapshot());
    expect(leaves[2]).toEqual([b, { hp: { hp: 3 }, pos: { x: 4 } }]);
    const tree = new MerkleTree(leaves);
    expect(tree.root).toBe(snapshotMerkleRoot(w.snapshot()));
    expect(verifyMerkleProof(tree.root, leaves[2], tree.proof(2))).toBe(true);
  });
});

describe('tribunals', () => {
  const nodes = Array.from({ length: 8 }, (_, i) => ({ ...generateKeyPair(), account: `acc${i}` }));
  const candidates = nodes.map((n, i) => ({ id: n.publicKey, weight: 10 + i, region: i < 5 ? 'eu' : 'us', account: n.account }));

  it('public sortition is reproducible, regional and respects exclusions', () => {
    const a = selectTribunal('beacon1', 7, candidates, { region: 'eu', excludeAccounts: ['acc0'] });
    const b = selectTribunal('beacon1', 7, [...candidates].reverse(), { region: 'eu', excludeAccounts: ['acc0'] });
    expect(a.map((c) => c.id)).toEqual(b.map((c) => c.id));
    expect(a).toHaveLength(3);
    expect(a.every((c) => c.region === 'eu' && c.account !== 'acc0')).toBe(true);
  });

  it('private VRF sortition: verifiable tickets, lowest scores win', () => {
    const weightOf = (id: string) => candidates.find((c) => c.id === id)?.weight ?? 0;
    const tickets = nodes.map((n) => sortitionTicket(n.secretKey, n.publicKey, 'beacon9', 4, 1, weightOf(n.publicKey)));
    expect(tickets.every((t) => verifyTicket(t, 'beacon9', weightOf))).toBe(true);
    // A node lying about its weight or score is rejected.
    expect(verifyTicket({ ...tickets[0]!, weight: 999 }, 'beacon9', weightOf)).toBe(false);
    expect(verifyTicket({ ...tickets[0]!, score: '1' }, 'beacon9', weightOf)).toBe(false);
    const winners = resolveSortition([...tickets, { ...tickets[1]!, score: '0' }], 'beacon9', 3, weightOf);
    expect(winners).toHaveLength(3);
    const sorted = tickets.slice().sort((x, y) => (BigInt(x.score) < BigInt(y.score) ? -1 : 1)).slice(0, 3);
    expect(winners.map((w) => w.node)).toEqual(sorted.map((t) => t.node));
  });

  it('majority wins and the cheater is flagged', () => {
    const [h1, h2, cheat] = nodes;
    const members = [h1!, h2!, cheat!].map((n) => n.publicKey);
    const honest = { sector: 1, tick: 50, state: hashValue({ gold: 10 }), inputs: hashValue([]), prev: '' };
    const lie = { ...honest, state: hashValue({ gold: 99999 }) };
    const v = tallyVotes(members, [
      signCheckpoint(h1!.secretKey, h1!.publicKey, honest),
      signCheckpoint(h2!.secretKey, h2!.publicKey, honest),
      signCheckpoint(cheat!.secretKey, cheat!.publicKey, lie),
    ]);
    expect(v.agreed).toBe(true);
    expect(v.dissenters).toEqual([cheat!.publicKey]);
  });

  it('latency weighting and shadow membership', () => {
    expect(latencyWeight(100, 40)).toBe(100);
    expect(latencyWeight(100, 120)).toBe(50);
    expect(latencyWeight(1, 5000)).toBe(1);
    let n = 0;
    for (let s = 0; s < 2000; s++) if (shadowMembership('b', s, 1000)) n++;
    expect(n / 2000).toBeGreaterThan(0.08);
    expect(n / 2000).toBeLessThan(0.12);
  });
});

describe('receipts', () => {
  const ks = [generateKeyPair(), generateKeyPair(), generateKeyPair()];
  const members = ks.map((k) => k.publicKey);
  const r: Receipt = { kind: 'loot', player: 'p1', data: { item: 'legendary_sword' }, sector: 1, tick: 9, checkpoint: 'x', value: 5000 };

  it('needs a quorum and holds valuable receipts for audit', () => {
    const sigs = ks.map((k) => signReceipt(k.secretKey, k.publicKey, r));
    expect(evaluateReceipt(r, sigs.slice(0, 1), members).status).toBe('rejected');
    expect(evaluateReceipt(r, sigs.slice(0, 2), members).status).toBe('final');
    expect(evaluateReceipt(r, sigs, members, { auditAboveValue: 1000 }).status).toBe('pending_audit');
    const outsider = generateKeyPair();
    expect(evaluateReceipt(r, [sigs[0]!, signReceipt(outsider.secretKey, outsider.publicKey, r)], members).status).toBe('rejected');
  });
});

describe('audits and disputes', () => {
  const Gold = defineComponent('gold', { amount: 0 });
  type In = { e: number; add: number };

  class Sim implements ReplayableSim<WorldSnapshot, In> {
    w = new World().register(Gold);
    constructor(private cheatAt = -1) {}
    restore(s: WorldSnapshot) { this.w.restore(s); }
    applyInputs(list: readonly In[]) { for (const i of list) this.w.require(i.e, Gold).amount += Math.min(i.add, 5); }
    step() {
      for (const [, g] of this.w.query(Gold)) g.amount += this.w.rng.int(0, 2);
      if (this.w.tick === this.cheatAt) this.w.require(1, Gold).amount += 1000;
      this.w.step();
    }
    snapshot() { return this.w.snapshot(); }
  }

  const start = (() => {
    const s = new Sim();
    s.w.add(s.w.spawn(), Gold);
    return s.snapshot();
  })();
  const inputs: In[][] = Array.from({ length: 64 }, (_, t) => (t % 3 ? [] : [{ e: 1, add: t }]));
  const truth = runAudit(new Sim(), { id: 't', start, inputs, claimed: '' });
  const auditor = generateKeyPair();

  it('confirms honest results and flags false ones', () => {
    const honest: AuditTask = { id: 'a1', start, inputs, claimed: truth };
    const fake: AuditTask = { id: 'a2', start, inputs, claimed: hashValue({ cheat: true }) };
    for (const [task, expected] of [[honest, 'confirmed'], [fake, 'disputed']] as const) {
      const computed = runAudit(new Sim(), task as AuditTask<WorldSnapshot, In>);
      expect(judgeAudit(task, answerAudit(auditor.secretKey, auditor.publicKey, task.id, computed))).toBe(expected);
    }
  });

  it('catches a lazy auditor with a canary task', () => {
    const canary: AuditTask = { id: 'c1', start, inputs, claimed: hashValue('bait') };
    const lazy = answerAudit(auditor.secretKey, auditor.publicKey, 'c1', canary.claimed!);
    expect(judgeAudit(canary, lazy, truth)).toBe('auditor_failed_canary');
  });

  it('bisection finds the exact divergent tick in log2(n) rounds and arbitration names the cheater', async () => {
    // Record per-tick hashes and snapshots for an honest and a cheating replica.
    const record = (sim: Sim) => {
      sim.restore(start);
      const hashes = [hashValue(sim.snapshot())], snaps = [sim.snapshot()];
      for (const tick of inputs) {
        sim.applyInputs(tick);
        sim.step();
        hashes.push(hashValue(sim.snapshot()));
        snaps.push(sim.snapshot());
      }
      return { hashes, snaps };
    };
    const honest = record(new Sim());
    const cheater = record(new Sim(37));
    const party = (h: string[]) => ({ hashAt: (t: number) => h[t]! });
    const { tick, rounds } = await findDivergence(0, 64, party(honest.hashes), party(cheater.hashes));
    expect(tick).toBe(38); // state after tick index 37
    expect(rounds).toBeLessThanOrEqual(6);
    const verdict = arbitrateStep(new Sim(), cheater.snaps[tick - 1]!, honest.hashes[tick - 1]!, inputs[tick - 1]!, {
      a: honest.hashes[tick]!, b: cheater.hashes[tick]!,
    });
    expect(verdict).toBe('a');
    expect(arbitrateStep(new Sim(), { ...start, tick: 999 }, honest.hashes[0]!, [], { a: '', b: '' })).toBe('bad_snapshot');
  });

  it('verifiable sampling and evasion probability', () => {
    expect(shouldAudit('b', 'chunk1', 500)).toBe(shouldAudit('b', 'chunk1', 500));
    expect(shouldAudit('b', 'chunk1', 0, 10_000, 1000)).toBe(true);
    let n = 0;
    for (let i = 0; i < 4000; i++) if (shouldAudit('b', `c${i}`, 500)) n++;
    expect(n / 4000).toBeGreaterThan(0.04);
    expect(n / 4000).toBeLessThan(0.06);
    expect(evasionProbability(100, 500)).toBeCloseTo(0.0059, 3);
  });
});

describe('bonds and reputation', () => {
  it('locks, releases and slashes stake', () => {
    const b = new BondLedger();
    b.deposit('n', 1000);
    expect(b.lock('n', 1200)).toBe(false);
    expect(b.lock('n', 300, 'sector-1')).toBe(true);
    expect(b.slash('n', 500, 'caught')).toBe(300);
    expect(b.staked('n')).toBe(0);
    expect(b.available('n')).toBe(700);
    expect(() => b.deposit('n', -5)).toThrow();
    expect(b.history.map((e) => e.kind)).toEqual(['deposit', 'lock', 'slash']);
  });
  it('punishes caught nodes and bars them from hosting', () => {
    const book = new ReputationBook();
    for (let i = 0; i < 150; i++) book.record('n', 'agree');
    expect(book.canHost('n')).toBe(true);
    book.record('n', 'caught');
    expect(book.canHost('n')).toBe(false);
    expect(book.weight('n')).toBe(0);
  });
});

describe('rankHosts', () => {
  it('orders host candidates by the RTT others measured, ignoring thin or forged evidence', async () => {
    const { rankHosts } = await import('@mesh2play/trust');
    expect(rankHosts({ ana: [30, 42, 28], bob: [90, 110, 95], cai: [45, 50, 39] })).toEqual(['ana', 'cai', 'bob']);
    expect(rankHosts({ liar: [1, 1], ok: [40, 41, 42] })).toEqual(['ok', 'liar']); // two samples are not enough
    expect(rankHosts({ b: [10, 10, 10], a: [10, 10, 10] })).toEqual(['a', 'b']);
  });
});

describe('measuredRtt', () => {
  it('uses the median of what others measured and refuses thin evidence', async () => {
    const { measuredRtt, latencyWeight, selectTribunal } = await import('@mesh2play/trust');
    expect(measuredRtt([1, 200, 210])).toBe(200); // one colluder claiming 1 ms changes nothing
    expect(measuredRtt([50, 60])).toBe(Infinity);
    expect(measuredRtt([40, 60, 80, 100])).toBe(70);
    expect(measuredRtt([NaN, -5, 30, 40, 50])).toBe(40);
    // a node that is really far loses most of its seats even if it would like to look close
    const cand = (liar: number) => [
      ...Array.from({ length: 20 }, (_, i) => ({ id: `n${i}`, weight: latencyWeight(100, measuredRtt([40 + i * 10, 45 + i * 10, 50 + i * 10])) })),
      { id: 'far', weight: latencyWeight(100, measuredRtt([1, liar, liar])) },
    ];
    let seats = 0;
    for (let s = 0; s < 500; s++) if (selectTribunal(`b${s}`, 1, cand(300), { size: 3 }).some((c) => c.id === 'far')) seats++;
    expect(seats / 500).toBeLessThan(0.1);
  });
});

describe('audits that cannot be faked', () => {
  it('a blind task hides the claim, so echoing is impossible and lazy answers are caught', async () => {
    const { blindAuditTask, runAudit, answerAudit, judgeAudit, generateKeyPair, hashValue } = await import('@mesh2play/trust');
    const sim = { s: 0, restore(v: number) { this.s = v; }, applyInputs(i: readonly number[]) { this.s += i.reduce((a, b) => a + b, 0); }, step() { this.s *= 2; }, snapshot() { return this.s; } };
    const full = { id: 't1', start: 1, inputs: [[1], [2, 3]], claimed: hashValue(((1 + 1) * 2 + 5) * 2) };
    const blind = blindAuditTask(full);
    expect('claimed' in blind).toBe(false);
    const k = generateKeyPair();
    expect(judgeAudit(full, answerAudit(k.secretKey, k.publicKey, 't1', runAudit(sim, blind)))).toBe('confirmed');
    expect(judgeAudit(full, answerAudit(k.secretKey, k.publicKey, 't1', hashValue('guess')))).toBe('disputed');
    expect(() => judgeAudit(blind, answerAudit(k.secretKey, k.publicKey, 't1', 'x'))).toThrow(/claimed/);
  });

  it('commit-reveal: an answer cannot be copied before the reveal, nor changed after the commit', async () => {
    const { commitAudit, verifyReveal, generateKeyPair } = await import('@mesh2play/trust');
    const k = generateKeyPair(), thief = generateKeyPair();
    const salt = 'ab'.repeat(16);
    const { commit, reveal } = commitAudit(k.secretKey, k.publicKey, 'task', 'h1', salt);
    expect(commit).not.toContain('h1');
    expect(verifyReveal(commit, reveal)).toBe(true);
    expect(verifyReveal(commit, { ...reveal, computed: 'h2' })).toBe(false); // changed after committing
    const copy = commitAudit(thief.secretKey, thief.publicKey, 'task', 'h1', salt); // copying needs the answer: only possible after reveal
    expect(verifyReveal(commit, copy.reveal)).toBe(false); // and someone else's commitment never matches
    expect(() => commitAudit(k.secretKey, k.publicKey, 'task', 'h1', 'short')).toThrow();
  });
});

describe('review: AttemptChain never stores what it cannot hash', () => {
  it('refuses NaN ticks and unhashable actions and stays loadable', async () => {
    const { AttemptChain } = await import('../src');
    const c = new AttemptChain('start:x');
    c.append(1, { hit: 3 });
    expect(() => c.append(Number.NaN, {})).toThrow();
    expect(() => c.append(2, { dmg: Number.NaN })).toThrow();
    c.append(2, { hit: 4 });
    expect(AttemptChain.fromJSON(c.toJSON()).head).toBe(c.head);
    expect(c.length).toBe(2);
  });
});

describe('receipt quorum', () => {
  it('never accepts a receipt without a valid signature, whatever the policy says', () => {
    const r: Receipt = { kind: 'gold', player: 'p', data: {}, sector: 1, tick: 1, checkpoint: 'c', value: 1 };
    expect(evaluateReceipt(r, [], ['a', 'b'], { quorum: 0 }).status).toBe('rejected');
    expect(evaluateReceipt(r, [], [], {}).status).toBe('rejected');
    expect(evaluateBatch([r], [], ['a'], { quorum: -3 }).statuses).toEqual(['rejected']);
  });
});

describe('BondLedger totals', () => {
  it('refuses a deposit that would take a bond past 2^53 − 1 (it would be rounded)', async () => {
    const { BondLedger } = await import('../src/bonds');
    const b = new BondLedger();
    b.deposit('n', Number.MAX_SAFE_INTEGER - 1);
    expect(() => b.deposit('n', 5)).toThrow(RangeError);
    expect(b.available('n')).toBe(Number.MAX_SAFE_INTEGER - 1);
  });
});

describe('selectTribunal seats', () => {
  it('gives one seat per node and per account', async () => {
    const { selectTribunal } = await import('../src/tribunal');
    const cands = [
      { id: 'a1', weight: 100, account: 'A' }, { id: 'a2', weight: 100, account: 'A' }, { id: 'a3', weight: 100, account: 'A' },
      { id: 'b', weight: 1, account: 'B' }, { id: 'b', weight: 1, account: 'B' }, { id: 'c', weight: 1, account: 'C' },
    ];
    for (let s = 0; s < 30; s++) {
      const t = selectTribunal(`beacon-${s}`, s, cands, { size: 3 });
      expect(new Set(t.map((x) => x.id)).size).toBe(t.length);
      expect(new Set(t.map((x) => x.account)).size).toBe(t.length);
    }
  });
});

describe('review: hostile values from the network', () => {
  it('a beacon value claimed far ahead is refused at once instead of hashed for hours', () => {
    const b = HashChainBeacon.create(10);
    const v = new BeaconVerifier(b.commitment);
    const t = Date.now();
    expect(v.accept(1e12, b.reveal(3))).toBe(false); // used to hash 10^12 times
    expect(v.accept(Number.NaN, b.reveal(3))).toBe(false);
    expect(Date.now() - t).toBeLessThan(200);
    expect(v.accept(3, b.reveal(3))).toBe(true);
    const near = new BeaconVerifier(b.commitment, 2);
    expect(near.accept(3, b.reveal(3))).toBe(false); // past its gap
  });

  it('an input whose sequence or tick is not a whole number is malformed, and does not spoil the next ones', () => {
    const k = generateKeyPair();
    const ledger = new InputLedger();
    expect(ledger.accept(signInput(k.secretKey, k.publicKey, 'x' as never, 5, {}), 5)).toBe('malformed');
    expect(ledger.accept(signInput(k.secretKey, k.publicKey, 0, 5, {}), 5)).toBeNull();
    expect(ledger.last(k.publicKey)).toBe(0);
  });

  it('a tribunal member listed twice does not raise the majority needed', () => {
    const [a, b] = [generateKeyPair(), generateKeyPair()];
    const cp = { sector: 1, tick: 1, state: 's', inputs: 'i', prev: '' };
    const v = tallyVotes([a.publicKey, a.publicKey, a.publicKey, b.publicKey], [signCheckpoint(a.secretKey, a.publicKey, cp), signCheckpoint(b.secretKey, b.publicKey, cp)]);
    expect(v.agreed).toBe(true);
  });
});
