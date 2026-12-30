// Mesh2Play — developed by Serot.Dev — MIT License
// Every hub option, and every error code a client can get (`HubErrorCode`) is in the error table of both language
// versions of the HTTP API page, and every code either hub fails with is a `HubErrorCode`.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
const types = read('packages/hub/src/types.ts');
const union = types.slice(types.indexOf('export type HubErrorCode'));
const codes = new Set([...union.slice(0, union.indexOf(';')).matchAll(/'([a-z_0-9.]+)'/g)].map((m) => m[1]));
const problems = [];
for (const f of ['docs/packages/hub-api.md', 'docs/es/packages/hub-api.md']) {
  const d = read(f);
  const table = d.slice(d.indexOf('| `bad_request`'));
  const documented = new Set([...table.slice(0, table.indexOf('\n\n')).matchAll(/`([a-z_0-9.]+)`/g)].map((m) => m[1]));
  for (const c of codes) if (!documented.has(c)) problems.push(`${f}: error table lacks \`${c}\``);
}
const under = (dir, ext) => readdirSync(join(root, dir), { recursive: true }).filter((f) => f.endsWith(ext)).map((f) => `${dir}/${f}`);
const hubs = [...under('packages/hub/src', '.ts'), ...under('hub-php/src', '.php'), ...under('hub-php/public', '.php')].map(read).join('\n');
const used = [
  ...hubs.matchAll(/[Ff]ail\(\d{3}, '([a-z_]+)'\)/g), // fail(409, 'conflict')
  ...hubs.matchAll(/error'?:? (?:=> )?'([a-z_0-9.]+)'/g), // { error: 'internal' }, ['error' => 'internal']
  ...hubs.matchAll(/\{"error":"([a-z_0-9.]+)"\}/g), // exit('{"error":"not_installed"}')
];
for (const m of used) if (!codes.has(m[1])) problems.push(`a hub answers \`${m[1]}\`, which is not a HubErrorCode`);
// Every createHub option is in the options table of both languages' settings page.
const server = read('packages/hub/src/create-hub.ts');
const body = server.slice(server.indexOf('export interface HubOptions'), server.indexOf('\n}\n', server.indexOf('export interface HubOptions')));
for (const [, opt] of body.matchAll(/^ {2}(\w+)\??:/gm)) {
  for (const f of ['docs/guide/hub-settings.md', 'docs/es/guide/hub-settings.md']) if (!read(f).includes(`\`${opt}`)) problems.push(`${f}: option \`${opt}\` is not documented`);
}
if (problems.length) {
  console.error([...new Set(problems)].join('\n'));
  process.exit(1);
}
console.log(`${codes.size} error codes and every hub option: typed, documented in EN and ES; the hubs use no other code`);
