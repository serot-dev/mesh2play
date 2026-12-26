---
description: "No game at all: a team's task board with a vote, shared between browsers with no server in the middle. Changes checked, conflicts told, and kept on the hub."
---
# A board a team shares

Mesh2Play is not only for games. Here a team shares a task board: they add cards, move them, see each other's cursors and vote. Nobody waits for anybody, two people who move the same card at once are told, and the board goes on if whoever keeps it closes the page. It runs in CI as `examples/board/run.ts`.

## The board

What is everybody's is a [shared thing](/guide/how-it-works#_4-shared-things-a-committee): you say what each change does, and the people's browsers keep it together.

```ts
import { joinWorld, presence, shared, turns, type WorldShared } from 'mesh2play';

type Card = { text: string; in: 'todo' | 'doing' | 'done' };
type Board = { cards: Record<string, Card> };
type Change = { add: string; text: string } | { move: string; from: Card['in']; to: Card['in'] };

const board = shared<Board, Change>({
  importance: 'high', // three keep it, if they are here
  spawn: () => ({ cards: {} }),
  step: (b, changes, _near, ctx) => {
    for (const a of changes) {
      const c = a.data;
      if ('add' in c && !b.cards[c.add] && c.text.length <= 200) b = { cards: { ...b.cards, [c.add]: { text: c.text, in: 'todo' } } };
      else if ('move' in c && b.cards[c.move]?.in === c.from) b = { cards: { ...b.cards, [c.move]: { ...b.cards[c.move]!, in: c.to } } };
      else ctx.refuse(a); // somebody moved it first
    }
    return b;
  },
});
```

A change says where the card was (`from`). If somebody moved it meanwhile, it is refused, and whoever made it hears `conflict` instead of undoing the other's work without a word:

```ts
const tasks: WorldShared<Board, Change> = world.shared('board');
const { outcome } = tasks.attempt('change', { move: 'c1', from: 'todo', to: 'doing' });
if ((await outcome) === 'conflict') toast('Someone moved it first');
tasks.onState((b) => render(b.cards));
```

## The vote

One move at a time, each person once, half a minute: that is [`turns`](/guide/turns).

```ts
type Ballot = { asks: string | null; yes: string[]; no: string[]; closed: boolean };
type Vote = { ask: string } | { say: 'yes' | 'no' };

const ballot = turns<Ballot, Vote>({
  start: () => ({ asks: null, yes: [], no: [], closed: false }),
  turn: (b) => (b.closed ? null : 'anyone'),
  valid: (b, v, by) => ('ask' in v ? b.asks === null : b.asks !== null && ['yes', 'no'].includes(v.say) && ![...b.yes, ...b.no].includes(by)),
  apply: (b, v, by) => ('ask' in v ? { ...b, asks: v.ask } : { ...b, [v.say]: [...b[v.say], by] }),
  time: { ms: (b) => (b.asks === null ? undefined : 30_000), out: (b) => ({ ...b, closed: true }) },
});
```

## Together

```ts
const world = await joinWorld({
  hub: 'https://my-hub.example',
  game: { id: 'board', version: '1' },
  things: { board, ballot, cursor: presence<{ x: number; y: number }>({ rate: 20 }) },
  room: { join: code },
  identity: 'account', // people with an account, not guests
});
onmousemove = (e) => world.presence<{ x: number; y: number }>('cursor').set({ x: e.clientX, y: e.clientY });
```

## Keeping it

A room's things live while somebody is in it. Its owner keeps the board on the hub, in a space only they can write ([who may write](/recipes/shared-world#who-may-write)), and opens it with what was kept:

```ts
const space = `player:${world.account}`;
const kept = await world.hub.sharedGet(space, 'board');              // { version, data }
await world.hub.sharedPut(space, 'board', kept.version, tasks.state); // on each change, once a second at most
```

A text that several people write at once needs another kind of thing, which merges what each one wrote, also offline: `doc`, for 0.6. Until then, one person at a time edits a card (`lead` hands it over), or plug in a library made for it over [`world.topic`](/guide/open-world#something-many-follow-a-boss-a-scoreboard-a-document) with `ordered`.
