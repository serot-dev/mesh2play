// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { AttemptChain, DrandVerifier, sealedRng } from '@mesh2play/trust';

// Real round of the League of Entropy quicknet chain (api.drand.sh).
const ROUND_1000 = {
  round: 1000,
  randomness: 'fe290beca10872ef2fb164d2aa4442de4566183ec51c56ff3cd603d930e54fdd',
  signature: 'b44679b9a59af2ec876b1a6b1ad52ea9b1615fc3982b19576350f93447cb1125e342b73a8dd2bacbe47e4b6b63ed5e39',
};

describe('DrandVerifier', () => {
  const v = new DrandVerifier();
  it('verifies a real quicknet round', () => {
    expect(v.verify(ROUND_1000)).toBe(ROUND_1000.randomness);
  });
  it('rejects forged rounds', () => {
    const w = new DrandVerifier();
    expect(w.verify({ ...ROUND_1000, round: 1001 })).toBeNull();
    expect(w.verify({ ...ROUND_1000, randomness: '00'.repeat(32) })).toBeNull();
    expect(w.verify({ ...ROUND_1000, signature: ROUND_1000.signature.replace(/^b4/, 'b5') })).toBeNull();
    expect(v.verify({ ...ROUND_1000, randomness: 'ff'.repeat(32) })).toBeNull(); // cached path too
  });
  it('maps time to rounds', () => {
    expect(v.roundAt(v.timeOf(1000))).toBe(1000);
    expect(v.roundAt(v.timeOf(1000) + 2999)).toBe(1000);
  });
});

describe('sealed loot and attempt chains', () => {
  it('sealed seeds give the same drop every time', () => {
    const seed = 'ab'.repeat(32);
    expect(sealedRng(seed).int(1, 1e6)).toBe(sealedRng(seed).int(1, 1e6));
    expect(sealedRng(seed, 'x').int(1, 1e6)).not.toBe(sealedRng(seed, 'y').int(1, 1e6));
    expect(() => sealedRng('nope')).toThrow();
  });

  it('chains actions and detects tampering', () => {
    const c = new AttemptChain('cp-1');
    c.append(1, { move: 'n' });
    c.append(5, { attack: 7 }, 'state-hash');
    const log = c.toJSON();
    expect(AttemptChain.verify(log, c.head)).toBe(true);
    const tampered = structuredClone(log);
    (tampered.entries[0]!.action as { move: string }).move = 's';
    expect(AttemptChain.verify(tampered, c.head)).toBe(false);
    expect(() => c.append(2, {})).toThrow();
    // Replaying from the same checkpoint with different choices gives a different head.
    const replay = new AttemptChain('cp-1');
    replay.append(1, { move: 'e' });
    expect(replay.head).not.toBe(c.head);
  });
});
