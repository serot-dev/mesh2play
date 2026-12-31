---
description: "Your first collaborative app with Mesh2Play: a team's task board with everybody's cursors and a vote."
---
# Your first collaborative app

Mesh2Play is not only for games. Here a team shares a task board: they add cards, move them, see each other's cursors and vote. Nobody waits for anybody, two people who move the same card at once are told, and the board goes on if whoever keeps it closes the page. The tests follow this page to the letter, in two browsers.

<Drawing name="things" />

The board and the vote are **shared**; each cursor is its **owner's**. [Kinds of things](/guide/things) says why.

## The folder

The same as in [your first game](/guide/quick-start#_1-install): install it, and leave `hub.ts` running. Then this page, and a new `main.ts`:

```html
<!-- index.html -->
<!doctype html>
<meta charset="utf-8">
<title>Our board</title>
<form><input placeholder="A new task"> <button>Add</button></form>
<ul></ul>
<p id="vote"><b></b> <button value="yes">Yes</button> <button value="no">No</button> <output></output></p>
<script type="module" src="/main.ts"></script>
```

## The board

What is everybody's is a [shared thing](/guide/things#shared-things-everybody-s): you say what each change does, and the people's browsers keep it together.

```ts
// main.ts
import { joinWorld, presence, shared, turns } from 'mesh2play';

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

A change says where the card was (`from`). If somebody moved it meanwhile, it is refused, and whoever made it hears `conflict` instead of undoing the other's work without a word.

## The vote

One move at a time, each person once, half a minute: that is [`turns`](/guide/turns).

```ts
// main.ts, continued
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
// main.ts, continued
const invited = location.hash.slice(1);
const world = await joinWorld({
  hub: 'http://localhost:8080',
  app: { id: 'board', version: '1' },
  things: { board, ballot, cursor: presence<{ x: number; y: number }>({ rate: 20 }) },
  room: invited ? { join: invited } : { create: { type: 'party', visibility: 'private' } },
});
location.hash = world.room!.code;
const $ = <T extends HTMLElement>(what: string) => document.querySelector<T>(what)!;

// The cards: a click moves one to the next column.
const NEXT = { todo: 'doing', doing: 'done', done: 'todo' } as const;
const tasks = world.shared<Board, Change>('board');
$('form').onsubmit = (e) => {
  e.preventDefault();
  tasks.act('change', { add: crypto.randomUUID(), text: $<HTMLInputElement>('input').value });
};
tasks.onState((b) => $('ul').replaceChildren(...Object.entries<Card>(b.cards).map(([id, card]) => {
  const li = document.createElement('li');
  li.textContent = `${card.text}: ${card.in}`; // textContent, never innerHTML: somebody else wrote it
  li.onclick = async () => {
    const { outcome } = tasks.attempt('change', { move: id, from: card.in, to: NEXT[card.in] });
    if ((await outcome) === 'conflict') alert('Somebody moved it first');
  };
  return li;
})));

// The vote: whoever comes first asks.
const vote = world.turns<Ballot, Vote>('ballot');
vote.onState((b) => {
  $('#vote b').textContent = b.asks ?? '';
  $('#vote output').textContent = `${b.yes.length} / ${b.no.length}`;
});
vote.play({ ask: 'Do we release on Friday?' });
for (const say of ['yes', 'no'] as const) $(`button[value=${say}]`).onclick = () => vote.play({ say });

// Everybody's cursors.
const cursors = world.presence<{ x: number; y: number }>('cursor');
onmousemove = (e) => cursors.set({ x: e.clientX, y: e.clientY });
const marks = new Map<string, HTMLElement>();
requestAnimationFrame(function draw() {
  for (const [who, at] of cursors.others) {
    const mark = marks.get(who) ?? document.body.appendChild(Object.assign(document.createElement('i'), { textContent: '●' }));
    marks.set(who, mark);
    Object.assign(mark.style, { position: 'fixed', pointerEvents: 'none', left: `${at.x}px`, top: `${at.y}px` });
  }
  for (const [who, mark] of marks) if (!cursors.others.has(who)) { mark.remove(); marks.delete(who); }
  requestAnimationFrame(draw);
});
```

Start the page with `npx vite`, open `http://localhost:5173`, and copy its whole address into a private window: that is the second person. For a real team, `identity: 'account'` in `joinWorld` lets in only people [with an account](/guide/accounts).

## Keeping it

A room's things live while somebody is in it. Its owner keeps the board on the hub, in a space only they can write ([who may write](/guide/shared-world#who-may-write)), and opens it with what was kept:

```ts
const space = `player:${world.account}`;
const kept = await world.hub.sharedGet(space, 'board');              // { version, data }
await world.hub.sharedPut(space, 'board', kept.version, tasks.state); // on each change, once a second at most
```

A text that several people write at once needs another kind of thing, which merges what each one wrote, also offline: `doc`, for 0.6. Until then, one person at a time edits a card (`lead` hands it over), or plug in a library made for it over [`world.topic`](/guide/open-world#what-one-person-sends-to-hundreds-a-talk-a-commentary) with `ordered`.

## Try it

A whiteboard shared by two people, made with the same pieces:

<Demo src="/demos/whiteboard.html" title="Collaborative whiteboard" code="examples/whiteboard/run.ts" />

## If something fails, and what next

- Somebody moves a card and it goes back: another person moved it first (`conflict`). It is what must happen; tell them.
- They do not see each other: [When something fails](/guide/troubleshooting).
- Next: [decide in turns](/guide/turns), [voice](/guide/voice), [accounts](/guide/accounts).
