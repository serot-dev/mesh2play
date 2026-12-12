// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * What happens with very few players online? For 1 to 6 players, all in one sector or spread
 * over several, this checks what each sector gets: its mode (tribunal, mixed, hub, solo), who
 * validates it (never a player of that sector), whether the game itself keeps running (a
 * rollback session per sector), and how the mode follows players who leave.
 *
 * Run: npx tsx examples/few/few.ts   (frame in examples/few/frames/)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { ModeController, chooseMode, type ModePolicy } from '@mesh2play/mesh';
import { RollbackSession } from '@mesh2play/sync';
import { selectTribunal, type NodeCandidate } from '@mesh2play/trust';

type Layout = 'together' | 'apart' | 'pairs';
export type SectorView = { sector: number; players: string[]; policy: ModePolicy; judges: string[]; ticks: number };

/** Sectors for `n` players: all in sector 0, each in its own, or two by two. */
const place = (n: number, layout: Layout) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, sector: layout === 'together' ? 0 : layout === 'apart' ? i : Math.floor(i / 2) }));

/** One sector's game, run for 120 frames with its own players (inputs arrive one frame late). */
function play(players: string[]): number {
  let v = 0;
  const sessions = players.map((me) => new RollbackSession<number, number>({ snapshot: () => v, restore: (x) => void (v = x), step: () => void v++ }, { players, local: me, emptyInput: 0, inputDelay: 2 }));
  const s = sessions[0]!;
  for (let f = 0; f < 120; f++) {
    const sent = s.addLocalInput(1);
    for (const other of players.slice(1)) s.addRemoteInput(other, sent.tick, 1);
    s.advance();
  }
  return s.tick;
}

export function scenario(n: number, layout: Layout, hubReachable = true): SectorView[] {
  const everyone = place(n, layout);
  const sectors = [...new Set(everyone.map((p) => p.sector))];
  // Every player's machine can validate, if it has standing; each account has one node here.
  const nodes: NodeCandidate[] = everyone.map((p) => ({ id: `node-${p.id}`, account: p.id, weight: 100 }));
  return sectors.map((sector) => {
    const players = everyone.filter((p) => p.sector === sector).map((p) => p.id);
    const judges = selectTribunal('beacon', sector, nodes, { size: 3, excludeAccounts: players }).map((j) => j.account!);
    const policy = chooseMode({ players: players.length, eligibleHosts: judges.length, hubReachable });
    return { sector, players, policy, judges: judges.slice(0, policy.mode === 'tribunal' || policy.mode === 'mixed' ? judges.length : 0), ticks: play(players) };
  });
}

/** Three judges validate a sector; two leave, then the last. How long does the old mode linger? */
export function leaving() {
  const log: string[] = [];
  const c = new ModeController({ players: 2, eligibleHosts: 3, hubReachable: true }, 5000);
  const at = (t: number, eligibleHosts: number) => {
    const before = c.policy;
    c.update({ players: 2, eligibleHosts, hubReachable: true }, t);
    const p = c.policy;
    // A quorum the hosts left cannot reach means no checkpoint can be co-signed meanwhile.
    log.push(`t=${t / 1000}s hosts ${eligibleHosts}: ${p.mode} (quorum ${p.quorum})${p.quorum > Math.max(eligibleHosts, 1) && p.mode !== 'hub' && p.mode !== 'solo' ? ' ← quorum out of reach' : ''}${before.mode !== p.mode ? '' : ''}`);
    return p;
  };
  at(0, 3);
  const out = [at(1000, 1), at(3000, 1), at(6500, 1), at(8000, 0)];
  return { log, out };
}

const COLORS: Record<string, string> = { tribunal: '#aed581', mixed: '#4fc3f7', hub: '#ffb74d', solo: '#ba68c8', offline: '#e57373' };

function render(rows: [string, SectorView[]][]): string {
  const W = 1150, rowH = 54, L = 150, T = 70;
  let g = '';
  rows.forEach(([label, views], r) => {
    const y = T + r * rowH;
    g += `<text x="12" y="${y + 30}" fill="#e8e8e8" font-size="13" font-family="sans-serif">${label}</text>`;
    views.forEach((v, i) => {
      const w = 158, x = L + i * (w + 8);
      g += `<rect x="${x}" y="${y + 6}" width="${w}" height="${rowH - 12}" rx="6" fill="${COLORS[v.policy.mode]}22" stroke="${COLORS[v.policy.mode]}"/>`;
      g += `<text x="${x + 8}" y="${y + 22}" fill="#fff" font-size="11" font-family="sans-serif">sector ${v.sector}: ${v.players.join(' ')}</text>`;
      g += `<text x="${x + 8}" y="${y + 38}" fill="${COLORS[v.policy.mode]}" font-size="11" font-family="sans-serif">${v.policy.mode}${v.policy.provisional && v.policy.mode === 'mixed' ? ' (provisional)' : ''}${v.judges.length ? ` · ${v.judges.join(' ')}` : ''}</text>`;
    });
  });
  const legend = Object.entries(COLORS).map(([m, c], i) => `<rect x="${L + i * 120}" y="34" width="10" height="10" fill="${c}"/><text x="${L + 16 + i * 120}" y="43" fill="#ddd" font-size="11" font-family="sans-serif">${m}</text>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${T + rows.length * rowH + 10}"><rect width="100%" height="100%" fill="#0b0e14"/><text x="12" y="22" fill="#e8e8e8" font-size="15" font-family="sans-serif">Few players online: the mode of each sector and who validates it (never its own players). The game runs in every case.</text>${legend}${g}</svg>`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const rows: [string, SectorView[]][] = [];
  for (const layout of ['together', 'pairs', 'apart'] as const) {
    for (let n = 1; n <= 6; n++) {
      if (layout !== 'together' && n === 1) continue;
      const v = scenario(n, layout);
      rows.push([`${n} player${n > 1 ? 's' : ''}, ${layout}`, v]);
      console.log(`${n} ${layout.padEnd(8)} ${v.map((s) => `[s${s.sector}: ${s.players.join(',')} → ${s.policy.mode} q${s.policy.quorum} judges ${s.judges.join(',') || '-'} · ${s.ticks} ticks]`).join(' ')}`);
    }
  }
  console.log('offline, 3 together:', scenario(3, 'together', false).map((s) => s.policy.mode).join(','));
  console.log('leaving:', leaving().log.join(' | '));
  mkdirSync(new URL('./frames/', import.meta.url), { recursive: true });
  writeFileSync(new URL('./frames/few.svg', import.meta.url), render(rows));
}
