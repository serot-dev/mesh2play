# Ocultar la latencia

La luz tarda en viajar y los jugadores están lejos unos de otros. La regla que hay detrás de todo esto: **lo que haces tú nunca espera** (lo ves al momento, y se corrige si hace falta), y **los demás se muestran con lo que pasó de verdad**, o se adivinan solo mientras sea probable acertar.

Con [`joinWorld`](/es/guide/quick-start) todo esto ya funciona solo:

| | Qué ves | Cómo |
|---|---|---|
| **Lo que controlas** (`own`) | Al momento | Lo ejecuta tu dispositivo; nadie tiene que dar el visto bueno antes |
| **Los demás jugadores** | Donde están, no una suposición | Envían su entrada cuando cambia y tu pantalla ejecuta con ella las mismas reglas; un cambio que llega tarde se suaviza en 120 ms. La espera antes de enseñarlos se adapta a cómo va su conexión |
| **Lo que es de todos** (`shared`: un boss, un cofre, una pelota) | Tus golpes y lo que recoges, al momento; nada se congela si se va su líder | Se predice con las acciones que ya están aquí y lo corrige el tick del comité; si otro llegó antes, se retira (`attempt`) |
| **Un disparo** (`affect`) | Un acierto en pantalla es un acierto | Su objetivo lo comprueba contra dónde estaba cuando lo vio quien disparó, 250 ms atrás como mucho |
| **Una partida de unos pocos** (`lockstep`) | Controles de juego de lucha | Rollback: todos ejecutan la partida con las entradas de todos |

### Qué hacen los mejores juegos, y la pieza para cada uno

| Tipo de juego | Tu personaje | Los demás jugadores | Pieza |
|---|---|---|---|
| Lucha, plataformas, arena pequeña (hasta unos 8) | Al momento | Predichos, corregidos con rollback | [`lockstep`](/es/recipes/netplay) |
| Shooter, carreras, acción, MMO | Al momento | Con su propia entrada, los que tienes a la vista | `own`, con [disparos justos para los dos](/es/guide/open-world#disparos-justos-para-los-dos) |
| Algo por lo que pelean todos | Tu acción, al momento | La cosa sigue se vaya quien se vaya | [`shared`](/es/guide/how-it-works#_4-cosas-compartidas-un-comite) |
| [Con un servidor tuyo](/es/guide/first-game) | Predicho, corregido por el servidor | Entre dos posiciones reales, unos 100 ms por detrás | `Reconciler`, `Replicator`, `InterpolationBuffer`, `History` |

El resto de la página son esas piezas una a una, para un juego que las monta por su cuenta. Están en [`@mesh2play/verified`](/es/packages/verified) y [`mesh2play`](/es/packages/mesh2play).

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

La simulación debe ser [determinista](/es/guide/determinism) e implementar `snapshot()`, `restore()` y `step(inputs)`; un `World` del [kit de juego](/es/examples/game-kit) hace las tres cosas.

### El relay

`InputRelay` es la pieza mínima de servidor: confirma un tick a ritmo fijo y sustituye una entrada que falte por una de respaldo, así **un jugador con mala conexión no congela a los demás**. Nunca ejecuta lógica de juego, así que apenas cuesta nada. Llama a `confirmDue()` una vez por tick del servidor: tras esperar un tick que llega tarde, confirma de golpe los pendientes, así el relay nunca se queda atrás.

Pruébalo: el [duelo jugable con rollback](/es/examples/duel) te deja comparar el rollback, el rollback con un retardo pequeño (lo que hacen los juegos de lucha) y la red clásica con retardo a la misma latencia.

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

## Interpolación de entidades (mostrar a los demás jugadores)

Dibuja a cada otro jugador un poco en el pasado, entre dos posiciones que llegaron de verdad: nunca salta y nunca inventa. Pon un retraso de unas dos de sus actualizaciones (a 15 por segundo, ~130 ms). Si una actualización llega tarde o se pierde, `extrapolateMs` lo mantiene moviéndose a su última velocidad un momento en vez de congelarlo:

```ts
import { InterpolationBuffer } from 'mesh2play';

const path = new InterpolationBuffer(130, { extrapolateMs: 150 });
path.push(performance.now(), 10, 20); // cuando llega una posición
const at = path.sample(performance.now()); // en cada fotograma: dónde dibujarlo
```

Con el 60% de los paquetes perdidos, el otro jugador se congelaba hasta 7 fotogramas seguidos sin `extrapolateMs` y nunca con él.

## Compensación de latencia (shooters)

Un jugador apunta a lo que ve en su pantalla: el mundo un poco en el pasado. Con `own` ya lo tienes hecho (`affect`). Un servidor que decide los disparos guarda las últimas instantáneas y comprueba cada uno contra el mundo que vio quien disparó, así que un acierto en pantalla es un acierto. `maxRewind` limita hasta dónde puede retroceder un disparo, para que un tramposo no pueda reclamar un tick antiguo y darle a alguien que ya se cubrió.

```ts
import { History } from '@mesh2play/verified';

const history = new History<Map<string, { x: number; y: number }>>({ keep: 30, maxRewind: 15 }); // 500 ms a 30 Hz
// en cada tick del servidor, después de simular:
history.record(tick, new Map(players.map((p) => [p.id, { x: p.x, y: p.y }])));
// llega un disparo { seenTick, target }:
const seen = history.at(tick, shot.seenTick);
const hit = seen?.get(shot.target);
```

El cliente envía `seenTick` = el tick que estaba dibujando (su búfer de interpolación lo sabe). Con rollback (`Netplay`, hasta ~8 jugadores) no lo necesitas: cada par ya simula el disparo en el tick correcto.

## Otras palancas

- **Regiones**: un mundo para cada una (`joinWorld({ world })`), así cada jugador se encuentra con los que tiene cerca.
- **Carriles UDP**: posiciones por datagramas de WebTransport o el canal rápido de WebRTC ([Red](/es/guide/networking)).
- **Predecir solo lo cercano**: predice lo que está cerca del jugador local y deja que el resto llegue confirmado.
