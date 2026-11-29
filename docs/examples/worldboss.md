<script setup>
import { withBase } from 'vitepress';
</script>

# World boss over elastic sectors

`examples/worldboss` is a raid of players against one boss in a shared open world. As the crowd gathers, the world splits into [elastic sectors](/guide/sectors), each simulated by its own player host; players crossing a border are handed over; the boss drops chests that everyone rushes to pick up. Every hit is checked: the damage the boss took equals the damage the heroes dealt, and every chest is picked up exactly once.

![Tick 600: the truth on the left, next to what three players see](/examples/worldboss-crowd.png)

![After the kill: the chests on the ground and the rush to pick them up](/examples/worldboss-chests.png)

On the left, the truth with the sector borders (dashed); then what three players see on their screens. Each one draws only what is near them, a little behind in time and smoothed, which is why the dots differ slightly.

## Try it in your browser

Press **Run it**: 60 players, the same code as `examples/worldboss`, bundled for the browser. It takes a few seconds and draws the frames when it ends.

<iframe :src="withBase('/demos/worldboss.html')" loading="lazy" style="width:100%;height:760px;border:0;border-radius:12px;background:#0a0d14" title="Try it in your browser"></iframe>

## Run it yourself

With Node 20 or newer, in a copy of the repository:

```bash
npm ci && npm run build   # once
npx tsx examples/worldboss/run.ts 2000   # number of players; writes the frames to examples/worldboss/frames/
```

With 2,000 players it also reports the latency, the bandwidth per player and the upload of the busiest host. For thousands in one spot, see [crowd shards](/guide/sectors#thousands-in-one-spot-crowd-shards).
