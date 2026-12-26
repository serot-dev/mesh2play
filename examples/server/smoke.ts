// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Smoke test for the minimal server: signs up, connects over WebSocket with
 * the cookie, walks west and checks that its own position comes back.
 *
 * Run with the server started: npx tsx examples/server/smoke.ts
 */
import WebSocket from 'ws';
import { msgpackCodec } from '@mesh2play/weave/msgpack';
import { ReplicaStore, type DeltaPacket } from '@mesh2play/verified';

const base = process.env.URL ?? 'http://localhost:3000';
const codec = msgpackCodec();

const res = await fetch(`${base}/register`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: `bot${Date.now()}@test.com`, password: 'a-safe-password' }),
});
const cookie = res.headers.get('set-cookie')!.split(';')[0]!;

const ws = new WebSocket(`${base.replace('http', 'ws')}/ws`, { headers: { cookie } });
const mirror = new ReplicaStore();
let me = 0;
const xs: number[] = [];
ws.on('message', (data) => {
  const msg = codec.decode(data as Buffer) as { t: string; you?: number } & DeltaPacket;
  if (msg.t === 'welcome') {
    me = msg.you!;
    ws.send(codec.encode({ t: 'input', dir: 6 })); // walk west
  }
  if (msg.t === 'delta') {
    mirror.apply(msg);
    const x = mirror.entities.get(me)?.x;
    if (typeof x === 'number') xs.push(x);
  }
});
await new Promise((r) => setTimeout(r, 2000));
ws.close();
console.log(`Position updates: ${xs.length}; x went from ${xs[0]} to ${xs.at(-1)}`);
process.exit(xs.length > 1 && xs.at(-1)! < xs[0]! ? 0 : 1);
