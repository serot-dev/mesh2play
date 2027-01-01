# @mesh2play/proof

Proof-of-Play for Mesh2Play: what makes verifiable what somebody else ran. Ed25519 signatures, receipts and their batches, private draws (RFC 9381 VRF), sealed randomness, Merkle checkpoints, votes, audits, disputes by bisection, bonds and reputation.

```bash
npm i @mesh2play/proof
```

```ts
import { arbitrateStep, findDivergence, resolveSortition, tallyVotes } from '@mesh2play/proof';

const judges = resolveSortition(tickets, { beacon, match, epoch }, 3, weightOf);   // nobody knew in advance
const verdict = tallyVotes(judges.map((t) => t.node), signedCheckpoints);
const { tick } = await findDivergence(agreed, disputed, honest, suspect); // log2(n) rounds
```

Docs: [English](https://serot-dev.github.io/mesh2play/packages/proof) · [Español](https://serot-dev.github.io/mesh2play/es/packages/proof) · [GitHub](https://github.com/serot-dev/mesh2play) · MIT

---

Mesh2Play 0.5.1 · developed by Serot.Dev · MIT License
