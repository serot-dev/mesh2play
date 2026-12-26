// Mesh2Play — developed by Serot.Dev — MIT License
// Bundles the browser demo into ONE self-contained HTML file (no server needed).
// Run: node examples/browser/build.mjs  → examples/browser/dist/duel.html, and the copy the docs
// publish (docs/public/demos/duel.html), so the playable demo is always built from today's code.
// Also builds one "Run it" page per terminal example (docs/public/demos/<name>.html): the example's
// own code, bundled for the browser, with its output printed on the page.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const pkgs = ['core', 'ecs', 'world', 'rules', 'sync', 'net', 'trust', 'auth', 'hub', 'mesh', 'verified', 'client', 'sdk'];
/** Every package from its source, `mesh2play` (unscoped) too. */
const aliases = () => ({ ...Object.fromEntries(pkgs.map((p) => [`@mesh2play/${p}`, path.join(root, `packages/${p}/src/index.ts`)])), '@mesh2play/hub/server': path.join(root, 'packages/hub/src/server.ts'), mesh2play: path.join(root, 'packages/mesh2play/src/index.ts') });

const result = await build({
  entryPoints: [path.join(here, 'duel.ts')],
  bundle: true,
  format: 'esm',
  minify: true,
  write: false,
  target: 'es2022',
  alias: aliases(),
});
const js = result.outputFiles[0].text.replace(/<\/script/g, '<\\/script');
const html = fs.readFileSync(path.join(here, 'duel.html'), 'utf8').replace('/*BUNDLE*/', () => js);
fs.mkdirSync(path.join(here, 'dist'), { recursive: true });
fs.writeFileSync(path.join(here, 'dist/duel.html'), html);
fs.mkdirSync(path.join(root, 'docs/public/demos'), { recursive: true });
fs.writeFileSync(path.join(root, 'docs/public/demos/duel.html'), html);
console.log(`examples/browser/dist/duel.html and docs/public/demos/duel.html (${(html.length / 1024).toFixed(0)} KiB)`);

const runners = {
  dungeon: { entry: 'dungeon/run.ts', en: { title: 'Dungeon MMO slice', intro: 'Two bots play a dungeon against the authoritative server: movement, combat, loot, skills and delta replication. The bots send intents; the server decides.' }, es: { title: 'Mazmorra MMO', intro: 'Dos bots juegan una mazmorra contra el servidor autoritativo: movimiento, combate, botín, habilidades y replicación por deltas. Los bots envían intenciones; el servidor decide.' } },
  mesh: { entry: 'mesh/run.ts', en: { title: 'Mesh mode: catching a cheater', intro: 'A tribunal drawn in private simulates a sector; one node adds itself 5,000 gold. Checkpoint votes, bisection and an audit catch it, and only the honest result becomes final.' }, es: { title: 'Modo Mesh: pillando a un tramposo', intro: 'Un tribunal sorteado en privado simula un sector; un nodo se suma 5.000 de oro. Las votaciones de checkpoints, la bisección y una auditoría lo pillan, y solo el resultado honrado queda como final.' } },
  whiteboard: { entry: 'whiteboard/run.ts', en: { title: 'Collaborative whiteboard', intro: 'Three users with different latencies draw and erase on a shared board; a late joiner arrives. Every board must end identical.' }, es: { title: 'Pizarra colaborativa', intro: 'Tres usuarios con latencias distintas dibujan y borran en una pizarra compartida; llega uno tarde. Todas las pizarras deben acabar idénticas.' } },
  worldboss: { entry: 'worldboss/browser.ts', en: { title: 'World boss kept by a crowd', intro: '60 players fight one boss in an open world. Each player owns its hero; a committee of the players guarding the lair keeps the boss, and its leader crashes halfway. The frames show the truth next to what three players see.' }, es: { title: 'Jefe de mundo llevado por la multitud', intro: '60 jugadores luchan contra un jefe en un mundo abierto. Cada jugador es dueño de su héroe; un comité de los jugadores que guardan la guarida lleva al jefe, y su líder se cae a mitad. Los fotogramas muestran la verdad junto a lo que ven tres jugadores.' } },
};
const template = fs.readFileSync(path.join(here, 'runner.html'), 'utf8');
for (const [name, r] of Object.entries(runners)) {
  const b = await build({
    entryPoints: [path.join(root, 'examples', r.entry)],
    bundle: true,
    format: 'esm',
    minify: true,
    write: false,
    target: 'es2022',
    platform: 'browser',
    define: { 'process.exit': 'globalThis.__m2pExit' },
    alias: aliases(),
  });
  const code = b.outputFiles[0].text.replace(/<\/script/g, '<\\/script');
  const page = template.replace('/*META*/', () => JSON.stringify({ en: r.en, es: r.es }).replace(/</g, '\\u003c')).replace('/*BUNDLE*/', () => code);
  fs.writeFileSync(path.join(root, `docs/public/demos/${name}.html`), page);
  console.log(`docs/public/demos/${name}.html (${(page.length / 1024).toFixed(0)} KiB)`);
}

// Concept examples (examples/concepts/<name>/main.ts + meta.json): one page each, several players
// side by side, connected through a hub that runs in the page (or a real hub with ?hub=).
const conceptPage = fs.readFileSync(path.join(root, 'examples/concepts/page.html'), 'utf8');
const conceptsDir = path.join(root, 'examples/concepts');
fs.mkdirSync(path.join(root, 'docs/public/demos/concepts'), { recursive: true });
for (const name of fs.readdirSync(conceptsDir).filter((d) => fs.existsSync(path.join(conceptsDir, d, 'main.ts'))).sort()) {
  const b = await build({
    entryPoints: [path.join(conceptsDir, name, 'main.ts')],
    bundle: true,
    format: 'esm',
    minify: true,
    write: false,
    target: 'es2022',
    platform: 'browser',
    alias: aliases(),
  });
  const meta = fs.readFileSync(path.join(conceptsDir, name, 'meta.json'), 'utf8');
  const code = b.outputFiles[0].text.replace(/<\/script/g, '<\\/script');
  const page = conceptPage.replace('/*META*/', () => JSON.stringify(JSON.parse(meta)).replace(/</g, '\\u003c')).replace('/*BUNDLE*/', () => code);
  fs.writeFileSync(path.join(root, `docs/public/demos/concepts/${name}.html`), page);
  console.log(`docs/public/demos/concepts/${name}.html (${(page.length / 1024).toFixed(0)} KiB)`);
}

// Complete projects (projects/<name>): the game as one page. Platform Race: docs/public/demos/platformer.html
// (one player per screen on the hub of its address or of ?hub=; the time trial without a hub).
const race = await build({
  entryPoints: [path.join(root, 'projects/platformer/src/main.ts')],
  bundle: true,
  format: 'esm',
  minify: true,
  write: false,
  target: 'es2022',
  platform: 'browser',
  alias: aliases(),
});
// PLATFORMER_HUB (an https address): the hub the published game plays on, so its link needs no
// ?hub=. One variable per game (<GAME>_HUB), so each can play on its own hub or share one.
const demoHub = process.env.PLATFORMER_HUB ?? '';
if (demoHub && !/^https:\/\/[^\s"<>]+$/.test(demoHub))
  throw new Error(`PLATFORMER_HUB must be an https address: ${demoHub}`);
const racePage = fs
  .readFileSync(path.join(root, 'projects/platformer/page.html'), 'utf8')
  .replace('</head>', () => (demoHub ? `  <meta name="m2p-hub" content="${demoHub}" />\n  </head>` : '</head>'))
  .replace('/*BUNDLE*/', () => race.outputFiles[0].text.replace(/<\/script/g, '<\\/script'));
fs.writeFileSync(path.join(root, 'docs/public/demos/platformer.html'), racePage);
// Its music, next to the page (the page asks for music/<piece>.mp3 beside itself).
fs.mkdirSync(path.join(root, 'docs/public/demos/music'), { recursive: true });
for (const f of fs.readdirSync(path.join(root, 'projects/platformer/public/music')))
  fs.copyFileSync(path.join(root, 'projects/platformer/public/music', f), path.join(root, 'docs/public/demos/music', f));
console.log(`docs/public/demos/platformer.html (${(racePage.length / 1024).toFixed(0)} KiB)`);
