# @mesh2play/proof

Las piezas que hacen **verificable** lo que ejecutó otro: firmas, recibos, sorteos privados, votos y auditorías. Para qué sirven juntas: [Proof-of-Play](/es/guide/proof-of-play).

```bash
npm i @mesh2play/proof
```

Criptografía: Ed25519, SHA-256 y SHA-512 de [`@noble`](https://paulmillr.com/noble/) (auditadas, sin dependencias, navegador y Node).

## Claves y firmas

```ts
const { publicKey, secretKey } = generateKeyPair();
const sig = signValue(secretKey, { gold: 10 });   // firma el JSON canónico
verifyValue(publicKey, { gold: 10 }, sig);        // true
hashValue(snapshot);                              // SHA-256 hex
```

## VRF

ECVRF-EDWARDS25519-SHA512-TAI ([RFC 9381](https://www.rfc-editor.org/rfc/rfc9381)), verificada contra los vectores de prueba oficiales del RFC.

```ts
const { output, proof } = vrfProve(secretKey, 'cualquier entrada');
vrfVerify(publicKey, 'cualquier entrada', proof);   // → output, o null
```

## Sorteo privado

```ts
const ticket = sortitionTicket(sk, pk, beaconValue, matchId, epoch, weight);
verifyTicket(ticket, beaconValue, weightOf);
const jueces = resolveSortition(tickets, beaconValue, 3, weightOf); // puntuaciones válidas más bajas
latencyWeight(pesoBase, measuredRtt(rttsDeJugadores), 60); // favorece nodos cercanos (RTT medido por otros)
shadowMembership(beaconValue, matchId, 500); // ¿se cuela en secreto un juez tuyo? (5 %)
selectTribunal(beaconValue, matchId, candidatos, { size: 3, region: 'eu', excludeAccounts }); // variante pública
```

## Entradas firmadas

```ts
const env = signInput(secretKey, publicKey, seq, tick, { t: 'move', dir: 2 });
const ledger = new InputLedger({ maxPastTicks: 20, maxFutureTicks: 10 });
ledger.accept(env, currentTick);  // null | 'malformed' | 'bad_signature' | 'replayed' | 'too_old' | 'too_far_ahead'
```

## Faro de azar sellado

```ts
const beacon = HashChainBeacon.create(100_000);         // hub: guarda el secreto
publicar(beacon.commitment);
const v = new BeaconVerifier(commitment);                // cada nodo (un valor puede saltar como mucho 100.000 épocas: maxGap)
v.accept(epoch, beacon.reveal(epoch));                   // verifica sin conocer el secreto
```

## Checkpoints y pruebas Merkle

```ts
const chain = new CheckpointChain(matchId);
const cp = chain.append(tick, snapshotMerkleRoot(world.snapshot()), entradasDesdeElAnterior);
CheckpointChain.verify(chain.items);       // detecta cualquier cambio del pasado

const leaves = snapshotLeaves(world.snapshot());   // [meta, [idEntidad, {componente: datos}], ...]
const tree = new MerkleTree(leaves);
verifyMerkleProof(tree.root, leaves[i], tree.proof(i));   // comprobar UNA entidad
```

## Votaciones

```ts
const voto = signCheckpoint(nodeSk, nodePk, cp);
tallyVotes(idsMiembros, votos);   // { agreed, winner, majority, dissenters, invalid }
```

## Recibos

```ts
const r: Receipt = { kind: 'loot', player, data: { item: 'crown' }, sector, tick, checkpoint: cpId, value: 5000 };
evaluateReceipt(r, miembros.map((m) => signReceipt(m.sk, m.pk, r)), idsMiembros, { auditAboveValue: 1000 });
// { status: 'final' | 'pending_audit' | 'rejected', signers }
```

## Auditorías y disputas

```ts
const computed = runAudit(new MiPelea(), task);                  // auditor (Web Worker)
const ciega = blindAuditTask(task);                                  // lo que recibe el auditor: sin hash declarado
commitAudit(sk, pk, task.id, computed, salHex);                    // { commit, reveal } para respuestas por gossip; verifyReveal(commit, reveal)
judgeAudit(task, answerAudit(sk, pk, task.id, computed));         // 'confirmed' | 'disputed' | ...
judgeAudit(examenTrampa, answer, verdadConocida);                 // 'auditor_failed_canary'
shouldAudit(beaconValue, chunkId, 500, valor, 1000);
evasionProbability(100, 500);                                     // ≈ 0,006

const { tick } = await findDivergence(tickAcordado, tickDisputado, parteA, parteB); // log2(n) rondas
arbitrateStep(sim, snapshotAnterior, hashAcordado, entradasDelTick, { a, b });      // 'a' | 'b' | 'neither' | 'bad_snapshot'
```

## Fianzas y reputación

```ts
const bonds = new BondLedger();
bonds.deposit(node, 1000); bonds.lock(node, 300, 'partida 12');
bonds.slash(node, 300, 'mintió en el tick 138'); bonds.release(node, 300);

const rep = new ReputationBook({ agree: 1, caught: -1000, minToJudge: 100, max: 10000 });
rep.record(node, 'caught'); rep.canJudge(node); rep.weight(node);
```

[Referencia completa (inglés) →](/api/)

## Faro drand

Verifica sin conexión los faros de la League of Entropy (esquema `bls-unchained-g1-rfc9380`, quicknet por defecto). Probado con una ronda real.

```ts
const drand = new DrandVerifier();       // o new DrandVerifier({ publicKey, genesisTime, period })
drand.verify({ round, randomness, signature }); // → randomness, o null
drand.roundAt(Date.now());
```

## Loot sellado y cadenas de intentos

```ts
const rng = sealedRng(semillaDelHub, 'jefe', 7);  // mismo botín siempre
const chain = new AttemptChain(ultimoCheckpoint);
chain.append(tick, accion);                       // → hash de la cabeza
chain.syncRequest();                              // → POST /v1/offline/sync
AttemptChain.verify(registro, cabeza);            // detecta manipulación
```

En Node ≥ 22.3, `verifyValue` usa Ed25519 nativo de OpenSSL (~10 veces más rápido); en todas partes aplica las reglas estrictas del RFC 8032 para que navegador, Node y PHP/libsodium coincidan en cada firma. En un juego, `verifyValueLater(publicKey, value, signature)` contesta lo mismo como promesa, con la criptografía del propio navegador, fuera del hilo de la página: en Chrome cada comprobación retiene la página 0,001 ms en vez de 0,44 ms, y contesta en menos de 0,1 ms. Un navegador sin Ed25519 comprueba como `verifyValue`.

## Lotes de recibos

```ts
batchHeader(receipts);                       // { t: 'mesh2play-batch', root, count }
signBatch(sk, pk, receipts);                 // una firma para todo el lote
evaluateBatch(receipts, sigs, members, { auditAboveValue: 1000 }); // { root, statuses, signers }
new MerkleTree(receipts).proof(i);           // demuestra que un recibo está en un lote firmado
```

### ReceiptBatcher

Para jueces que firman muchos recibos: los encola, los sella en lotes (iguales en cada juez, que ejecutó lo mismo) y reúne sus firmas hasta tener quórum.

```ts
const batcher = new ReceiptBatcher({ members, maxSize: 200, maxWaitMs: 10_000 });
batcher.add(receipt, now);
const sealed = batcher.seal(now);                        // misma raíz en todos los miembros
links.broadcast({ t: 'batch-sig', root: sealed.header.root, sig: signBatch(sk, pk, sealed.receipts) });
const ready = batcher.addSignature(root, sig);           // → quórum: hub.submitBatch(ready)
```

## Otras utilidades

| Export | Para qué sirve |
|---|---|
| `sha256(data)`, `publicKeyOf(secretKey)` | SHA-256 en hex, y la clave pública de una clave secreta. |
| `checkpointId`, `receiptId` | Id (hash) de un checkpoint o de un recibo. |
| `verifyInput`, `verifyCheckpoint`, `verifyAnswer` | Comprueban la firma de una acción, de un checkpoint o de una respuesta de auditoría. |
| `DEFAULT_REPUTATION` | Reglas de reputación por defecto: +1 acuerdo, −1000 pillado (demostrado), 100 para juzgar, máximo 10 000. |

[API completa (en inglés) →](/api/)
