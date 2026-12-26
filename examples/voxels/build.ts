// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * A block world kept by the hub: a player builds a house on its own plot, a host (an account
 * with standing) places the town's walls, and a player who arrives later loads both and sees
 * exactly the same. Writes a top view of each screen to examples/voxels/frames/.
 *
 * Run: npx tsx examples/voxels/build.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { HubClient } from '@mesh2play/hub';
import { createHub } from '@mesh2play/hub/server';
import { generateKeyPair } from '@mesh2play/trust';
import { VoxelWorld } from '@mesh2play/world';

const STONE = 1, WOOD = 2, ROOF = 3;

export async function build() {
  const hub = createHub({ secret: 's'.repeat(32), adminToken: 'admin', bcryptCost: 4 });
  const client = () => new HubClient({ url: 'http://hub', fetch: (i, init) => hub.fetch(new Request(i, init)) });
  const join = async (name: string) => {
    const c = client();
    const r = await c.register(`${name}@example.com`, 'a-good-password');
    const k = generateKeyPair();
    await c.registerKey(k.secretKey, k.publicKey);
    return { c, id: r.account.id, key: k.publicKey };
  };
  const [ana, host, ben] = [await join('ana'), await join('host'), await join('ben')];
  await client().call('POST', '/admin/trust', { key: host.key, trusted: true }, { 'x-admin-token': 'admin' }); // standing

  /** Saves the chunks a world changed into a space (retrying on a version conflict). */
  const save = async (who: HubClient, space: string, w: VoxelWorld) => {
    for (const key of w.takeDirty()) {
      const cur = await who.sharedGet(space, key);
      await who.sharedPut(space, key, cur.version, w.encode(key));
    }
  };
  /** Loads every chunk of a space. */
  const load = async (who: HubClient, space: string, w: VoxelWorld) => {
    let after = '';
    for (;;) {
      const page = await who.sharedList(space, after);
      for (const e of page.entries) w.decode(e.key, (await who.sharedGet(space, e.key)).data);
      if (page.entries.length < 100) break;
      after = page.cursor;
    }
  };

  // ana builds a small house on her plot (her own space: nobody else can write it).
  const anaWorld = new VoxelWorld();
  for (let x = 4; x < 12; x++) for (let z = 4; z < 10; z++) {
    const wall = x === 4 || x === 11 || z === 4 || z === 9;
    for (let y = 1; y <= 3; y++) if (wall && !(z === 4 && x === 7 && y < 3)) anaWorld.set(x, y, z, WOOD); // a door
    anaWorld.set(x, 4, z, ROOF);
  }
  await save(ana.c, `player:${ana.id}`, anaWorld);
  // The host places the town wall (the town space needs standing).
  const town = new VoxelWorld();
  for (let i = 0; i < 40; i++) for (let y = 1; y <= 2; y++) {
    town.set(i, y, 0, STONE);
    town.set(0, y, i, STONE);
  }
  await save(host.c, 'town:oakvale', town);
  // Someone without standing cannot touch the town, nor ana's plot.
  const refused: string[] = [];
  for (const space of ['town:oakvale', `player:${ana.id}`]) await ben.c.sharedPut(space, '0:0:0', 1, [0, 4096]).catch((e: Error) => refused.push(`${space}: ${e.message}`));

  // ben arrives later and loads both.
  const benTown = new VoxelWorld(), benPlot = new VoxelWorld();
  await load(ben.c, 'town:oakvale', benTown);
  await load(ben.c, `player:${ana.id}`, benPlot);
  const same = (a: VoxelWorld, b: VoxelWorld) => {
    for (let x = 0; x < 40; x++) for (let y = 0; y < 6; y++) for (let z = 0; z < 40; z++) if (a.get(x, y, z) !== b.get(x, y, z)) return false;
    return true;
  };
  return { refused, same: same(anaWorld, benPlot) && same(town, benTown), svg: render([['What ana built', anaWorld, town], ['What the host placed', new VoxelWorld(), town], ['What ben loads later', benPlot, benTown]]) };
}

/** Top view: the highest block of each column. */
function render(panels: [string, VoxelWorld, VoxelWorld][]) {
  const S = 9, N = 40, P = N * S, color = ['', '#8a8f98', '#a0522d', '#c0392b'];
  const top = (worlds: VoxelWorld[], x: number, z: number) => {
    for (let y = 6; y >= 0; y--) for (const w of worlds) { const b = w.get(x, y, z); if (b) return b; }
    return 0;
  };
  const body = panels.map(([title, a, b], i) => {
    let g = `<g transform="translate(${10 + i * (P + 14)},34)"><rect width="${P}" height="${P}" fill="#10141c"/><text x="0" y="-8" fill="#e8e8e8" font-size="13" font-family="sans-serif">${title}</text>`;
    for (let x = 0; x < N; x++) for (let z = 0; z < N; z++) { const t = top([a, b], x, z); if (t) g += `<rect x="${x * S}" y="${z * S}" width="${S - 1}" height="${S - 1}" fill="${color[t]}"/>`; }
    return g + '</g>';
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${10 + panels.length * (P + 14)}" height="${P + 44}"><rect width="100%" height="100%" fill="#0b0e14"/>${body}</svg>`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = await build();
  for (const x of r.refused) console.log(`refused: ${x}`);
  console.log(`ben sees exactly what was built: ${r.same}`);
  mkdirSync(new URL('./frames/', import.meta.url), { recursive: true });
  writeFileSync(new URL('./frames/build.svg', import.meta.url), r.svg);
}
