// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Height matters in 3D: players on the ground, a helicopter low over them and planes high
 * above. With an area of interest by layers (`AOIGrid({ layerHeight })`) each one receives
 * what is around it in 3D, not everything in the same column of sky. Side view frames.
 *
 * Run: npx tsx examples/sky/sky.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { AOIGrid } from '@mesh2play/world';

type Thing = { id: number; name: string; x: number; z: number; y: number; kind: 'walker' | 'heli' | 'plane' };

export function sky() {
  const things: Thing[] = [
    { id: 1, name: 'ana', x: 100, z: 0, y: 0, kind: 'walker' },
    { id: 2, name: 'ben', x: 160, z: 0, y: 0, kind: 'walker' },
    { id: 3, name: 'heli', x: 130, z: 0, y: 60, kind: 'heli' },
    { id: 4, name: 'jet-1', x: 120, z: 0, y: 900, kind: 'plane' },
    { id: 5, name: 'jet-2', x: 260, z: 0, y: 950, kind: 'plane' },
    { id: 6, name: 'cai', x: 900, z: 0, y: 0, kind: 'walker' },
  ];
  const RANGE = 300;
  const flat = new AOIGrid({ cellSize: 100 });
  const layered = new AOIGrid({ cellSize: 100, layerHeight: 100 });
  for (const t of things) {
    flat.set(t.id, t.x, t.z, t.kind);
    layered.set(t.id, t.x, t.z, t.kind, t.y);
  }
  const sees = (grid: AOIGrid, t: Thing) => [...grid.within(t.x, t.z, RANGE, undefined, t.y)].filter((id) => id !== t.id).sort((a, b) => a - b);
  const view = (grid: AOIGrid) => Object.fromEntries(things.map((t) => [t.name, sees(grid, t).map((id) => things[id - 1]!.name)]));
  return { flat: view(flat), layered: view(layered), svg: render(things, [['2D: everything in the same column of sky', flat], ['3D layers: what is really around each one', layered]], sees) };
}

function render(things: Thing[], panels: [string, AOIGrid][], sees: (g: AOIGrid, t: Thing) => number[]) {
  const W = 520, H = 300, sx = (x: number) => 20 + (x / 1000) * (W - 40), sy = (y: number) => H - 30 - (y / 1000) * (H - 60);
  const color = { walker: '#4fc3f7', heli: '#aed581', plane: '#ffb74d' };
  const body = panels.map(([title, grid], i) => {
    let g = `<g transform="translate(${10 + i * (W + 14)},34)"><rect width="${W}" height="${H}" fill="#10141c"/><text x="0" y="-8" fill="#e8e8e8" font-size="13" font-family="sans-serif">${title}</text>`;
    g += `<line x1="0" y1="${sy(0) + 8}" x2="${W}" y2="${sy(0) + 8}" stroke="#2c3a52"/>`;
    const ana = things[0]!;
    for (const id of sees(grid, ana)) { const t = things[id - 1]!; g += `<line x1="${sx(ana.x)}" y1="${sy(ana.y)}" x2="${sx(t.x)}" y2="${sy(t.y)}" stroke="#ffffff55" stroke-dasharray="3 3"/>`; }
    for (const t of things) g += `<circle cx="${sx(t.x)}" cy="${sy(t.y)}" r="${t === ana ? 7 : 5}" fill="${color[t.kind]}" ${t === ana ? 'stroke="#fff" stroke-width="2"' : ''}/><text x="${sx(t.x) + 8}" y="${sy(t.y) - 6}" fill="#bbb" font-size="11" font-family="sans-serif">${t.name} ${t.y ? `${t.y} m` : ''}</text>`;
    return g + `<text x="6" y="${H - 8}" fill="#e8e8e8" font-size="12" font-family="sans-serif">ana receives: ${sees(grid, ana).map((id) => things[id - 1]!.name).join(', ')}</text></g>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${10 + panels.length * (W + 14)}" height="${H + 44}"><rect width="100%" height="100%" fill="#0b0e14"/>${body}</svg>`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = sky();
  console.log('2D:', JSON.stringify(r.flat));
  console.log('3D:', JSON.stringify(r.layered));
  mkdirSync(new URL('./frames/', import.meta.url), { recursive: true });
  writeFileSync(new URL('./frames/sky.svg', import.meta.url), r.svg);
}
