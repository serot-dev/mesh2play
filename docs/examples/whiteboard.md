<script setup>
import { withBase } from 'vitepress';
</script>

# Collaborative whiteboard (not a game)

Mesh2Play is not only for games. `examples/whiteboard/run.ts` is a shared drawing board for several users with different latencies:

## Try it in your browser

Press **Run it**: it is the same code as `examples/whiteboard`, bundled for the browser. Nothing is installed.

<iframe :src="withBase('/demos/whiteboard.html')" loading="lazy" style="width:100%;height:480px;border:0;border-radius:12px;background:#0a0d14" title="Try it in your browser"></iframe>

- Users send **operations** (`stroke`, `erase`); the `InputRelay` orders them into confirmed frames.
- Every client applies the same frames with one **deterministic reducer**, so every board ends identical.
- Each user sees their own strokes instantly (optimistic preview) and drops them from the preview once confirmed.
- Rules are enforced identically everywhere — here, users can only erase their own strokes.
- A late joiner just receives a snapshot.

```ts
function applyFrame(board: Board, frame: ConfirmedFrame<Op[]>) {
  for (const user of Object.keys(frame.inputs).sort()) {
    for (const op of frame.inputs[user]!) {
      if (op.kind === 'stroke' && op.points.length <= 500) board.strokes.push({ by: user, ...op });
      if (op.kind === 'erase' && board.strokes[op.index]?.by === user) board.strokes.splice(op.index, 1);
    }
  }
}
```

Output:

```
ana: 44 strokes · board hash 74bca8fd
ben: 44 strokes · board hash 74bca8fd
chloe: 44 strokes · board hash 74bca8fd
late joiner hash 74bca8fd
All boards identical: true
```

The same pattern fits shared editors, kanban boards, live polls, multiplayer forms or classroom tools. Add `@mesh2play/auth` for accounts and `@mesh2play/net` for transport, and you have a real-time collaborative app.

## Run it yourself

With Node 20 or newer, in a copy of the repository:

```bash
npm ci && npm run build   # once
npx tsx examples/whiteboard/run.ts
```
