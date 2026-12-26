// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Example (not a game): a collaborative whiteboard.
 *
 * Users send drawing operations; the relay orders them into confirmed frames;
 * every client applies the same frames and ends up with the exact same board.
 * Each user sees their own strokes instantly (optimistic preview), like Figma
 * or Miro, and a late joiner catches up from a snapshot.
 *
 * Run: npx tsx examples/whiteboard/run.ts
 */
import { Rng, hashState } from '@mesh2play/core';
import { InputRelay, type ConfirmedFrame } from '@mesh2play/verified';

type Op = { kind: 'stroke'; points: [number, number][]; color: string } | { kind: 'erase'; index: number };
interface Board {
  strokes: { by: string; points: [number, number][]; color: string }[];
}

/** Deterministic reducer: the only place where the board changes. */
function applyFrame(board: Board, frame: ConfirmedFrame<Op[]>): void {
  for (const user of Object.keys(frame.inputs).sort()) {
    for (const op of frame.inputs[user]!) {
      if (op.kind === 'stroke' && op.points.length <= 500) board.strokes.push({ by: user, points: op.points, color: op.color });
      // Users may only erase their own strokes: the rule is enforced identically everywhere.
      if (op.kind === 'erase' && board.strokes[op.index]?.by === user) board.strokes.splice(op.index, 1);
    }
  }
}

const relay = new InputRelay<Op[]>({ emptyInput: [], fallback: () => [], lateTicks: 4 });
const users = ['ana', 'ben', 'chloe'].map((name, i) => ({
  name,
  rng: new Rng(i + 1),
  latency: [2, 5, 3][i]!,
  board: { strokes: [] } as Board,
  outbox: [] as { at: number; tick: number; ops: Op[] }[],
  inbox: [] as { at: number; frame: ConfirmedFrame<Op[]> }[],
  pending: [] as Op[], // optimistic preview of not-yet-confirmed ops
}));
users.forEach((u) => relay.join(u.name));

for (let now = 0; now < 300; now++) {
  for (const u of users) {
    const ops: Op[] = [];
    if (now < 250 && u.rng.chance(800)) {
      const x = u.rng.int(0, 800), y = u.rng.int(0, 600);
      ops.push({ kind: 'stroke', color: u.rng.pick(['#e11', '#17e', '#1a5']), points: [[x, y], [x + u.rng.int(-40, 40), y + u.rng.int(-40, 40)]] });
    }
    if (now < 250 && u.rng.chance(150) && u.board.strokes.length) ops.push({ kind: 'erase', index: u.rng.int(0, u.board.strokes.length - 1) });
    u.pending.push(...ops); // visible to the author immediately
    u.outbox.push({ at: now + u.latency, tick: now, ops });
    for (const m of u.outbox.filter((m) => m.at <= now)) relay.submit(u.name, m.tick, m.ops);
    u.outbox = u.outbox.filter((m) => m.at > now);
    for (const m of u.inbox.filter((m) => m.at <= now)) {
      applyFrame(u.board, m.frame);
      u.pending.splice(0, m.frame.inputs[u.name]?.length ?? 0); // confirmed: drop from preview
    }
    u.inbox = u.inbox.filter((m) => m.at > now);
  }
  for (const frame of relay.confirmDue()) for (const u of users) u.inbox.push({ at: now + u.latency, frame });
}

// A late joiner receives a snapshot of the board and nothing else.
const late = structuredClone(users[0]!.board);
for (const u of users) console.log(`${u.name}: ${u.board.strokes.length} strokes · board hash ${hashState(u.board).toString(16)}`);
console.log(`late joiner hash ${hashState(late).toString(16)}`);
const same = users.every((u) => hashState(u.board) === hashState(users[0]!.board));
console.log(`All boards identical: ${same}`);
if (!same) process.exit(1);
