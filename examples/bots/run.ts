// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * A match of few people and many bots, with no server to move them: the players do. It is a room
 * of 40 seats, with a real hub in memory and the simulated network of `../arena/sim`. Halfway, whoever leads
 * most bots closes the page.
 *
 * What it checks: every screen shows the same bots; a bot sees whoever stands near it; when who
 * moved them leaves, they go on where they were. And what it costs each person, in processor time
 * and in what its device sends.
 *
 * Run: npx tsx examples/bots/run.ts [people] [bots] [seconds]
 */
import { SimWorldNet, simPlayers } from '../arena/sim';
import { SIGHT, SIZE, far, hero, fillWithBots, type Hero, type Squad } from './bots';

const [PEOPLE = 4, BOTS = 40 - PEOPLE, SECONDS = 20] = process.argv.slice(2).map(Number);
/** Seconds before anything is measured: everyone comes in, and who keeps each squad is settled. */
const SETTLE = 8;

let measuring = false;
const up = new Map<string, number>(), down = new Map<string, number>();
const net = new SimWorldNet((from, to, msg) => {
  if (!measuring) return;
  const bytes = JSON.stringify(msg).length; // as the links send it
  up.set(from, (up.get(from) ?? 0) + bytes);
  down.set(to, (down.get(to) ?? 0) + bytes);
});
const worlds = await simPlayers(net, { players: PEOPLE, seed: 1, game: 'bots', things: { hero }, sight: SIGHT, seats: 40 });
const people = worlds.map((w, i) => ({
  w, i, gone: false, squads: [] as Squad[], ms: [] as number[],
  start: [SIZE * (0.1 + 0.8 * ((i * 0.37) % 1)), SIZE * (0.1 + 0.8 * ((i * 0.61) % 1))] as [number, number],
}));
// (The first number said is right for everyone.)
for (const p of people) fillWithBots(p.w, BOTS, (squads) => (p.squads = squads));
const here = () => people.filter((p) => !p.gone);
const self = (p: (typeof people)[number]) => p.w.view<Hero>('hero').get(p.w.me)!.state;

const nearFor = new Map<string, number>(), idleFor = new Map<string, number>(), shown = new Map<string, { tick: number; at: number }>();
let stood = 0, unseen = 0, longest = 0, healed = 0, leftWith = 0, sent = 0, alive = 0;
const health = new Map<string, number>();
let cpu = process.cpuUsage();
const HALF = (SETTLE + SECONDS / 2) * 60;
for (let frame = 0; frame < (SETTLE + SECONDS) * 60; frame++) {
  if (frame === SETTLE * 60) [measuring, cpu, sent] = [true, process.cpuUsage(), net.sent];
  if (frame === HALF) {
    // (What it costs is measured with everyone there.)
    [measuring, cpu, sent] = [false, process.cpuUsage(cpu), net.sent - sent];
    alive = people[0]!.squads.flatMap((s) => s.state).filter((b) => b.hp > 0).length;
    if (PEOPLE > 1) {
      const led = (p: (typeof people)[number]) => p.squads.filter((s) => s.leader === p.w.me).length;
      const most = [...people].sort((a, b) => led(b) - led(a))[0]!;
      leftWith = led(most);
      most.gone = true;
      void most.w.leave();
    }
  }
  await net.step(1000 / 60);
  for (const p of here()) {
    // Towards the nearest bot, and round it once near.
    const at = self(p);
    const [target] = p.squads.flatMap((squad) => squad.state.map((b, bot) => ({ squad, bot, b }))).filter((x) => x.b.hp > 0).sort((x, y) => far(at, x.b) - far(at, y.b));
    const way = target ? Math.atan2(target.b.y - at.y, target.b.x - at.x) + (far(at, target.b) < 25 ? Math.PI / 2 : 0) : frame / 60;
    p.w.move(frame < 2 ? { dx: 0, dy: 0, to: p.start } : { dx: Math.cos(way) * 0.1, dy: Math.sin(way) * 0.1 });
    // And shoots it, four times a second.
    if (target && frame >= SETTLE * 60 && frame % 15 === 0 && far(at, target.b) < 60) target.squad.act('hit', { bot: target.bot, x: target.b.x, y: target.b.y });
    const t = performance.now();
    p.w.frame();
    if (measuring) p.ms.push(performance.now() - t);
    if (frame < SETTLE * 60) continue;
    for (const [s, squad] of p.squads.entries()) {
      // How long a squad stays at one tick on a screen (a tick is 100 ms; a squad all dead sends one a second).
      const was = shown.get(`${p.i}|${s}`);
      if (!was || was.tick !== squad.tick) shown.set(`${p.i}|${s}`, { tick: squad.tick, at: net.t });
      else if (squad.state.some((b) => b.hp > 0)) longest = Math.max(longest, net.t - was.at);
      for (const [k, b] of squad.state.entries()) {
        const key = `${p.i}|${s}|${k}`;
        if (b.hp > (health.get(key) ?? 100)) healed++;
        health.set(key, b.hp);
        // Someone well within its sight for 2.5 s, and all that time it has not aimed: it does not know.
        const close = b.hp > 0 && far(self(p), b) < 45, n = close ? (nearFor.get(key) ?? 0) + 1 : 0, idle = close && !b.aim ? (idleFor.get(key) ?? 0) + 1 : 0;
        nearFor.set(key, n);
        idleFor.set(key, idle);
        if (n > 150 && ++stood && idle > 150) unseen++;
      }
    }
  }
}

const wrong: string[] = [];
const say = (ok: boolean, text: string) => {
  console.log(`  ${ok ? '✓' : '✗'} ${text}`);
  if (!ok) wrong.push(text);
};
const ms = people.flatMap((p) => p.ms).sort((a, b) => a - b), seconds = SECONDS / 2;
const kb = (n: number) => (n / 1000 / seconds).toFixed(0);
const total = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0) / PEOPLE, most = (m: Map<string, number>) => Math.max(0, ...m.values());
console.log(`bots: ${PEOPLE} ${PEOPLE === 1 ? 'person' : 'people'} and ${BOTS} bots (${alive} still alive when measured) in one room`);
console.log(`  each person: ${(ms.reduce((a, b) => a + b, 0) / ms.length).toFixed(2)} ms a frame (99 %: ${ms[Math.floor(ms.length * 0.99)]!.toFixed(1)}), ${((cpu.user + cpu.system) / 1e4 / seconds / PEOPLE).toFixed(1)} % of a core with the network, ${(sent / PEOPLE / seconds).toFixed(0)} messages a second`);
console.log(`  sent: ${kb(total(up))} KB/s, ${kb(most(up))} by whoever sends most; got: ${kb(total(down))} KB/s, ${kb(most(down))} at most`);
const left = here(), first = left[0]!;
say(left.every((p) => p.squads.flatMap((s) => s.state).length === BOTS), 'everyone has the same number of bots');
const leaders = first.squads.map((_, s) => new Set(left.map((p) => p.squads[s]?.leader)).size);
const apart = Math.max(0, ...first.squads.flatMap((squad, s) => squad.state.flatMap((b, k) => left.map((p) => far(b, p.squads[s]?.state[k] ?? { x: Infinity, y: 0 })))));
say(leaders.every((n) => n === 1) && apart <= 2, `every screen shows the same bots (${apart.toFixed(1)} m apart at most)`);
say(unseen <= stood * 0.02, `a bot shoots whoever stays near it (${stood ? ((100 * (stood - unseen)) / stood).toFixed(1) : '-'} % of the time looked at)`);
say(healed === 0, `no bot went back to more health than it had (${first.squads.flatMap((s) => s.state).filter((b) => b.hp <= 0).length} of ${BOTS} died)`);
say(longest < 500, `the longest a squad stood still on a screen: ${longest.toFixed(0)} ms (a tick is 100)${PEOPLE > 1 ? `, with who led ${leftWith} of the ${first.squads.length} squads gone` : ''}`);
if (wrong.length) {
  console.error('bots: something is off');
  process.exit(1);
}
process.exit(0);
