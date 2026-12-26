# @mesh2play/verified

Verified P2P for Mesh2Play: every player runs what it controls and sees it at once; nobody waits for anybody. The others are predicted exactly between their input changes, corrections are smoothed, a player who drops moves on as an Echo for a moment, and one who leaves its screen (a locked phone) stops on every screen at once. What many share is kept by a small committee that goes on when its leader leaves. Also rollback for one-on-one games, and replication by changes for games with a server of their own.

```bash
npm i @mesh2play/verified
```

```ts
import { VerifiedWorld, own } from '@mesh2play/verified';

const runner = own<{ x: number; vx: number }, number>({
  idle: 0,
  spawn: () => ({ x: 0, vx: 0 }),
  step: (r, dir) => ({ vx: dir * 4, x: r.x + r.vx }),
});
const world = new VerifiedWorld({ me, links, things: { runner } });
world.move(1);   // mine: at once
world.frame();   // from the game loop; never waits
for (const r of world.view<{ x: number }>('runner').values()) draw(r.state.x, r.echo);
```

Docs: [English](https://serot-dev.github.io/mesh2play/packages/verified) · [Español](https://serot-dev.github.io/mesh2play/es/packages/verified) · [GitHub](https://github.com/serot-dev/mesh2play) · MIT

---

Mesh2Play 0.5.0 · developed by Serot.Dev · MIT License
