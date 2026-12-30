// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * An online experience: a virtual room where people walk about as avatars, raise a hand, clap, and
 * watch slides one of them presents, with a countdown nobody keeps. Two want the stage at once (one
 * hears that it is taken), the presenter's page closes in the middle, and another goes on from the
 * same slide. For real: a hub over HTTP and WebRTC between them.
 *
 * Run: npx tsx examples/virtual-room/run.ts
 */
import { createServer } from 'node:http';
import { createHub, toNodeHandler } from '@mesh2play/hub/server';
import { MemoryStore, Mesh2Play, joinWorld, own, presence, shared, type Action, type World } from 'mesh2play';

type Avatar = { x: number; y: number };
/** Each person's avatar: it is theirs, and moves at once. */
export const avatar = own<Avatar, { dx: number; dy: number }>({
  idle: { dx: 0, dy: 0 },
  spawn: () => ({ x: 0, y: 0 }),
  step: (a, i) => ({ x: a.x + i.dx, y: a.y + i.dy }),
});

/** Who has a hand up: theirs too, with no rules. */
export const hand = presence<{ up: boolean }>({ rate: 2 });

type Stage = { presenter: string | null; slide: number; claps: number };
type Ask = { do: 'present' | 'next' | 'back' | 'leave' | 'clap'; after?: string };
/** The stage is everybody's: who presents, which slide, how much applause. */
export const stage = shared<Stage, Ask>({
  importance: 'high', // three keep it, if they are here
  spawn: () => ({ presenter: null, slide: 0, claps: 0 }),
  step: (s, asks: readonly Action<Ask>[], _near, ctx) => {
    for (const a of asks) {
      const mine = s.presenter === a.by;
      if (a.data.do === 'clap') s = { ...s, claps: s.claps + 1 };
      else if (a.data.do === 'present' && (!s.presenter || s.presenter === a.data.after)) s = { ...s, presenter: a.by };
      else if (a.data.do === 'leave' && mine) s = { ...s, presenter: null };
      else if (a.data.do === 'next' && mine) s = { ...s, slide: s.slide + 1 };
      else if (a.data.do === 'back' && mine && s.slide > 0) s = { ...s, slide: s.slide - 1 };
      else ctx.refuse(a); // somebody else presents
    }
    return s;
  },
});

const things = { avatar, hand, stage };

const STARTS_AT = Date.now() + 3_600_000;
/** The countdown is nobody's: it comes from the clock they share. */
const countdown = (world: World) => world.ambient('countdown', { tickMs: 1000, at: (second) => ({ left: Math.max(0, Math.round(STARTS_AT / 1000 - second)) }) });

// ---------- a hub, and three people ----------
const hub = createHub({ secret: 'dev-only-secret-change-me-0123456789abcdef', bcryptCost: 4, ratePerMinute: 1000, roomTypes: { hall: { max: 16, visibility: ['public', 'private'] } } });
const server = createServer(toNodeHandler(hub.fetch)).listen(0);
await new Promise((r) => server.once('listening', r));
const hubUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const { RTCPeerConnection } = await import('node-datachannel/polyfill');
Object.assign(globalThis, { RTCPeerConnection }); // (browsers have it)

async function person(name: string, code?: string): Promise<World> {
  const session = await Mesh2Play.create({ hubUrl, store: new MemoryStore() });
  await session.register(`${name}@example.com`, 'a-good-password');
  return joinWorld({ hub: session, app: { id: 'talks', version: '1' }, things, room: code ? { join: code } : { create: { type: 'hall', visibility: 'private' } } });
}
const until = async (what: string, ok: () => boolean) => {
  for (const end = Date.now() + 20_000; !ok(); await new Promise((r) => setTimeout(r, 20))) if (Date.now() > end) throw new Error(`waited for: ${what}`);
};

const ana = await person('ana');
const people = [ana, await person('ben', ana.room!.code), await person('cai', ana.room!.code)];
await until('the three see each other', () => people.every((w) => w.players.length === 2));
const on = people.map((w) => w.shared<Stage, Ask>('stage'));
await until('the stage is kept by the three', () => on.every((s) => s.leader !== null && s.members.length === 3));

/** Asks for the stage, also after a presenter whose page closed. */
const present = (i: number) => {
  const last = on[i]!.state.presenter;
  const gone = last !== null && last !== people[i]!.me && !people[i]!.players.includes(last);
  return on[i]!.attempt('ask', { do: 'present', ...(gone ? { after: last } : {}) }).outcome;
};

const asked = await Promise.all([present(0), present(1)]);
console.log('two want the stage at once:', [...asked].sort().join(' and '));
const speaker = asked.indexOf('confirmed'), others = [0, 1, 2].filter((i) => i !== speaker);

on[speaker]!.act('ask', { do: 'next' });
on[speaker]!.act('ask', { do: 'next' });
for (const i of others) on[i]!.act('ask', { do: 'clap' });
people[others[0]!]!.presence<{ up: boolean }>('hand').set({ up: true });
await until('all are on the third slide, with the applause', () => on.every((s) => s.state.slide === 2 && s.state.claps === 2));
console.log('all see slide 3 and', on[0]!.state.claps, 'claps');
if ((await on[others[0]!]!.attempt('ask', { do: 'next' }).outcome) !== 'conflict') throw new Error('somebody who does not present changed the slide');
const left = people.map((w) => countdown(w).state.left);
if (Math.max(...left) - Math.min(...left) > 1) throw new Error(`the countdown differs: ${left.join(', ')}`);

// The presenter's page closes; another goes on from the same slide.
await people[speaker]!.leave();
await until('they see that the presenter left', () => others.every((i) => people[i]!.players.length === 1));
if ((await present(others[0]!)) !== 'confirmed') throw new Error('nobody could go on');
await until('both see who goes on', () => others.every((i) => on[i]!.state.presenter === people[others[0]!]!.me && on[i]!.state.slide === 2));
console.log('the presenter left, and another goes on from slide', on[others[0]!]!.state.slide + 1);

for (const i of others) await people[i]!.leave();
server.close();
process.exit(0);
