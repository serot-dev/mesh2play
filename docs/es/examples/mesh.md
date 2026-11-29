<script setup>
import { withBase } from 'vitepress';
</script>

# Modo Mesh

`examples/mesh/run.ts` ejecuta el flujo completo de [Proof-of-Play](/es/guide/mesh-mode) en un sector pequeño donde dos jugadores luchan contra slimes por oro. El tercer miembro del tribunal se suma 5000 de oro en secreto en el tick 137.

## Pruébalo en tu navegador

Pulsa **Ejecutar**: es el mismo código que `examples/mesh`, empaquetado para el navegador. No se instala nada.

<iframe :src="withBase('/demos/mesh.html?lang=es')" loading="lazy" style="width:100%;height:560px;border:0;border-radius:12px;background:#0a0d14" title="Pruébalo en tu navegador"></iframe>

```
1) Tribunal (private VRF sortition): node8, node1, node5
2) 400 signed player inputs accepted
3) Checkpoint votes:
   tick 50: agreed=true dissenters=—
   tick 100: agreed=true dissenters=—
   tick 150: agreed=true dissenters=node5
   tick 200: agreed=true dissenters=node5
4) Bisection: first divergent tick 138 found in 5 rounds · arbitration says node8 is right
5) node5 slashed 300 gold · can host again: false
6) Receipt of 337 gold: pending_audit → audit confirmed → final
7) Phone checks player 1's purse against the checkpoint root with 4 hashes: true
```

(Los nombres de los nodos cambian en cada ejecución: las claves son aleatorias.)

## Los pasos en código

```ts
// 1. Sorteo privado: cada nodo saca su propia papeleta VRF
const tickets = nodes.map((n) => sortitionTicket(n.secretKey, n.publicKey, beaconValue, sectorId, epoch, rep.weight(n.publicKey)));
const tribunal = resolveSortition(tickets, beaconValue, 3, (pk) => rep.weight(pk));

// 2. Los jugadores firman cada acción
const env = signInput(player.secretKey, player.publicKey, seq, tick, { player: 1, hit: slimeId });
ledger.accept(env, tick);

// 3. Cada 50 ticks: checkpoints firmados con la raíz Merkle del snapshot
signCheckpoint(sk, pk, { sector, tick, state: snapshotMerkleRoot(sim.snapshot()), inputs: hashValue(inputs), prev: '' });
tallyVotes(memberIds, votes);

// 4. Disputa: encontrar el primer tick malo y repetir solo ese
const { tick: first } = await findDivergence(100, 150, honest, suspect);
arbitrateStep(new Sector(beaconValue), suspect.snaps[first - 1], honest.hashes[first - 1], inputs[first - 1], { a, b });

// 5. Castigar
bonds.slash(cheater, 300, `lied at tick ${first}`);
rep.record(cheater, 'caught');

// 6. Recibo valioso → auditoría → definitivo
evaluateReceipt(receipt, sigs, memberIds, { auditAboveValue: 300 });
judgeAudit(task, answerAudit(sk, pk, task.id, runAudit(new Sector(beaconValue), task)));

// 7. Un móvil verifica una entidad sin repetir nada
verifyMerkleProof(receipt.checkpoint, leaves[i], tree.proof(i));
```

El botín del sector usa **azar sellado**: `new Rng(seedFrom(beaconValue, slimeId, tick))`, así que ningún nodo pudo elegir ni prever un drop.

## Ejecútalo en tu ordenador

Con Node 20 o posterior, en una copia del repositorio:

```bash
npm ci && npm run build   # una vez
npx tsx examples/mesh/run.ts
```
