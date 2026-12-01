# World boss over elastic sectors

`examples/worldboss` is a raid of players against one boss in a shared open world. As the crowd gathers, the world splits into [elastic sectors](/guide/sectors), each simulated by its own player host; players crossing a border are handed over; the boss drops chests that everyone rushes to pick up. Every hit is checked: the damage the boss took equals the damage the heroes dealt, and every chest is picked up exactly once.

<Shot src="/examples/worldboss-crowd.png" alt="Tick 600: the truth on the left, next to what three players see">

**What you see:** tick 600 of the example: the truth on the left, next to what three players see.

**Legend:** the left panel, *Truth*, is the real state of the world; each other panel is what that player's screen shows. Solid lines: sector borders (each sector is simulated by one player's device). Coloured dots: heroes (one colour per hero, only to tell them apart). Red disc with a bar: the boss and its health. Orange circle: the boss's area attack. Yellow squares: chests. White ring: the player being watched; on its screen, a dashed white ring is another watched player. Dashed square (Truth only): a watched player's area of interest, the part of the world its screen receives.

**Notice:** each screen draws only what is near its player, a little behind in time and smoothed, which is why the dots differ slightly from the truth.

</Shot>

<Shot src="/examples/worldboss-chests.png" alt="After the kill: the chests on the ground and the rush to pick them up">

**What you see:** after the kill: the chests (yellow squares) on the ground and the players rushing to pick them up.

**Notice:** every screen shows the same chests in the same places.

</Shot>

## Try it in your browser

Press **Run it**: 60 players, the same code as `examples/worldboss`, bundled for the browser. It takes a few seconds and draws the frames when it ends.

<Demo src="/demos/worldboss.html" code="examples/worldboss/worldboss.ts" title="World boss over elastic sectors" :height="760" />

**Why does a hero show on one player's screen and not on another's?** Each player only receives what is inside its **area of interest**: the dashed square around it in its own panel (in the truth panel, one square per watched player). A hero near the edge of one player's square is sent to that player and not to the others, whose squares do not reach it. That is what keeps the traffic small with thousands of players, and in a game each screen only draws a view smaller than the square, so the edge is never seen. The sectors decide which device simulates each hero; the area of interest decides who receives it.

## Run it yourself

With Node 20 or newer, in a copy of the repository:

```bash
npm ci && npm run build   # once
npx tsx examples/worldboss/run.ts 2000   # number of players; writes the frames to examples/worldboss/frames/
```

With 2,000 players it also reports the latency, the bandwidth per player and the upload of the busiest host. For thousands in one spot, see [crowd shards](/guide/sectors#thousands-in-one-spot-crowd-shards).
