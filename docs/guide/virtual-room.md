---
description: "Your first online experience with Mesh2Play: a virtual room with avatars, slides everybody sees, applause and a countdown."
---
# Your first online experience

**You will have** a virtual room: people walk about it as avatars, somebody presents slides that everybody sees, the audience claps, and a countdown says when it starts. If the presenter's page closes, the slide stays and another person can go on. The tests follow this page to the letter, in two browsers.

<Drawing name="things" />

## The folder

The same as in [your first game](/guide/quick-start#_1-install): install it, and leave `hub.ts` running. Then this page, and a new `main.ts`:

```html
<!-- index.html -->
<!doctype html>
<meta charset="utf-8">
<title>The talk</title>
<h1></h1>
<p>
  <button id="present">Present</button> <button id="next">Next slide</button>
  <button id="clap">👏</button> <button id="hand">✋</button> <output></output>
</p>
<canvas width="600" height="300" style="border: 1px solid"></canvas>
<script type="module" src="/main.ts"></script>
```

## The four things in the room

```ts
// main.ts
import { joinWorld, own, presence, shared, type Action } from 'mesh2play';

// Each person's avatar: it is theirs, and moves at once.
type Avatar = { x: number; y: number };
const avatar = own<Avatar, { dx: number; dy: number }>({
  idle: { dx: 0, dy: 0 },
  spawn: () => ({ x: 0, y: 0 }),
  step: (a, i) => ({ x: a.x + i.dx, y: a.y + i.dy }),
});

// Who has a hand up: theirs too, with no rules.
const hand = presence<{ up: boolean }>({ rate: 2 });

// The stage is everybody's: who presents, which slide, how much applause.
type Stage = { presenter: string | null; slide: number; claps: number };
type Ask = { do: 'present' | 'next' | 'back' | 'leave' | 'clap'; after?: string };
const stage = shared<Stage, Ask>({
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
```

## Enter

```ts
// main.ts, continued
const invited = location.hash.slice(1);
const world = await joinWorld({
  hub: 'http://localhost:8080',
  app: { id: 'talks', version: '1' },
  things: { avatar, hand, stage },
  room: invited ? { join: invited } : { create: { type: 'party', visibility: 'private' } },
});
location.hash = world.room!.code;
const $ = <T extends HTMLElement>(what: string) => document.querySelector<T>(what)!;

const onStage = world.shared<Stage, Ask>('stage');
$('#present').onclick = async () => {
  const last = onStage.state.presenter;
  const gone = last !== null && last !== world.me && !world.players.includes(last); // their page closed
  if ((await onStage.attempt('ask', { do: 'present', ...(gone ? { after: last } : {}) }).outcome) === 'conflict') alert('Somebody is presenting');
};
$('#next').onclick = () => onStage.act('ask', { do: 'next' });
$('#clap').onclick = () => onStage.act('ask', { do: 'clap' });
$('#hand').onclick = () => world.presence<{ up: boolean }>('hand').set({ up: true });
onStage.onState((s) => ($('h1').textContent = `Slide ${s.slide + 1} · 👏 ${s.claps}`));

// The countdown is nobody's: it comes from the clock they share.
const countdown = world.ambient('countdown', { tickMs: 1000, at: (second) => ({ left: 60 - (second % 60) }) });
countdown.onState((c) => ($('output').textContent = `${c.left} s`));

const ways: Record<string, { dx: number; dy: number }> = {
  ArrowLeft: { dx: -5, dy: 0 }, ArrowRight: { dx: 5, dy: 0 }, ArrowUp: { dx: 0, dy: -5 }, ArrowDown: { dx: 0, dy: 5 },
};
onkeydown = (e) => { if (ways[e.key]) world.move(ways[e.key]!); };
onkeyup = () => world.move({ dx: 0, dy: 0 });

const canvas = $<HTMLCanvasElement>('canvas'), pen = canvas.getContext('2d')!;
requestAnimationFrame(function draw() {
  pen.clearRect(0, 0, canvas.width, canvas.height);
  const hands = world.presence<{ up: boolean }>('hand').others;
  for (const a of world.view<Avatar>('avatar').values()) {
    pen.fillStyle = a.owner === world.me ? 'royalblue' : 'tomato';
    pen.fillRect(a.state.x, a.state.y, 20, 20);
    if (hands.get(a.owner)?.up) pen.fillText('✋', a.state.x + 4, a.state.y + 36);
  }
  requestAnimationFrame(draw);
});
```

Start the page with `npx vite`, open `http://localhost:5173`, and copy its whole address into a private window: that is the second person. Close the window of whoever presents, and press *Present* in the other: it goes on from the same slide.

For more people, give your hub a bigger room type: `roomTypes: { hall: { max: 100, visibility: ['public', 'private'] } }`. Above 16 people each one links only with some of the others: give the avatar a `position` and `joinWorld` a `sight` ([big matches](/guide/big-matches)).

## Hear each other

[Voice by distance](/guide/voice) goes with this: the nearer somebody's avatar, the louder they sound. Walk with the arrows:

<Demo src="/demos/concepts/voice.html" title="Voice by distance" code="examples/concepts/voice/main.ts" />

## If something fails, and what next

- Somebody takes the stage from a presenter who is still there: `after` is the word of whoever asks. For a talk among people who do not know each other, let only the host pass it on.
- They do not see each other: [When something fails](/guide/troubleshooting).
- Next: [rooms and invitations](/guide/rooms), [chat](/guide/chat), [what lasts](/guide/shared-world).
