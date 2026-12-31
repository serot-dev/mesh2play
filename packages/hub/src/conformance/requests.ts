// Mesh2Play — developed by Serot.Dev — MIT License
/** Hostile bodies. */
import { signBatch, type Receipt } from '@mesh2play/proof';
import { assert, type Kit } from './kit';

export async function requestsChecks({ check, uniq, user, judge }: Kit): Promise<void> {
  await check('hostile JSON: __proto__ keys, deep nesting, exotic numbers', async () => {
    const a = await user();
    const send = async (body: string) => {
      const res = await (a.c as unknown as { f: typeof fetch }).f(`${(a.c as unknown as { url: string }).url}/v1/save`, { method: 'PUT', headers: { 'content-type': 'application/json', authorization: `Bearer ${a.c.token}` }, body });
      return res.status;
    };
    assert((await send('{"version":0,"data":{"__proto__":{"x":1}}}')) === 400, '__proto__ key refused');
    assert((await send(`{"version":0,"data":${'['.repeat(31)}${']'.repeat(31)}}`)) === 400, '32 levels refused');
    assert((await send(`{"version":0,"data":${'['.repeat(30)}${']'.repeat(30)}}`)) === 200, '31 levels accepted');
    // Numbers and text must hash the same in every implementation, or signatures fail.
    const j = [await judge(), await judge(), await judge()];
    const r: Receipt = { kind: 'grant', player: a.id, data: { items: [{ uid: `num.${uniq()}`, kind: 'weapon.sword', attrs: { tiny: 1e-7, small: 0.000001, neg: -1.5e-300, big: 123456789.125, text: 'é😀\u2028\u202e', ctl: '\u0001' } }] }, sector: 1, tick: 1, checkpoint: 'c', value: 1 };
    const res = await j[0]!.c.submitBatch({ receipts: [r], members: j.map((x) => x.k.publicKey), signatures: j.map((x) => signBatch(x.k.secretKey, x.k.publicKey, [r])) });
    assert(res.results[0]!.status === 'final', `exotic numbers verify (${res.results[0]!.status})`);
  });
}
