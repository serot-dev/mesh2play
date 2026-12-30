// Mesh2Play — developed by Serot.Dev — MIT License
// Two doc comments in a row leave the first one attached to nothing: the symbol it was written for
// (createHub, Mesh2Play, RtcPeer…) loses its description in the API docs. Found 20 of them once;
// this keeps it from happening again. A file's opening comment is allowed before another one.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..') + '/';
const files = [
  ...readdirSync(join(root, 'packages')).flatMap((p) => {
    try {
      return readdirSync(join(root, 'packages', p, 'src'), { recursive: true }).filter((f) => f.endsWith('.ts')).map((f) => join(root, 'packages', p, 'src', f));
    } catch {
      return [];
    }
  }),
  ...readdirSync(join(root, 'hub-php/src')).filter((f) => f.endsWith('.php')).map((f) => join(root, 'hub-php/src', f)),
];
const bad = [];
for (const f of files) {
  const lines = readFileSync(f, 'utf8').split('\n');
  let first = true;
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim().startsWith('/**')) {
      // The licence line every source file starts with does not count as code.
      if (lines[i].trim() && !lines[i].startsWith('<?php') && !lines[i].startsWith('declare(') && !lines[i].startsWith('// Mesh2Play — developed by Serot.Dev')) first = false;
      continue;
    }
    let j = i;
    while (!lines[j].includes('*/')) j++;
    let k = j + 1;
    while (k < lines.length && !lines[k].trim()) k++;
    if (!first && lines[k]?.trim().startsWith('/**')) bad.push(`${f.slice(root.length)}:${i + 1}`);
    first = false;
    i = j;
  }
}
if (bad.length) {
  console.error(`Doc comments attached to nothing (another one follows):\n  ${bad.join('\n  ')}`);
  process.exit(1);
}
console.log(`${files.length} source files: every doc comment belongs to a symbol`);
