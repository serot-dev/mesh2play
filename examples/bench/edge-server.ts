// Mesh2Play — developed by Serot.Dev — MIT License
/** The edge hub of `edge-load.ts`, on a hub of its own: every 5 s it writes what it takes. */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createHub, toNodeHandler } from '@mesh2play/hub/server';
import { edgeKey, createEdge } from '@mesh2play/edge';

const secret = 'the secret of the edge hub of the benchmark';
const hub = createHub({ secret: 'h'.repeat(40), edges: [{ url: 'http://127.0.0.1', key: edgeKey(secret) }] });
const http = createServer(toNodeHandler(hub.fetch));
await new Promise<void>((r) => http.listen(0, '127.0.0.1', r));
const edge = await createEdge({ hub: `http://127.0.0.1:${(http.address() as AddressInfo).port}`, app: { id: 'bench' }, secret, port: 38_788, maxPerAddress: 1e6, maxLinks: 1e6, log: () => {} });
while (!edge.stats().hub) await new Promise((r) => setTimeout(r, 20));
process.stdout.write(JSON.stringify({ port: edge.port, key: edge.key }));
let was = process.cpuUsage(), at = performance.now();
setInterval(() => {
  const used = process.cpuUsage(was), t = performance.now();
  process.stdout.write(JSON.stringify({ cpu: Math.round((used.user + used.system) / 10 / (t - at)), mb: Math.round(process.memoryUsage().rss / 1e6) }));
  [was, at] = [process.cpuUsage(), t];
}, 5000);
