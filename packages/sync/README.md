# @mesh2play/sync

Latency hiding for Mesh2Play: predict/rollback sessions (GGPO / Photon Quantum style), a tiny input relay, client reconciliation and per-client delta replication with a bandwidth budget.

```bash
npm i @mesh2play/sync
```

```ts
import { RollbackSession, InputRelay, Replicator } from '@mesh2play/sync';

const session = new RollbackSession(sim, { players: ['a', 'b'], local: 'a', emptyInput: 0 });
net.send(session.addLocalInput(buttons));          // your move is instant
session.addConfirmedFrame(frame.tick, frame.inputs); // rollback fixes wrong guesses
session.advance();
```

Docs: [English](https://serot-dev.github.io/mesh2play/packages/sync) · [Español](https://serot-dev.github.io/mesh2play/es/packages/sync) · [GitHub](https://github.com/serot-dev/mesh2play) · MIT

---

Mesh2Play 0.4.0 · developed by Serot.Dev · MIT License
