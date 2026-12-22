---
description: "Modo Mesh y Proof-of-Play: los jugadores alojan el mundo del juego y no pueden hacer trampas con beneficio, con tribunales aleatorios, recibos firmados, auditorías y disputas."
---
# modo Mesh y Proof-of-Play

**modo Mesh** es la forma más exigente de [Anchored Mesh](/es/guide/anchored-mesh): un modo de alojamiento en el que **nodos de jugadores** simulan sectores del mundo, y **Proof-of-Play** es el protocolo que hace que hacer trampas no les compense. Un **hub** pequeño y opcional (PHP en cualquier hosting compartido, o Node/edge) guarda las cuentas, el faro de azar, los recibos y los castigos.

No es P2P puro: es *computación voluntaria verificada*, más parecida a los *optimistic rollups* que a una blockchain. El consenso es local (3 nodos por sector), así que es rápido; la verificación es asíncrona, así que no añade latencia.

::: info Estado
En la 0.5 no hay anfitriones de sector: cada jugador ejecuta sus propias cosas, y lo que comparten lo lleva un [comité](/es/guide/open-world#una-cosa-que-llevan-unos-pocos-un-boss-la-pelota-una-puerta) de los jugadores que hay. Las primitivas de esta página (`@mesh2play/trust`: sorteo, checkpoints, votos, disputas, auditorías) se están pasando a los comités en esta versión: los auditores ya vuelven a ejecutar los ticks de un comité y cuentan lo que difiere. Hasta entonces, lee "sector" abajo como "una cosa que lleva un comité".
:::

::: tip Recomendación
Lanza con servidor autoritativo y activa modo Mesh por fases cuando haya comunidad: primero auditores al azar, luego tribunales en zonas de poco valor. La misma simulación determinista funciona en ambos modos.
:::

## Las tres capas

```
            ┌─────────────────── Hub (pequeño, barato) ─────────────────────┐
            │ cuentas · faro · recibos · fianzas · reputación · disputas     │
            └───────────▲───────────────────────────────────▲───────────────┘
      recibos con       │                                   │ respuestas de
      quórum            │                                   │ auditoría
┌───────────────────────┴───────┐                ┌──────────┴──────────────────┐
│ Tribunal del sector (3 PCs)   │   exámenes     │ Auditores al azar (móviles y │
│ simulan y firman checkpoints  │ ─────────────▶ │ PCs, en segundo plano)       │
└───────────────────────────────┘                └──────────────────────────────┘
```

## El protocolo, paso a paso

### 1. Sorteo privado (VRF)

Cada nodo elegible calcula su propia papeleta con una [VRF](/es/packages/trust#vrf) (RFC 9381). Nadie sabe quién forma el tribunal hasta que se revelan las papeletas, así que sus miembros **no pueden ser sobornados ni atacados de antemano**. Ganan las puntuaciones más bajas; el peso sale de la reputación y la latencia.

```ts
const t = sortitionTicket(sk, pk, beaconValue, sectorId, epoch, myWeight);
const tribunal = resolveSortition(allTickets, beaconValue, 3, weightOf);
```

Reglas añadidas: un nodo nunca juzga el sector donde juega su propia cuenta, y los candidatos son de la misma región (`latencyWeight` favorece el ping bajo).

### 2. Entradas firmadas

Los jugadores firman cada acción. Un host no puede inventarse una acción ni repetir una antigua.

```ts
const env = signInput(playerSk, playerPk, seq++, tick, { t: 'hit', target });
ledger.accept(env, currentTick); // 'bad_signature' | 'replayed' | 'too_old' | 'too_far_ahead' | null
```

### 3. Azar sellado

Drops y golpes usan `seedFrom(beaconValue, entityId, tick)`. El valor del faro de una época solo se revela cuando empieza y cualquiera puede verificarlo contra el compromiso publicado.

### 4. Checkpoints y votaciones

Cada N ticks, cada miembro firma un checkpoint cuyo estado es la **raíz Merkle** del snapshot del sector. Los nodos honestos calculan exactamente la misma raíz.

```ts
const cp = { sector, tick, state: snapshotMerkleRoot(world.snapshot()), inputs: hashValue(inputs), prev };
const verdict = tallyVotes(members, votes.map((v) => signCheckpoint(sk, pk, v)));
```

Los jugadores reciben el estado del miembro **más rápido**; los votos se comparan en paralelo, así que no añaden latencia. Si un miembro se cae, otro ya tiene el estado; si caen todos, el sector vuelve a un servidor de respaldo.

### 5. Disputas por bisección

Cuando un miembro discrepa, el hub no repite minutos de partida. **Biseca**: «¿cuál era tu hash en el tick t?», partiendo la ventana por la mitad en cada ronda, hasta encontrar el primer tick divergente (`log₂(n)` rondas). Después repite **un solo tick**:

```ts
const { tick } = await findDivergence(agreedTick, disputedTick, honest, suspect);
arbitrateStep(sim, snapshotBefore, agreedHash, inputsOfTick, { a: hashA, b: hashB }); // → 'a' | 'b'
```

### 6. Recibos con firmeza según el valor

Los cambios de valor se convierten en recibos firmados por el tribunal. Poco valor: definitivos al instante. Mucho valor: **pendientes de auditoría** y no comerciables hasta confirmarse, así que un tramposo no puede blanquear botín.

### 7. Auditores al azar

Jugadores al azar reciben exámenes anónimos y los repiten en un Web Worker. Deben devolver **el hash que calculan** (no «OK»). Dos reglas más impiden las respuestas vagas o copiadas:
- **Exámenes a ciegas.** Los auditores reciben `blindAuditTask(tarea)`, sin el resultado declarado. La única forma de acertar es repetir la partida, y quien adivina simplemente no coincide con la mayoría honrada.
- **Compromiso y revelación.** Cuando las respuestas viajan por gossip público, cada auditor publica primero `commitAudit(…).commit` y la revelación después del plazo, así que nadie puede copiar una respuesta que todavía no ha visto. Las respuestas enviadas directamente al hub son privadas y no necesitan compromiso.

Los exámenes trampa con respuesta conocida pillan a un auditor aunque esté solo. Los trozos valiosos se auditan siempre.

```ts
const paraAuditor = blindAuditTask(tarea);                               // nunca envíes tarea.claimed
const { commit, reveal } = commitAudit(sk, pk, tarea.id, runAudit(sim, paraAuditor), salHex);
verifyReveal(commit, reveal) && judgeAudit(tarea, reveal);               // quien juzga guarda la tarea completa
shouldAudit(beaconValue, chunkId, 500, value, 1000); // 5 % base, siempre por encima de 1000
evasionProbability(100, 500);                       // ≈ 0,6 % tras 100 intentos de trampa
```

En móviles, los auditores pueden comprobar **una sola entidad** con una prueba Merkle en lugar de repetirlo todo.

### 8. Fianzas y reputación

Para alojar hay que bloquear parte de un depósito; si te pillan, se quema y se hunde tu reputación. Hacer trampas deja de compensar.

## Límites honestos

- **Masa crítica**: con pocos jugadores no hay nodos suficientes; empieza con los tuyos.
- **Privacidad (RGPD)**: WebRTC directo muestra las IPs; usa relays TURN o consentimiento explícito.
- **Uso del dispositivo**: ser nodo o auditor debe ser opcional, explicado y, a ser posible, recompensado.
- **Colusión masiva**: quien controle muchos nodos con reputación podría ganar un tribunal; el sorteo, las exclusiones, las auditorías, los miembros fantasma y las fianzas lo encarecen.
- **Detección diferida**: una trampa se deshace después de detectarse, no antes.

Míralo funcionando: [ejemplo de modo Mesh](/es/examples/mesh).
