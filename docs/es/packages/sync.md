# @mesh2play/sync

Ocultar la latencia y ahorrar ancho de banda. Lee [Ocultar la latencia](/es/guide/latency) para saber cuándo usar cada pieza.

```bash
npm i @mesh2play/sync
```

## RollbackSession

Predicción/rollback para simulaciones deterministas.

```ts
import { RollbackSession, type RollbackSim } from '@mesh2play/sync';

class MiSim implements RollbackSim<State, Input> {
  snapshot() { ... } restore(s) { ... } step(inputs) { ... }   // o envuelve un World de @mesh2play/ecs
}

const session = new RollbackSession(new MiSim(), {
  players: ['a', 'b'], local: 'a', emptyInput: 0,
  inputDelay: 0,          // 0 = instantáneo; 1–2 ticks reducen rollbacks
  maxPrediction: 12,      // pararse antes que alejarse demasiado
  predict: (player, last) => last,
});

const sent = session.addLocalInput(input);            // envíalo al relay o a los pares
session.addRemoteInput('b', tick, input);             // P2P sin relay; false si se ignora (jugador desconocido, repetido, tick fuera de la ventana posible para un par real)
session.addConfirmedFrame(tick, entradasDeTodos);     // frames autoritativos (relay)
session.advance();                                    // rollback si hace falta + simula un tick
session.confirmedTick; session.stats;                 // { rollbacks, resimulatedTicks, stalls }
```

## InputRelay

Pieza de servidor para juegos con rollback o lockstep. Confirma ticks a ritmo fijo; un jugador que llega tarde recibe una entrada de respaldo en lugar de congelar a todos; gana la primera entrada (la historia no se puede reescribir).

```ts
const relay = new InputRelay({ emptyInput: 0, lateTicks: 2, maxAheadTicks: 30 });
relay.join('a'); relay.join('b');
relay.submit('a', tick, input);                 // desde la red
for (const frame of relay.confirmDue()) broadcast(frame); // cada tick del servidor: todos los ticks ya listos
```

## Reconciler

Predicción de cliente con estado autoritativo del servidor.

```ts
const me = new Reconciler(inicial, (estado, entrada) => siguienteEstado);
const seq = me.predict(entrada);
me.reconcile(estadoServidor, ackSeq);
me.state; me.corrections; me.unacknowledged;
```

## Replicator y ReplicaStore

Replicación por diferencias para cada cliente, con presupuesto de ancho de banda opcional.

En un canal **no fiable** (lo habitual para el estado del juego), usa `acks: true`. Los clientes devuelven `mirror.tick`, normalmente dentro de sus mensajes de entrada, y el host llama a `rep.ack()`. Cada paquete lleva todos los cambios que el cliente no ha confirmado, así que perder, duplicar o desordenar paquetes nunca hace perder estado. Está probado con un 40 % de pérdida, duplicados, desorden y confirmaciones perdidas. Sin `acks`, envía los paquetes por un canal fiable y ordenado.

**Reconexiones y cambios de host.** Empieza una sesión nueva para que el cliente nunca se quede con entidades que desaparecieron mientras tanto: el host llama a `rep.welcome(cliente, tick + 1)` y envía ese `fromTick` por un canal fiable; el cliente llama a `mirror.reset(fromTick)` y responde `ready` con él; el host llama a `rep.ready(cliente, fromTick)`. Entre medias no se envía nada al cliente, así que ningún estado nuevo puede llegar antes de su reset (probado en `examples/raid` con una caída del líder y un corte de 4,5 s).

```ts
const rep = new Replicator({ maxUpdates: 64, acks: true });
const packet = rep.build(clientId, tick, [[id, { x, y, hp }, distance], ...]);
// { tick, spawn?: [id, completo][], update?: [id, camposCambiados][], despawn?: id[] }
rep.ack(clientId, tickConfirmado);             // el cliente confirmó el paquete de ese tick
rep.build(clientId, tick, visible, 16);        // un presupuesto solo para este cliente (escucha a varios hosts)
rep.drop(clientId); rep.forget(entityId);

const mirror = new ReplicaStore();             // cliente
mirror.apply(packet);                          // → { spawned, updated, despawned }; los paquetes viejos o repetidos se ignoran
mirror.entities;                               // Map<id, estado>
mirror.tick;                                   // devuélvelo: es la confirmación
quantize(12.3456, 0.01);                       // 12.35: evita reenviar cambios minúsculos
```

[Referencia completa (inglés) →](/api/)

## DeltaCodec: paquetes en binario

Forma binaria sin estado de un `DeltaPacket`, segura en canales no fiables. Si das un tipo a los campos que envías a menudo, viajan sin nombres ni etiquetas. Para una multitud de 48 entidades que se mueven en cada tick ocupa alrededor de un tercio de lo que ocupa JSON (probado).

```ts
import { DeltaCodec } from '@mesh2play/sync';

const codec = new DeltaCodec({ x: { step: 0.25 }, y: { step: 0.25 }, hp: 'int', alive: 'bool', name: 'str' });
conn.send(codec.encode(packet), { reliable: false });   // host
mirror.apply(codec.decode(bytes));                       // cliente: lanza RangeError si la entrada está mal formada
```

Tipos de campo: `'int'` (varint), `{ step }` (número cuantizado), `'f32'`, `'f64'`, `'bool'`, `'str'`. Los campos que no están en el esquema también funcionan; llevan su nombre. Los dos lados deben usar el mismo esquema, así que versiónalo con tu juego.

Lo que un par hostil no puede enviar: NaN o ±Infinito, un campo llamado `__proto__`, ids de entidad o ticks por encima de 2^53, UTF-8 no válido, ni más de `maxEntities` / `maxFields` (4096 / 64). El decodificador los rechaza, y el núcleo en Rust rechaza exactamente los mismos paquetes (fuzzing diferencial en `native/test.sh`). `ReplicaStore.apply` también comprueba los paquetes JSON y lanza un `TypeError` sin cambiar nada.

`RollbackSession` además saca a un jugador desde un tick (`retire`), dice hasta dónde se conocen las entradas de cada jugador (`knownUntil`), da el estado asentado para comprobar desincronizaciones (`settledState`) y sigue desde el estado de otra pantalla (`resync`, guardando `history` ticks de entradas). `Netplay` los usa; mira [Online tan fácil como en local](/es/recipes/netplay).
