---
description: "Rollback fácil con Mesh2Play: online que se siente local para hasta unos ocho jugadores, probado con mucha pérdida de paquetes y picos de latencia."
---
# Rollback: online tan fácil como local

Para juegos de acción (lucha, carreras, deportes, shooters cooperativos, juegos de fiesta) la mejor sensación la da el **netcode con rollback**: tus entradas se aplican al instante, las de los demás se predicen y, si una predicción falla, el juego rebobina y vuelve a simular sin que se note. `Netplay` lo hace todo; tú escribes el juego como si fuera local.

<Drawing name="rollback" />

## 1. Escribe un juego determinista

```ts
type Input = { dx: number; dy: number; fire: boolean };

class Game {
  state = { players: {} as Record<string, { x: number; y: number; hp: number }>, tick: 0 };
  snapshot() { return structuredClone(this.state); }
  restore(s: typeof this.state) { this.state = structuredClone(s); }
  step(inputs: Readonly<Record<string, Input>>) {
    for (const [id, i] of Object.entries(inputs)) {
      const p = (this.state.players[id] ??= { x: 0, y: 0, hp: 100 });
      p.x += i.dx * 4;
      p.y += i.dy * 4;
    }
    this.state.tick++;
  }
}
```

Números enteros, nada de `Math.random` (usa `Rng` dentro del estado) y nada de reloj: mira [Seguridad y buenas prácticas](/es/guide/security).

## 2. Juégalo en una sala

```ts
import { joinWorld, lockstep } from 'mesh2play';

const world = await joinWorld({ hub: 'https://my-hub.example', app: { id: 'arena', version: '1' }, things: {}, room: { create: { type: 'party' } } });
const arena = new Game();

type Begin = { match: string; players: readonly string[]; start: number };
function begin({ match, players, start }: Begin) {
  const fight = lockstep<Input>(world, { match, players: [...players], start, sim: arena, emptyInput: { dx: 0, dy: 0, fire: false }, input: readControls });
  requestAnimationFrame(function frame() { draw(arena.state, fight.alpha); requestAnimationFrame(frame); });
}
world.on('message', (from, msg) => { if (from === world.room?.owner) begin(msg as Begin); });

// El dueño de la sala, cuando están todos: quién juega y cuándo empieza.
const round: Begin = { match: 'round-1', players: world.room!.players, start: world.now() + 3000 };
world.send(round);
begin(round);
```

Todas las pantallas empiezan en ese momento del reloj del hub, leen `input` una vez por tick y van a la par por sí solas. Quien sale de la sala, o pierde la conexión, queda fuera más o menos un segundo después, en el mismo tick en todas las pantallas; `fight.leave()` es irse a propósito. `fight.play` es el `Netplay` de debajo, con todo lo que sigue.

Ese es todo el netcode. Cada entrada va dos veces (un paquete rápido y redundante que aguanta las pérdidas, y una copia fiable); las que faltan se predicen, lo que se adivinó mal se rebobina, y solo se para un fotograma si alguien se queda muy atrás. Está probado con 3–6 fotogramas de latencia y un 20 % de paquetes perdidos: las dos pantallas acaban idénticas.

Pasa `isInput` para comprobar lo que llega de otros jugadores (`isInput: (v): v is Input => …`): una entrada que no pasa se ignora, como si no hubiera llegado, así que alguien con un fallo o mala idea no puede dar a tu `step` algo que no espera.

## Estrategia: solo viajan las órdenes

Con miles de unidades, enviarlas es imposible y volver a calcularlas tras cada mala predicción es demasiado trabajo. `maxPrediction: 0` no adivina nada: cada tick espera las órdenes de todos, que salieron `inputDelay` ticks antes, así que en la práctica nadie espera. Tampoco se copia nada para poder volver atrás: una partida cuesta sus pasos y unos bytes por tick.

```ts
lockstep<Order[]>(world, { match, players, start, sim: battle, emptyInput: [], input: takeOrders, tickMs: 100, inputDelay: 2, maxPrediction: 0 });
```

Una orden se nota 0,2 s después: contesta al clic al momento con una marca o una voz, como se ha hecho siempre en el género. Todas las pantallas conocen el mapa entero, así que un cliente modificado puede quitar la niebla de guerra; ocultarlo es para la 0.6 (`secret`).

## Sin `joinWorld`

```ts
import { HubSignaler, PeerLinks } from '@mesh2play/weave';
import { Netplay } from '@mesh2play/verified';

const signaler = new HubSignaler({ hub: game.hub!, room: `match:${matchId}`, peer: me });
const { iceServers } = await game.hub!.iceServers(); // STUN/TURN del hub (ver la guía del hub)
const links = new PeerLinks({ signaler, me, rtc: { iceServers } });
links.connectAll(await signaler.start());

const sim = new Game();
const play = new Netplay<Input>({ links, me, players: matchPlayers, sim, emptyInput: { dx: 0, dy: 0, fire: false } });

setInterval(() => {               // o el bucle fijo de 60 Hz de tu motor
  play.tick(readControls());
  draw(sim.state);
}, 1000 / 60);
```

## Ajustes

| Opción | Por defecto | Efecto |
|---|---|---|
| `inputDelay` | 2 | Más retardo = menos rebobinados, algo más de retardo en los controles |
| `predict` | la última entrada | Qué suponer mientras no llega la entrada de un jugador. Para movimiento, `() => emptyInput` («se ha parado») evita que un personaje corra más allá de donde su jugador soltó y vuelva de golpe; la última entrada va mejor para acciones sostenidas (carreras, un botón mantenido); entre medias, `(_p, last, ahead) => (ahead <= 6 ? last : emptyInput)` inventa 0,1 s y después supone que se para (`ahead`: ticks desde la última entrada real de ese jugador). Para dibujar a los demás solo como fueron de verdad (nunca se equivoca, llega tarde lo que dure la latencia), lee `play.session.settledState(play.session.confirmedTick + 1)` |
| `redundancy` | 4 | Entradas repetidas en cada paquete rápido |
| `match` | `'match'` | Separa varias partidas sobre los mismos enlaces |
| `maxPrediction` | 12 | Ticks que una pantalla inventa por delante de la última entrada de un jugador antes de esperar. Más aguanta cortes más largos (móviles por wifi) sin pausa, con correcciones más largas |
| `dropAfter` | 180 | Fotogramas sin noticias antes de expulsar a un jugador (0 = nunca) |
| `onDrop` | — | `(jugador, tick)` cuando se expulsa a un jugador |
| `onLeftBehind` | — | `()` cuando quien se cayó fue este jugador y la partida siguió sin él |
| `leftInput` | `emptyInput` | La entrada de un jugador expulsado desde el tick en que se fue. Una propia, que `isInput` rechaza, deja al juego saber quién se fue (una carrera deja de esperarlo) |
| `checkEvery` | 60 | Ticks entre comprobaciones de desincronización (hash del estado asentado; 0 = nunca) |
| `onDesync` | — | `(tick, jugador)` cuando la pantalla de ese jugador se ha separado de la nuestra. Las pantallas se arreglan solas: el grupo más grande de estados iguales tiene razón, y una pantalla fuera de él toma ese estado y sigue desde ahí |
| `onResync` | — | `(tick)` en una pantalla que se había separado, cuando ya ha tomado el estado de los demás |

`play.stats` informa de rebobinados, ticks re-simulados y paradas. Una pantalla que va por delante de las demás llega una y otra vez al final de lo que puede inventar y espera (el juego va a tirones): `play.advantage` dice cuántos ticks va por delante del jugador más lento, así que ejecuta de vez en cuando un tick menos mientras sea 2 o más. Sin hub, usa `ManualSignaler` ([Sin conexión y con poca gente](/es/guide/offline)).

## Cuando un jugador desaparece

Cada pantalla necesita las entradas de todos los jugadores, así que un jugador que deja de enviar pausa la partida para todos (tras `maxPrediction` fotogramas de predicción). Netplay resuelve los dos casos:

- **Un corte breve** (una reconexión pierde lo que estaba en camino): los demás piden de nuevo las entradas que faltan y la partida sigue donde estaba. Probado con 0,5–2,8 s sin conexión: no se expulsa a nadie y todas las pantallas terminan idénticas.
- **Un jugador que se ha ido** (cuelgue, pestaña cerrada): tras `dropAfter` fotogramas sin noticias suyas (180 por defecto, 3 s a 60 Hz) los demás votan, se ponen de acuerdo en el tick en que se fue y siguen sin él. Desde ese tick se queda quieto en todas las pantallas, y `onDrop(jugador, tick)` avisa a tu juego (muestra un mensaje, pasa su parte a un bot, termina la ronda…).

```ts
const play = new Netplay({ links, me, players, sim, emptyInput, dropAfter: 120, onDrop: (p) => aviso(`${nombre(p)} se ha ido`) });
```

Nadie tiene que esperar `dropAfter` cuando el juego lo sabe: `play.leave()` (el jugador abandona, se cierra la página) avisa a los demás, que lo expulsan al momento, y `play.suspect(jugador)` (el juego vio cerrarse su enlace) lo expulsa tras un segundo de silencio.

Un jugador aislado de todos (un túnel) expulsa también a los demás, por su cuenta. Cuando vuelve a oírlos, sabe que el que se fue fue él: `onLeftBehind()` salta una vez y ese `Netplay` se detiene, para que el juego diga "te has desconectado" y vuelva a entrar, en vez de seguir jugando solo. Una pantalla que se ha dormido (un móvil bloqueado, una pestaña oculta) no ejecuta fotogramas, así que no expulsa a nadie: los demás le dicen que la han expulsado, y `onLeftBehind()` salta cuando se lo han dicho todos (uno solo no puede echar a nadie). En una partida de dos en la que ambos perdieron la conexión nadie puede saber quién se fue: sigue el jugador con el id más bajo y solo le salta al otro; una pantalla que se ha dormido lo dice, y es ella la que para.

```ts
const play = new Netplay({ links, me, players, sim, emptyInput, onLeftBehind: () => mostrarVolver('Te has desconectado') });
```

<Shot src="/frames/party-sleep.png" alt="El móvil de d se duerme 400 fotogramas. a, b y c lo expulsan y siguen juntos; cuando d despierta sabe que la partida siguió sin él, y se detiene">

**Qué ves:** una partida de 4 en la que el móvil de d se duerme 400 fotogramas, en tres momentos.

**Leyenda:** un panel por pantalla de jugador (a, b, c, d); su título dice el *tick* (paso de la simulación) y la puntuación de cada jugador. Puntos: jugadores (el del anillo blanco es el dueño de esa pantalla). Cuadrados huecos: la moneda de cada jugador, de su color. Una ✕ antes del título: esa pantalla se ha detenido.

**Fíjate en:** a, b y c expulsan a d y siguen jugando con puntuaciones idénticas; cuando d despierta sabe que la partida siguió sin él, y se detiene en vez de jugar otra partida distinta.

</Shot>

 `examples/party` prueba los dos casos con cuatro clientes y dibuja todas las pantallas una al lado de otra:

<Shot src="/frames/party-leave.png" alt="Una partida de 4: d se va en el fotograma 300. Los demás se pausan 3 s, lo expulsan en el mismo tick y siguen; d se queda quieto en todas las pantallas">

**Qué ves:** una partida de 4 en la que d se va en el fotograma 300, en los fotogramas 270, 360 y 600.

**Leyenda:** un panel por pantalla de jugador (a, b, c, d); su título dice el *tick* (paso de la simulación) y la puntuación de cada jugador. Puntos: jugadores (el del anillo blanco es el dueño de esa pantalla). Cuadrados huecos: la moneda de cada jugador, de su color. Una ✕ antes del título: esa pantalla se ha detenido.

**Fíjate en:** a, b y c muestran el mismo *tick* y las mismas puntuaciones en cada fila: se pausaron, expulsaron a d en el mismo *tick* y siguieron juntos. La pantalla de d se queda en el *tick* 300.

</Shot>

<Shot src="/frames/party-hiccup.png" alt="d se queda 1 s sin conexión y vuelve: la partida se pausa, se reenvían las entradas perdidas y todas las pantallas terminan idénticas">

**Qué ves:** una partida de 4 en la que d se queda 1 s sin conexión y vuelve, en tres momentos.

**Leyenda:** un panel por pantalla de jugador (a, b, c, d); su título dice el *tick* (paso de la simulación) y la puntuación de cada jugador. Puntos: jugadores (el del anillo blanco es el dueño de esa pantalla). Cuadrados huecos: la moneda de cada jugador, de su color. Una ✕ antes del título: esa pantalla se ha detenido.

**Fíjate en:** la partida se pausa mientras d no está, se reenvían las entradas perdidas, y en la última fila las cuatro pantallas son idénticas: no se expulsó a nadie.

</Shot>

## La pieza de debajo: `RollbackSession`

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

## Cuándo no usarlo

El rollback es ideal hasta ~8 jugadores con estados pequeños. Para mundos persistentes con cientos de jugadores usa el mundo abierto, donde cada jugador ejecuta sus propias cosas y los comités llevan las compartidas ([El mundo abierto](/es/guide/open-world)); para juegos por turnos, usa [`turns`](/es/guide/turns).

## Pruébalo

<Demo src="/demos/concepts/rollback.html" title="Rollback con mala red" code="examples/concepts/rollback/main.ts" />

## Si algo falla, y qué sigue

- Salta `onDesync`: algo de `step` da distinto en cada pantalla; mira [Determinismo y azar](/es/guide/determinism).
- Sigue con [el duelo, jugable](/es/examples/duel) y [Platform Race](/es/games/platform-race).
