// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Monthly cost of running an online game for 1,500, 5,000 and 10,000 players online at once:
 * a classic server on dedicated machines, a classic server on a big cloud, and Mesh2Play.
 * Estimates, with every assumption below, so anyone can change them and redraw the chart.
 *
 * Run: npx tsx examples/compare/costs.ts   (chart in examples/compare/frames/)
 */
import { mkdirSync, writeFileSync } from 'node:fs';

export const ASSUMPTIONS = {
  /** Classic: players one dedicated server simulates (an optimised MMO; a block-world server holds far fewer). */
  playersPerDedicated: 1000,
  /** Hetzner AX42-1, € per month, after the June 2026 price adjustment (traffic included). */
  dedicatedEur: 97.3,
  /** Big cloud: compute per player online, € per month (instances sized for the simulation). */
  cloudComputePerPlayerEur: 0.2,
  /** Big cloud: ~50 kbit/s per player, about 8 TB a month per 1,000 players at half the time online, at ~0.09 $/GB. */
  cloudTrafficPerPlayerEur: 0.66,
  /** Mesh2Play: the hub only (players run the game). €5 holds ~1,500 players, a €20 VPS ~6,000; two of them beyond. */
  meshHubEur: (players: number) => (players <= 1500 ? 5 : players <= 6000 ? 20 : 40),
};

export function costs(sizes = [1500, 5000, 10_000]) {
  const a = ASSUMPTIONS;
  return sizes.map((n) => ({
    players: n,
    dedicated: Math.ceil(n / a.playersPerDedicated) * a.dedicatedEur,
    cloud: n * (a.cloudComputePerPlayerEur + a.cloudTrafficPerPlayerEur),
    mesh: a.meshHubEur(n),
  }));
}

const TEXT = {
  en: { title: 'Monthly cost to run the game (estimates, log scale)', note: 'Assumptions in examples/compare/costs.ts', online: 'players online', cloud: 'Classic server, big cloud', dedicated: 'Classic server, dedicated machines', mesh: 'Mesh2Play (hub only)', n: 'en' },
  es: { title: 'Coste mensual de mantener el juego (estimaciones, escala logarítmica)', note: 'Supuestos en examples/compare/costs.ts', online: 'jugadores conectados', cloud: 'Servidor clásico, nube grande', dedicated: 'Servidor clásico, máquinas dedicadas', mesh: 'Mesh2Play (solo el hub)', n: 'es' },
};

export function chart(rows = costs(), lang: 'en' | 'es' = 'en'): string {
  const tx = TEXT[lang], num = (v: number) => Math.round(v).toLocaleString(tx.n);
  const W = 760, H = 300, L = 70, T = 50, B = 40, plotH = H - T - B, max = 10_000;
  const y = (v: number) => T + plotH - (Math.log10(Math.max(v, 1)) / Math.log10(max)) * plotH;
  const series: [keyof (typeof rows)[number], string, string][] = [
    ['cloud', '#e57373', tx.cloud],
    ['dedicated', '#ffb74d', tx.dedicated],
    ['mesh', '#aed581', tx.mesh],
  ];
  const group = (W - L - 20) / rows.length, bw = group / 4.5;
  let g = `<rect x="${L}" y="${T}" width="${W - L - 20}" height="${plotH}" fill="#10141c"/>`;
  for (const v of [1, 10, 100, 1000, 10_000]) g += `<line x1="${L}" x2="${W - 20}" y1="${y(v)}" y2="${y(v)}" stroke="#2c3a52"/><text x="${L - 8}" y="${y(v) + 4}" fill="#aaa" font-size="11" text-anchor="end" font-family="sans-serif">${num(v)} €</text>`;
  rows.forEach((r, i) => {
    const gx = L + i * group + group / 2 - (bw * 3) / 2 - bw / 4;
    series.forEach(([k, c], j) => {
      const v = r[k] as number, x = gx + j * (bw + bw / 4);
      g += `<rect x="${x}" y="${y(v)}" width="${bw}" height="${T + plotH - y(v)}" fill="${c}"/><text x="${x + bw / 2}" y="${y(v) - 5}" fill="#eee" font-size="11" text-anchor="middle" font-family="sans-serif">${num(v)} €</text>`;
    });
    g += `<text x="${L + i * group + group / 2}" y="${T + plotH + 18}" fill="#ddd" font-size="12" text-anchor="middle" font-family="sans-serif">${num(r.players)} ${tx.online}</text>`;
  });
  let lx = L;
  for (const [, c, label] of series) {
    g += `<rect x="${lx}" y="${H - 12}" width="10" height="10" fill="${c}"/><text x="${lx + 16}" y="${H - 3}" fill="#ddd" font-size="11" font-family="sans-serif">${label}</text>`;
    lx += 16 + label.length * 6 + 24;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H + 6}"><rect width="100%" height="100%" fill="#0b0e14"/><text x="${L}" y="24" fill="#e8e8e8" font-size="15" font-family="sans-serif">${tx.title}</text><text x="${L}" y="40" fill="#999" font-size="11" font-family="sans-serif">${tx.note}</text>${g}</svg>`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  console.table(costs().map((r) => ({ players: r.players, 'classic, cloud €': Math.round(r.cloud), 'classic, dedicated €': Math.round(r.dedicated), 'Mesh2Play €': r.mesh })));
  mkdirSync(new URL('./frames/', import.meta.url), { recursive: true });
  writeFileSync(new URL('./frames/costs.svg', import.meta.url), chart());
  writeFileSync(new URL('./frames/costs-es.svg', import.meta.url), chart(costs(), 'es'));
}
