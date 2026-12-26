// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * No game at all: a team's task board, with a vote. Three people in a room move cards, two of them
 * the same one at once (one of them hears that somebody moved it first), they vote whether to ship,
 * whoever kept the board closes the page in the middle, and the board goes on. Its owner keeps it
 * on the hub, where it is the next day. For real: a hub over HTTP and WebRTC between them.
 *
 * Run: npx tsx examples/board/run.ts
 */
import { createServer } from 'node:http';
import { createHub, toNodeHandler } from '@mesh2play/hub/server';
import { MemoryStore, Mesh2Play, joinWorld, presence, shared, turns, type World } from 'mesh2play';

type Card = { text: string; in: 'todo' | 'doing' | 'done' };
type Board = { cards: Record<string, Card>; opened: boolean };
type Change = { open: Board['cards'] } | { add: string; text: string } | { move: string; from: Card['in']; to: Card['in'] };

/** The board: each change checked on what the one before left. */
export const board = shared<Board, Change>({
  importance: 'high', // three keep it, if they are here
  spawn: () => ({ cards: {}, opened: false }),
  step: (b, changes, _near, ctx) => {
    for (const a of changes) {
      const c = a.data;
      if ('open' in c && !b.opened) b = { cards: c.open, opened: true };
      else if ('add' in c && !b.cards[c.add] && typeof c.text === 'string' && c.text.length <= 200) b = { ...b, cards: { ...b.cards, [c.add]: { text: c.text, in: 'todo' } } };
      else if ('move' in c && b.cards[c.move]?.in === c.from && ['todo', 'doing', 'done'].includes(c.to)) b = { ...b, cards: { ...b.cards, [c.move]: { ...b.cards[c.move]!, in: c.to } } };
      else ctx.refuse(a); // somebody moved it first, or it is no change at all
    }
    return b;
  },
});

type Ballot = { asks: string | null; yes: string[]; no: string[]; closed: boolean };
type Vote = { ask: string } | { say: 'yes' | 'no' };

/** A vote: anybody asks, each says yes or no once, and half a minute later it closes. */
export const ballot = turns<Ballot, Vote>({
  start: () => ({ asks: null, yes: [], no: [], closed: false }),
  turn: (b) => (b.closed ? null : 'anyone'),
  valid: (b, v, by) => ('ask' in v ? b.asks === null && typeof v.ask === 'string' : b.asks !== null && ['yes', 'no'].includes(v.say) && !b.yes.includes(by) && !b.no.includes(by)),
  apply: (b, v, by) => ('ask' in v ? { ...b, asks: v.ask } : { ...b, [v.say]: [...b[v.say], by] }),
  time: { ms: (b) => (b.asks === null ? undefined : 30_000), out: (b) => ({ ...b, closed: true }) },
});

const things = { board, ballot, cursor: presence<{ x: number; y: number }>({ rate: 20 }) };

// ---------- a hub, and three people ----------
const hub = createHub({ secret: 'dev-only-secret-change-me-0123456789abcdef', bcryptCost: 4, ratePerMinute: 1000, roomTypes: { team: { max: 8, visibility: ['private'] } } });
const server = createServer(toNodeHandler(hub.fetch)).listen(0);
await new Promise((r) => server.once('listening', r));
const hubUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const { RTCPeerConnection } = await import('node-datachannel/polyfill');
Object.assign(globalThis, { RTCPeerConnection }); // (browsers have it)

async function person(name: string, code?: string): Promise<World> {
  const session = await Mesh2Play.create({ hubUrl, store: new MemoryStore() });
  await session.register(`${name}@example.com`, 'a-good-password');
  return joinWorld({ hub: session, game: { id: 'board', version: '1' }, things, room: code ? { join: code } : { create: { type: 'team', visibility: 'private' } } });
}
const until = async (what: string, ok: () => boolean) => {
  for (const end = Date.now() + 20_000; !ok(); await new Promise((r) => setTimeout(r, 20))) if (Date.now() > end) throw new Error(`waited for: ${what}`);
};

const ana = await person('ana');
const people = [ana, await person('ben', ana.room!.code), await person('cai', ana.room!.code)];
await until('the three see each other', () => people.every((w) => w.players.length === 2));
const boards = people.map((w) => w.shared<Board, Change>('board')), votes = people.map((w) => w.turns<Ballot, Vote>('ballot'));
await until('the board is kept by the three', () => boards.every((b) => b.leader !== null && b.members.length === 3));

// Its owner opens it with what the hub kept (nothing, the first time), and keeps each change there.
const space = `player:${ana.account}`;
let kept = await ana.hub.sharedGet(space, 'board');
boards[0]!.act('change', { open: (kept.data as Board['cards'] | null) ?? {} });
const keep = async (b: Board) => {
  kept = { ...kept, version: (await ana.hub.sharedPut(space, 'board', kept.version, b.cards)).version };
};

await until('it is open', () => boards.every((b) => b.state.opened));
boards[1]!.act('change', { add: 'c1', text: 'Write the release notes' });
boards[2]!.act('change', { add: 'c2', text: 'Try it on a phone' });
await until('all see both cards', () => boards.every((b) => Object.keys(b.state.cards).length === 2));

// Ben and Cai take the same card at once: to different columns.
const took = await Promise.all([
  boards[1]!.attempt('change', { move: 'c1', from: 'todo', to: 'doing' }).outcome,
  boards[2]!.attempt('change', { move: 'c1', from: 'todo', to: 'done' }).outcome,
]);
console.log('two move the same card at once:', [...took].sort().join(' and '));

// A vote.
votes[1]!.play({ ask: 'Ship it on Friday?' });
await until('all see the question', () => votes.every((v) => v.state.asks !== null));
const said = await Promise.all([votes[0]!.play({ say: 'yes' }).outcome, votes[1]!.play({ say: 'yes' }).outcome, votes[2]!.play({ say: 'no' }).outcome]);
console.log('they vote:', said.join(', '), '· again, not taken:', await votes[0]!.play({ say: 'yes' }).outcome);
await until('all see the votes', () => votes.every((v) => v.state.yes.length === 2 && v.state.no.length === 1));
console.log(`${votes[0]!.state.yes.length} yes, ${votes[0]!.state.no.length} no, ${Math.round(votes[0]!.left! / 1000)} s left`);

// Whoever leads the board closes the page: the others go on.
const lead = people.findIndex((w) => w.me === boards[0]!.leader), others = [0, 1, 2].filter((i) => i !== lead);
if (lead === 0) await keep(boards[0]!.state);
await people[lead]!.leave();
boards[others[0]!]!.act('change', { add: 'c3', text: 'Thank everybody' });
await until('the board goes on', () => others.every((i) => 'c3' in boards[i]!.state.cards));
console.log('whoever kept it left, and the board goes on with', Object.keys(boards[others[0]!]!.state.cards).length, 'cards on every screen');
if (lead !== 0) await keep(boards[0]!.state);
const saved = (await ana.hub.sharedGet(space, 'board')).data as Board['cards'];
console.log('kept on the hub:', Object.values(saved).map((c) => `${c.text} (${c.in})`).sort().join(' · '));

for (const i of others) await people[i]!.leave();
server.close();
process.exit(0);
