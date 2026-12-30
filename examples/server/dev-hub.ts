// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Node hub with its state saved to a file: every 10 s and on shutdown, and
 * loaded on start. Fine for development and small games; for large ones use
 * the PHP hub (hub-php/) with MariaDB or PostgreSQL.
 *
 * Run: npm run hub:dev   (PORT=8080, DATA_FILE=./hub-state.json, ORIGINS=http://localhost:5173 by default)
 */
import { createServer } from 'node:http';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createHub, toNodeHandler } from '@mesh2play/hub/server';

const file = process.env.DATA_FILE ?? './hub-state.json';
const hub = createHub({
  secret: process.env.HUB_SECRET ?? 'dev-only-secret-change-me-0123456789abcdef',
  adminToken: process.env.ADMIN_TOKEN ?? 'dev-admin-token',
  allowedOrigins: (process.env.ORIGINS ?? 'http://localhost:5173,http://localhost:3000').split(','),
  worlds: [{ id: 'global', name: 'Global', region: 'global' }, { id: 'eu1', name: 'Europe 1', region: 'eu' }],
  restore: existsSync(file) ? readFileSync(file, 'utf8') : undefined,
  bcryptCost: Number(process.env.BCRYPT_COST ?? 12),
  ratePerMinute: Number(process.env.RATE ?? 120), // per IP: raise it for load tests from one machine
});

// Atomic save: a crash in the middle never leaves a half-written file.
const save = () => {
  writeFileSync(`${file}.tmp`, hub.snapshot(), { mode: 0o600 }); // holds password hashes: owner-only
  renameSync(`${file}.tmp`, file);
};
const timer = setInterval(() => {
  try {
    save();
  } catch (e) {
    console.error('could not save (it will try again):', e); // a full disk must not stop the hub
  }
}, 10_000);
for (const sig of ['SIGINT', 'SIGTERM'] as const)
  process.on(sig, () => {
    clearInterval(timer);
    save();
    process.exit(0);
  });

const port = Number(process.env.PORT ?? 8080);
const server = createServer(toNodeHandler(hub.fetch));
// A request has 30 s to arrive whole (Node's default is 5 min): a client sending one byte at a time
// (slowloris) would otherwise hold up to 512 KiB of memory per connection for that long.
server.requestTimeout = 30_000;
server.headersTimeout = 10_000;
server.listen(port, () => console.log(`dev hub on http://localhost:${port}/v1/health (state in ${file})`));
