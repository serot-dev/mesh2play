// Mesh2Play — developed by Serot.Dev — MIT License
// Inside the Mesh2Play repository the game uses the library's source directly, so a change in a
// package shows up at once; downloaded on its own, it uses the packages from npm.
//
// `npm run build` writes the game to `dist/`: plain files that work from any address and any folder
// (GitHub Pages, any static hosting, or `npm start`, which serves them with the hub). PLATFORMER_HUB
// (an https address) is the hub the built game plays on; without it the game looks for a hub on its
// own address, or the one a link names with ?hub=.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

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
  'verified',
  'client',
  'sdk',
];

const hub = process.env.PLATFORMER_HUB ?? '';
if (hub && !/^https:\/\/[^\s"<>]+$/.test(hub))
  throw new Error(`PLATFORMER_HUB must be an https address: ${hub}`);

/** Writes the hub the game was built for into the page (`<meta name="m2p-hub">`). */
const builtHub = (): Plugin => ({
  name: 'platformer-hub',
  apply: 'build',
  transformIndexHtml: (html) =>
    hub ? html.replace('</head>', `  <meta name="m2p-hub" content="${hub}" />\n  </head>`) : html,
});

export default defineConfig({
  // Relative paths: the built game works in any folder (https://you.github.io/your-repo/ included).
  base: './',
  plugins: [builtHub()],
  resolve: {
    alias: inRepo
      ? [
          ...names.map((n) => ({
            find: new RegExp(`^@mesh2play/${n}$`),
            replacement: `${packages}/${n}/src/index.ts`,
          })),
          { find: '@mesh2play/hub/server', replacement: `${packages}/hub/src/server.ts` },
          { find: /^mesh2play$/, replacement: `${packages}/mesh2play/src/index.ts` },
        ]
      : [],
  },
  // `host`: reachable from phones and other computers on your network. `/v1` goes to the hub of
  // `npm run hub`, so the page and the hub share one address; `xfwd` passes on each player's address
  // so the hub limits every player on its own, not everyone together as the proxy.
  server: { port: 5173, host: true, proxy: { '/v1': { target: 'http://127.0.0.1:8080', xfwd: true } } },
});
