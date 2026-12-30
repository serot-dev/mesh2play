// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * A regional edge hub: signalling only, no database, close to the players.
 * Shares HUB_SECRET with the anchor hub (PHP or TypeScript), which issues the
 * edge tickets. Run one or more per region and pick them with `pickEdge`.
 *
 * Run: HUB_SECRET=... HOME_URL=https://api.mygame.com PORT=8081 ORIGINS=https://mygame.com npx tsx examples/server/edge-hub.ts
 * With HOME_URL, bans and erased accounts stop working here within ~10 s.
 */
import { createServer } from 'node:http';
import { createHub, toNodeHandler } from '@mesh2play/hub/server';

const secret = process.env.HUB_SECRET;
if (!secret || secret.length < 32) throw new Error('Set HUB_SECRET (same value as the anchor hub, ≥ 32 chars)');
const hub = createHub({
  secret,
  edgeOnly: true,
  homeUrl: process.env.HOME_URL, // pulls revocations (bans, erasures) from the anchor hub
  allowedOrigins: (process.env.ORIGINS ?? '').split(',').filter(Boolean),
  ratePerMinute: Number(process.env.RATE ?? 600),
});
const port = Number(process.env.PORT ?? 8081);
const server = createServer(toNodeHandler(hub.fetch));
server.requestTimeout = 30_000; // a whole request in 30 s (slow clients cannot hold memory for 5 min)
server.headersTimeout = 10_000;
server.listen(port, () => console.log(`edge hub on :${port}`));
