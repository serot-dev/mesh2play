// Mesh2Play — developed by Serot.Dev — MIT License
// Inside the Mesh2Play repository the game uses the library's source directly, so a change in a
// package shows up at once; downloaded on its own, it uses the packages from npm.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const packages = fileURLToPath(new URL('../../packages', import.meta.url));
const inRepo = existsSync(`${packages}/core/src/index.ts`);
const names = [
  'core',
  'ecs',
  'world',
  'rules',
  'sync',
  'net',
  'trust',
  'auth',
  'hub',
  'mesh',
  'client',
  'sdk',
];

export default defineConfig({
  resolve: {
    alias: inRepo
      ? names.map((n) => ({
          find: new RegExp(`^@mesh2play/${n}$`),
          replacement: `${packages}/${n}/src/index.ts`,
        }))
      : [],
  },
  // `host`: reachable from phones and other computers on your network. `/v1` goes to the hub of
  // `npm run hub`, so the page and the hub share one address; `xfwd` passes on each player's address
  // so the hub limits every player on its own, not everyone together as the proxy.
  server: { port: 5173, host: true, proxy: { '/v1': { target: 'http://127.0.0.1:8080', xfwd: true } } },
});
