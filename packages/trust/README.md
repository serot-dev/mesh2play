# @mesh2play/trust

Proof-of-Play for Mesh2Play: Ed25519 signatures, RFC 9381 VRF private sortition, sealed randomness, Merkle checkpoints, tribunals, receipts, audits, bisection disputes, bonds and reputation.

```bash
npm i @mesh2play/trust
```

```ts
import { sortitionTicket, resolveSortition, tallyVotes, findDivergence, arbitrateStep } from '@mesh2play/trust';

const tribunal = resolveSortition(tickets, beaconValue, 3, weightOf);   // nobody knew in advance
const verdict = tallyVotes(tribunal.map((t) => t.node), signedCheckpoints);
const { tick } = await findDivergence(agreed, disputed, honest, suspect); // log2(n) rounds
```

Docs: [English](https://serot-dev.github.io/mesh2play/packages/trust) · [Español](https://serot-dev.github.io/mesh2play/es/packages/trust) · [GitHub](https://github.com/serot-dev/mesh2play) · MIT

---

Mesh2Play 0.4.0 · developed by Serot.Dev · MIT License
