// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { ReceiptBatcher, generateKeyPair, signBatch } from '../src';

describe('ReceiptBatcher', () => {
  it('aggregates receipts and reaches quorum', async () => {
    const keys = [generateKeyPair(), generateKeyPair(), generateKeyPair()];
    const mk = () => new ReceiptBatcher({ members: keys.map((k) => k.publicKey), maxSize: 3, maxWaitMs: 1000 });
    const batchers = [mk(), mk(), mk()];
    const r = (i: number) => ({ kind: 'xp', player: 'p', data: { xp: i }, sector: 1, tick: i, checkpoint: 'c', value: 1 });
    for (const b of batchers) for (let i = 0; i < 2; i++) b.add(r(i), 0);
    expect(batchers[0]!.seal(500)).toBeNull();
    const sealed = batchers.map((b) => b.seal(1000)!);
    expect(new Set(sealed.map((s) => s.header.root)).size).toBe(1); // same receipts → same root
    const root = sealed[0]!.header.root;
    const sig0 = signBatch(keys[0]!.secretKey, keys[0]!.publicKey, sealed[0]!.receipts);
    const sig1 = signBatch(keys[1]!.secretKey, keys[1]!.publicKey, sealed[0]!.receipts);
    expect(batchers[0]!.addSignature(root, sig0)).toBeNull();
    expect(batchers[0]!.addSignature(root, { ...sig1, sig: sig0.sig })).toBeNull(); // forged
    const ready = batchers[0]!.addSignature(root, sig1)!;
    expect(ready.signatures).toHaveLength(2);
    expect(ready.receipts).toHaveLength(2);
  });
});
