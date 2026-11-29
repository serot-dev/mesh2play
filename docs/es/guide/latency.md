# Ocultar la latencia

La luz tarda en viajar y los servidores y jugadores están lejos. `@mesh2play/sync` te da tres técnicas complementarias. Elige según el juego o combínalas.

| Técnica | Modelo | Ideal para | Sensación |
|---|---|---|---|
| **Predicción / rollback** | todos simulan a partir de entradas | duelos, arenas, partidas rápidas pequeñas, mazmorras en grupo | tus acciones son instantáneas; los errores remotos se corrigen sin que se note |
| **Reconciliación** | el servidor envía estado; el cliente se predice a sí mismo | MMOs, mundos grandes | tu personaje es instantáneo; los demás se interpolan |
| **Replicación por deltas** | el servidor envía solo cambios, por prioridad | cualquier juego con servidor autoritativo | ahorra ancho de banda; combínala con interpolación |

## Predicción / rollback (estilo GGPO / Photon Quantum)

```ts
const session = new RollbackSession(sim, { players: ['a', 'b'], local: 'a', emptyInput: 0 });

// cada tick
const sent = session.addLocalInput(readButtons());   // se aplica YA en tu pantalla
net.send({ t: 'input', ...sent }, { reliable: false });
session.advance();

// cuando la autoridad confirma un tick
session.addConfirmedFrame(frame.tick, frame.inputs);  // rebobina y re-simula si una predicción falló
```

Cómo funciona:

1. Tu entrada se aplica al momento (sin retraso).
2. Las entradas remotas se **predicen** (por defecto: «sigue haciendo lo mismo»).
3. Cuando llega la entrada real y es distinta, la sesión restaura el último snapshot correcto y re-simula hasta ahora, en un solo frame, sin que el jugador lo vea.
4. Si la predicción se adelanta demasiado (`maxPrediction`), la sesión se para un instante en lugar de divergir.

La simulación debe ser [determinista](/es/guide/determinism) e implementar `snapshot()`, `restore()` y `step(inputs)`; un `World` de `@mesh2play/ecs` hace las tres cosas.

### El relay

`InputRelay` es la pieza mínima de servidor: confirma un tick a ritmo fijo y sustituye una entrada que falte por una de respaldo, así **un jugador con mala conexión no congela a los demás**. Nunca ejecuta lógica de juego, así que apenas cuesta nada.

Pruébalo: el [duelo jugable con rollback](/es/examples/duel) te deja alternar entre rollback y la red clásica con retardo a la misma latencia.

## Reconciliación (MMOs con servidor autoritativo)

```ts
const me = new Reconciler(initialState, (s, dir) => moveOneTile(s, dir)); // la misma regla que el servidor
const seq = me.predict(dir);                 // te mueves al instante
net.send({ t: 'move', seq, dir });
// el servidor responde con su estado y la última entrada que procesó:
me.reconcile(msg.state, msg.ackSeq);         // reinicia y reaplica las entradas no confirmadas
```

## Replicación por deltas

```ts
const rep = new Replicator({ maxUpdates: 64 });                       // presupuesto por paquete
const packet = rep.build(clientId, tick, visible /* [id, estado, distancia] */);
if (packet) conn.send({ t: 'delta', ...packet });
```

- Las entidades nuevas se envían completas, las conocidas solo con los **campos que cambian** y las que desaparecen como ids.
- Con presupuesto, primero van las cercanas y las que más llevan esperando; el resto se pone al día en el siguiente tick.
- En el cliente, `ReplicaStore` reconstruye el estado e `InterpolationBuffer` suaviza el movimiento.

## Compensación de latencia (shooters)

Un jugador apunta a lo que ve en su pantalla: el mundo un poco en el pasado. En un shooter con anfitrión autoritativo, el anfitrión guarda las últimas instantáneas y comprueba cada disparo contra el mundo que vio quien disparó, así que un acierto en pantalla es un acierto. `maxRewind` limita hasta dónde puede retroceder un disparo, para que un tramposo no pueda reclamar un tick antiguo y darle a alguien que ya se cubrió.

```ts
import { History } from '@mesh2play/sync';

const history = new History<Map<string, { x: number; y: number }>>({ keep: 30, maxRewind: 15 }); // 500 ms a 30 Hz
// en cada tick del anfitrión, después de simular:
history.record(tick, new Map(players.map((p) => [p.id, { x: p.x, y: p.y }])));
// llega un disparo { seenTick, target }:
const seen = history.at(tick, shot.seenTick);
const hit = seen?.get(shot.target);
```

El cliente envía `seenTick` = el tick que estaba dibujando (su búfer de interpolación lo sabe). Con rollback (`Netplay`, hasta ~8 jugadores) no lo necesitas: cada par ya simula el disparo en el tick correcto.

## Otras palancas

- **Alojamiento por región**: servidores virtuales por región y, en modo Mesh, `latencyWeight()` favorece nodos cercanos a los jugadores.
- **Carriles UDP**: posiciones por datagramas de WebTransport o el canal rápido de WebRTC ([Red](/es/guide/networking)).
- **Predecir solo lo cercano**: predice lo que está cerca del jugador local y deja que el resto llegue confirmado.
