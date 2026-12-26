// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Loot on the ground, with a server that sends each of four clients only what it may see: personal drops that
 * only their owner sees, a shared chest reserved for the killing blow, and a
 * cheating client that tries to see and take what is not its own.
 *
 * Run: npx tsx examples/loot/loot.ts (frames in examples/loot/frames/)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { DropTableSchema, canPickUp, canSee, distributeLoot, pickUpError, pickedUp, type GroundDrop, type LootAward } from '@mesh2play/game';

const players = ['ana', 'ben', 'cai', 'eve'] as const; // eve runs a modified client
type Id = (typeof players)[number];
interface Spot { drop: GroundDrop; x: number; y: number }

export function runLoot(shots: number[] = []) {
  // The server: positions, the ground, and who got what.
  const pos: Record<Id, [number, number]> = { ana: [20, 20], ben: [80, 20], cai: [20, 80], eve: [80, 80] };
  const ground = new Map<string, Spot>();
  const got: LootAward[] = [];
  const refused: string[] = [];
  /** What each client has received: the server only ever sends what that player may see. */
  const seen: Record<Id, Map<string, Spot>> = { ana: new Map(), ben: new Map(), cai: new Map(), eve: new Map() };
  const frames: { at: number; svg: string }[] = [];
  const KILL = 10;
  let leaks = 0; // private drops that reached anyone but their owner (must stay 0)

  const pick = (who: Id, uid: string) => {
    const s = ground.get(uid);
    // Someone else's private drop answers exactly like one that does not exist.
    const why = pickUpError(s?.drop, who) ?? (Math.hypot(pos[who][0] - s!.x, pos[who][1] - s!.y) > 2 ? 'too_far' : '');
    if (why) return void refused.push(`${who} → ${uid}: ${why}`);
    ground.delete(uid);
    got.push(pickedUp(s!.drop, who));
  };

  for (let tick = 0; tick < 120; tick++) {
    if (tick === KILL) {
      // cai lands the killing blow: a personal gem per player (50%), and the boss chest for cai.
      const r = distributeLoot({
        id: 'slime:7:kill:10', seed: 'beacon-1234', onGround: true,
        participants: players.map((id) => ({ id, contribution: 100 })),
        personal: DropTableSchema.parse([{ item: 'gem', chance: 5000 }, { item: 'gold', chance: 10000, min: 5, max: 9 }]),
        shared: DropTableSchema.parse([{ item: 'chest', chance: 10000 }]),
        assign: 'last-hit', lastHit: 'cai',
      });
      r.ground.forEach((drop, i, all) => ground.set(drop.uid, { drop, x: 50 + 9 * Math.cos((i * 2 * Math.PI) / all.length), y: 50 + 9 * Math.sin((i * 2 * Math.PI) / all.length) }));
    }
    // Send each client its view: only the drops it may see.
    for (const p of players) seen[p] = new Map([...ground].filter(([, s]) => canSee(s.drop, p)));
    for (const p of players) for (const s of seen[p].values()) if (s.drop.private && s.drop.owner !== p) leaks++;
    // Honest clients walk to the nearest drop they may pick up, and ask for it when there.
    for (const p of players) {
      const mine = [...seen[p].values()].filter((s) => canPickUp(s.drop, p)).sort((a, b) => Math.hypot(pos[p][0] - a.x, pos[p][1] - a.y) - Math.hypot(pos[p][0] - b.x, pos[p][1] - b.y));
      const t = p === 'eve' ? [...seen.eve.values()][0] : mine[0]; // eve goes for anything
      if (!t) continue;
      const d = Math.hypot(t.x - pos[p][0], t.y - pos[p][1]);
      if (d > 1.5) pos[p] = [pos[p][0] + (t.x - pos[p][0]) / d, pos[p][1] + (t.y - pos[p][1]) / d];
      else pick(p, t.drop.uid);
    }
    // eve's cheats: take the chest from afar, guess the others' private uids, take twice.
    if (tick === KILL + 2) for (const uid of [...seen.eve.keys()]) pick('eve', uid);
    if (tick === KILL + 3) for (const o of ['ana', 'ben', 'cai']) for (let n = 0; n < 2; n++) pick('eve', `slime:7:kill:10:p:${o}:${n}`);
    if (tick === 60) for (const a of got.filter((g) => g.player === 'eve')) pick('eve', a.uid);
    if (shots.includes(tick)) frames.push({ at: tick, svg: render(tick, pos, ground, seen) });
  }
  return { got, refused, left: [...ground.keys()], frames, leaks };
}

function render(tick: number, pos: Record<Id, [number, number]>, ground: Map<string, Spot>, seen: Record<Id, Map<string, Spot>>) {
  const S = 2.4, P = 100 * S, color: Record<Id, string> = { ana: '#4fc3f7', ben: '#f06292', cai: '#aed581', eve: '#ffb74d' };
  const draw = (spots: Iterable<Spot>, me?: Id) => {
    let g = '';
    for (const s of spots) {
      const c = s.drop.owner ? color[s.drop.owner as Id] : '#f1c40f', big = s.drop.item === 'chest';
      g += `<rect x="${s.x * S - (big ? 7 : 4)}" y="${s.y * S - (big ? 7 : 4)}" width="${big ? 14 : 8}" height="${big ? 14 : 8}" fill="${s.drop.item === 'gold' ? '#f1c40f' : c}" stroke="${c}" stroke-width="2" ${s.drop.private ? 'stroke-dasharray="2 2"' : ''}/>`;
    }
    for (const p of players) g += `<circle cx="${pos[p][0] * S}" cy="${pos[p][1] * S}" r="${p === me ? 7 : 5}" fill="${color[p]}" ${p === me ? 'stroke="#fff" stroke-width="2"' : ''}/>`;
    return g;
  };
  const panel = (title: string, i: number, body: string) =>
    `<g transform="translate(${10 + i * (P + 14)},44)"><rect width="${P}" height="${P}" fill="#10141c"/><text x="0" y="-8" fill="#e8e8e8" font-size="13" font-family="sans-serif">${title}</text>${body}</g>`;
  const panels = [panel(`The server · tick ${tick} · ${ground.size} drops`, 0, draw(ground.values())), ...players.map((p, i) => panel(`Screen of ${p}${p === 'eve' ? ' (cheater)' : ''} · ${seen[p].size} drops`, i + 1, draw(seen[p].values(), p)))];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${10 + 5 * (P + 14)}" height="${P + 54}"><rect width="100%" height="100%" fill="#0b0e14"/>` +
    `<text x="10" y="18" fill="#e8e8e8" font-size="14" font-family="sans-serif">Slime killed by cai at tick 10 · dashed = private (only its owner sees it) · colour = who may pick it up</text>${panels.join('')}</svg>`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = runLoot([9, 11, 40, 119]);
  for (const g of r.got) console.log(`${g.player} picked up ${g.qty} ${g.item} (${g.uid})`);
  for (const x of r.refused) console.log(`refused: ${x}`);
  console.log(`left on the ground: ${r.left.join(', ') || 'nothing'}`);
  mkdirSync(new URL('./frames/', import.meta.url), { recursive: true });
  for (const f of r.frames) writeFileSync(new URL(`./frames/loot-${f.at}.svg`, import.meta.url), f.svg);
}
