---
description: "Tres jueces sorteados en privado ejecutan la misma pelea y descubren quién cambió el resultado: Proof-of-Play, paso a paso."
---
# Jueces, paso a paso

Dos jugadores luchan contra slimes por oro, y tres jueces sorteados en privado ejecutan la misma pelea. Uno de ellos le suma 5.000 de oro a un jugador en el tick 137. `examples/judges/run.ts` enseña cómo se descubre, con las piezas de [`@mesh2play/proof`](/es/packages/proof).

La mayoría de los juegos nunca necesitan esto: sus [comités](/es/guide/things#cosas-compartidas-de-todos) ya se comprueban entre sí, y [Proof-of-Play](/es/guide/proof-of-play) dice quién firma qué. Es para un juego que quiera sus propios jueces entre muchos jugadores.

## Pruébalo en tu navegador

Pulsa **Ejecutar**: es el mismo código que `examples/judges`, empaquetado para el navegador. No se instala nada.

<Demo src="/demos/judges.html" code="examples/judges/run.ts" title="Jueces, paso a paso" :height="560" />

```
1) Judges (drawn in private): node5, node8, node9
2) 400 signed player inputs accepted
3) Checkpoint votes:
   tick 50: agreed=true dissenters=—
   tick 100: agreed=true dissenters=—
   tick 150: agreed=true dissenters=node9
   tick 200: agreed=true dissenters=node9
4) They part at tick 138, found in 5 rounds · run again, that tick says node5 is right
5) node9 slashed 300 gold · may judge again: false
6) Receipt of 5295 gold: pending_audit → audit confirmed → final
7) Phone checks player 1's purse against the checkpoint root with 4 hashes: true
```

(Los nombres de los nodos cambian en cada ejecución: las claves son aleatorias.)

## Los pasos en código

```ts
// 1. El sorteo: cada jugador saca su papeleta, y nadie sabe quién juzga hasta que se enseñan
const draw = { beacon: beaconValue, match: denId, epoch };
const tickets = nodes.map((n) => sortitionTicket(n.secretKey, n.publicKey, draw, rep.weight(n.publicKey)));
const judges = resolveSortition(tickets, draw, 3, (pk) => rep.weight(pk));

// 2. Los jugadores firman cada acción
const env = signInput(player.secretKey, player.publicKey, seq, tick, { player: 1, hit: slimeId });
ledger.accept(env, tick);

// 3. Cada 50 ticks cada juez firma la raíz de Merkle del estado
signCheckpoint(sk, pk, { sector: denId, tick, state: snapshotMerkleRoot(sim.snapshot()), inputs: hashValue(inputs), prev: '' });
tallyVotes(judgeIds, votes);

// 4. Dos difieren: el primer tick en que se separan, y solo ese ejecutado de nuevo
const { tick: first } = await findDivergence(100, 150, honest, suspect);
arbitrateStep(new Den(beaconValue), suspect.snaps[first - 1], honest.hashes[first - 1], inputs[first - 1], { a, b });

// 5. El que mintió pierde su fianza y su reputación
bonds.slash(liar, 300, `lied at tick ${first}`);
rep.record(liar, 'caught');

// 6. Un recibo que vale mucho espera a que otro lo ejecute, sin decirle la respuesta
evaluateReceipt(receipt, sigs, judgeIds, { auditAboveValue: 300 });
judgeAudit(task, answerAudit(sk, pk, task.id, runAudit(new Den(beaconValue), blindAuditTask(task))));

// 7. Un móvil comprueba una entidad sin ejecutar nada
verifyMerkleProof(receipt.checkpoint, leaves[i], tree.proof(i));
```

El botín de la guarida usa `new Rng(seedFrom(beaconValue, slimeId, tick))`: ningún juez pudo elegir ni saber un drop antes de que el faro dijera su número.

## Ejecútalo en tu ordenador

Con Node 20 o posterior, en una copia del repositorio:

```bash
npm ci && npm run build   # una vez
npx tsx examples/judges/run.ts
```
