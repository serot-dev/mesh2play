---
description: "Things done in turns or one move at a time: chess, cards, a quiz, a vote, a round of talks. Rules checked on every screen, your move shown at once, and a time per turn."
---
# In turns

Chess, cards, a quiz, a vote, whose turn it is to speak in a meeting: some things change one move at a time, each one on what the one before left. `turns` is a [shared thing](/guide/things#shared-things-everybody-s) made for that. You write the rules; the players' screens keep it, with no server of yours in it.

```ts
import { joinWorld, turns } from 'mesh2play';

type Table = { seats: string[]; pile: number[]; next: number };
type Play = { sit: true } | { card: number };

const table = turns<Table, Play>({
  start: () => ({ seats: [], pile: [], next: 0 }),
  // Whose turn it is: a player, several, anyone, or nobody (null: it is over).
  turn: (t) => (t.seats.length < 2 ? 'anyone' : t.pile.length < 10 ? t.seats[t.next]! : null),
  // Whether this player may make this move.
  valid: (t, m, by) => ('sit' in m ? !t.seats.includes(by) : t.seats.length === 2 && Number.isInteger(m.card)),
  // The table after it.
  apply: (t, m, by) => ('sit' in m ? { ...t, seats: [...t.seats, by] } : { ...t, pile: [...t.pile, m.card], next: 1 - t.next }),
  // Half a minute each; then the turn passes.
  time: { ms: 30_000, out: (t) => ({ ...t, next: 1 - t.next }) },
});

const world = await joinWorld({ hub: 'https://my-hub.example', app: { id: 'cards', version: '1' }, things: { table }, room: { create: { type: 'party' } } });
const game = world.turns<Table, Play>('table');

game.play({ sit: true });
game.onState(() => draw(game.state, game.mine, game.left));
game.onMove(({ by, move }) => animate(by, move));
const { outcome } = game.play({ card: 7 }); // on this screen already
if ((await outcome) !== 'confirmed') toast('Someone moved first');
```

<Drawing name="turns" />

## What happens to a move

1. **It shows on its player's screen at once.** One the rules refuse there already is not sent: `outcome` is `conflict`. `game.may(move)` asks without moving, to light up what can be played.
2. **It runs on the others within a tick** (100 ms, `tickMs`) and the trip there. The committee runs moves one by one, in the order they were made, each checked with `turn` and `valid` on the table the one before left.
3. **`outcome` says how it went:** `confirmed`, `conflict` (the rules refused it, or another player moved first) or `undone` (it never got there). Unless confirmed, it is no longer shown.

A second click, or an answer to the question before, is refused by itself: a move is only for the turn it was made in.

If whoever leads the table goes, another player carries on from the last move, and no move is lost or run twice. A player that arrives in the middle gets the table as it is.

## The time

`time.ms` is what a turn lasts, and `time.out` what happens when nobody moved: the turn passes, a card is played for them, they lose. A player that closed the page stops nobody.

- **Each move starts the clock again.** When several choose at once (a quiz), it is the question's: it starts when a player gets the turn that did not have it.
- **A move in the last moment counts:** half a second more is waited for those on their way. `game.left` is what to show, 0 once it is over.
- **A chess clock:** `ms` may come from the table, and `apply` is told how long the turn took (`ctx.spent`): `ms: (t) => t.bank[t.next]`. Points for answering soon come from there too.

## Not only games

The same, for a decision a team takes together: everyone votes at once, and each vote counts once.

```ts
type Ballot = { who: string[]; yes: number; no: number };

const ballot = turns<Ballot, { in: true } | { vote: 'yes' | 'no' } >({
  start: () => ({ who: [], yes: 0, no: 0 }),
  turn: () => 'anyone',
  valid: (b, m, by) => ('in' in m ? !b.who.includes(by) : b.who.includes(by) && ['yes', 'no'].includes(m.vote)),
  apply: (b, m, by) => ('in' in m ? { ...b, who: [...b.who, by] } : { ...b, who: b.who.filter((p) => p !== by), [m.vote]: b[m.vote] + 1 }),
});
```

## Good to know

- **The rules run on every screen** and must give the same everywhere: nothing from outside them (`Math.random`, the date), as in any `step` ([Determinism and chance](/guide/determinism)). `apply` gives a new state; the one it gets is frozen.
- **Check the move in `valid`,** its shape too: a cheat can send anything. A move the rules break with is refused, and the rest go on.
- **Dice:** `ctx.random()` in `apply` gives the same on every screen, and what a player sees at once is what comes out. A player with a modified client can work out its next number just before it moves (nobody's further ahead). When that matters, use [randomness nobody can know](/guide/determinism).
- **Hidden cards:** the table is seen by all who play. Keep a hand in an [own thing](/guide/things#own-things-one-owner) with `visibleTo`, and put on the table only what is played.
- **It is kept while somebody is there.** In the open world, `sleep` keeps it on the hub when everybody goes. Games played over days, a move now and then, are for 0.6.
- **Everything of a shared thing works:** `gives` (what the winner gets), `importance`, `fair` (who pressed first), `crowd` (thousands watching). `game.thing` is the thing underneath: its leader, its members, whether it is `provisional`.

## Try it

`examples/judges` and `examples/board` use turns; the vote of [the task board](/guide/board#the-vote) is one, whole. Run it: `npx tsx examples/board/run.ts`.

## If something fails, and what next

- Everything answers `conflict`: `turn` or `valid` says no. Try it with `game.may(move)`.
- Next: [rooms and matchmaking](/guide/rooms), [what lasts](/guide/shared-world).
