// Mesh2Play — developed by Serot.Dev — MIT License
/* global Buffer */
// Platform Race as a zip to download (docs/public/downloads/platform-race.zip): the game's folder,
// which works on its own with the packages from npm. Run by the documentation's build; the check of
// the packages unzips it, installs it and builds it. The same files give the same zip.
//   node scripts/game-zip.mjs [where]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync } from 'node:zlib';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const game = path.join(root, 'projects/platformer');
/** What stays out: what is made, the hub's data, and what only the whole repository uses. */
const OUT = new Set(['node_modules', 'dist', '.hub', '.DS_Store', 'page.html', 'browser-check.mjs']);

/** Every file of the game, by its name in the zip. */
function* files(dir, name) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (OUT.has(f.name)) continue;
    const at = path.join(dir, f.name);
    if (f.isDirectory()) yield* files(at, `${name}/${f.name}`);
    else yield [`${name}/${f.name}`, fs.readFileSync(at)];
  }
}

/** A zip of these files (deflate; every one dated 1 January 2026, so nothing changes from build to build). */
function zip(entries) {
  const DATE = ((2026 - 1980) << 9) | (1 << 5) | 1, UTF8 = 0x800;
  const parts = [], index = [];
  let at = 0, n = 0;
  for (const [name, data] of entries) {
    const label = Buffer.from(name, 'utf8'), small = deflateRawSync(data, { level: 9 });
    const [method, body] = small.length < data.length ? [8, small] : [0, data];
    // What the local header and the index say alike: version, flags, method, time, date, checksum, sizes, name.
    const same = Buffer.alloc(26);
    same.writeUInt16LE(20, 0);
    same.writeUInt16LE(UTF8, 2);
    same.writeUInt16LE(method, 4);
    same.writeUInt16LE(DATE, 8);
    same.writeUInt32LE(crc32(data), 10);
    same.writeUInt32LE(body.length, 14);
    same.writeUInt32LE(data.length, 18);
    same.writeUInt16LE(label.length, 22);
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), same, label, body);
    const rest = Buffer.alloc(14);
    rest.writeUInt32LE(0o100644 * 0x10000, 6);
    rest.writeUInt32LE(at, 10);
    index.push(Buffer.from('PK\x01\x02', 'latin1'), Buffer.from([20, 3]), same, rest, label);
    at += 30 + label.length + body.length;
    n++;
  }
  const list = Buffer.concat(index), end = Buffer.alloc(18);
  end.writeUInt16LE(n, 4);
  end.writeUInt16LE(n, 6);
  end.writeUInt32LE(list.length, 8);
  end.writeUInt32LE(at, 12);
  return Buffer.concat([...parts, list, Buffer.from('PK\x05\x06', 'latin1'), end]);
}

const to = path.resolve(process.argv[2] ?? path.join(root, 'docs/public/downloads/platform-race.zip'));
const out = zip([...files(game, 'platform-race'), ['platform-race/LICENSE', fs.readFileSync(path.join(root, 'LICENSE'))]]);
fs.mkdirSync(path.dirname(to), { recursive: true });
fs.writeFileSync(to, out);
console.log(`${path.relative(process.cwd(), to)} (${(out.length / 1024 / 1024).toFixed(1)} MiB)`);
