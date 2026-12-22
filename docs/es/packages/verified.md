# @mesh2play/verified

Verified P2P: cada jugador ejecuta lo que controla y lo ve al instante; nadie espera a nadie. A los demás se les predice exactamente entre sus cambios de entrada, las correcciones se suavizan y quien se corta sigue moviéndose como un Echo. Forma parte de la arquitectura de la 0.5 ([diseño](https://github.com/serot-dev/mesh2play/blob/main/design/architecture.es.md)); esta versión trae los tipos `own` y `presence` y los comités para las cosas compartidas (`Committee`, que usa `world.shared`); después llegan `turns`, `doc` y `secret`.

```bash
npm i @mesh2play/verified
```

```ts
import { VerifiedWorld, own, presence } from '@mesh2play/verified';

type Corredor = { x: number; v: number };
const corredor = own<Corredor, number>({
  idle: 0,
  spawn: () => ({ x: 0, v: 0 }),
  step: (r, dir) => ({ v: dir * 4, x: r.x + r.v }),       // pura y determinista
  isInput: (v): v is number => v === -1 || v === 0 || v === 1,
});
const mundo = new VerifiedWorld({ me, links, things: { corredor, cursor: presence<{ x: number }>() } });

mundo.move(1);        // lo mío: se aplica desde el siguiente tick
mundo.frame();        // desde el bucle del juego: ejecuta los ticks que tocan, nunca espera
for (const r of mundo.view<Corredor>('corredor').values()) dibujar(r.state, r.echo);
```

`links` es cualquiera de los enlaces de la librería (`PeerLinks`, `Weave`): algo con `broadcast` y `onMessage`, y `send` para llegar a un solo jugador (una acción, una respuesta). Cada actualización dice si es `urgent` (el resultado de un golpe, una cosa que aparece) y qué cosa actualiza (`key`): unos enlaces que saben quién mira a quién pueden enviar menos a menudo al resto (lo hace el mundo abierto). `start` pone el tick 0 en una hora de un reloj compartido (el del hub), así que los ticks de todos los jugadores coinciden; `spawn: false` es un espectador. `joinWorld` de `mesh2play` lo prepara todo.

## Cómo funciona

- **Lo mío, al instante.** Cada tick ejecuta el `step` de este jugador con su entrada; nada espera a nadie.
- **Los demás, exactos.** Un jugador envía su estado y su entrada cuando la entrada cambia (dos veces, con unos ticks de separación) y un estado completo cada `keepalive` ticks. Los demás ejecutan el mismo `step` con esa entrada, así que entre cambios lo ven exactamente donde está, no una suposición. Cada pantalla estima el reloj de los demás con lo que le llega, así que los aparatos no necesitan un reloj común.
- **Correcciones suaves.** Cuando un cambio de entrada llega tarde, la diferencia entre lo dibujado y la nueva predicción se desvanece en `smooth` milisegundos (120 por defecto, en cada número del estado) en vez de saltar. `snap(from, to)` marca un salto que se dibuja al momento, como reaparecer.
- **Echoes.** Un jugador del que no se sabe nada en `silence` ms (600) mantiene su última entrada durante `hold` ticks y después pasa a `idle` (o a lo que decida `echo()` con su `guide`). Su vista dice `echo: true`. Nadie más se para. Tras `dropAfter` (10 s) desaparece; `leave()` quita a un jugador al momento.
- **Acciones sobre otros.** `affect(player, name, data)` envía una acción a la cosa de otro jugador, solo a ese jugador; su dueño la aplica con `affect` en su especificación, y todos ven el resultado en su siguiente estado. Se ignora una acción cuyo id no creó quien la envía.
- **Disparos justos para los dos.** La acción lleva el tick del objetivo tal como lo mostraba la pantalla de quien actúa (`action.seen`), y su dueño guarda los últimos `rewind` ms de sus estados (250): `ctx.at(action.seen)` es dónde estaba cuando el tirador lo vio, `undefined` si es más antiguo. El impacto se comprueba contra ese sitio, no contra dónde está el objetivo cuando llega el disparo.
- **Áreas, y acciones que llevan otros.** `affectArea(center, radius, name, data)` alcanza a cada cosa que estaba dentro en este tick: cada dueño comprueba las suyas (`action.seen` es ese tick), también el que la lanza. Con `sign` y `verify` (la clave de este aparato; `mesh2play` los pasa) una acción lleva su autor y su firma, así que otro jugador puede llevarla y nadie puede falsificarla; se ignora una llevada sin firma válida, y una llevada dos veces se aplica una vez.
- **Dibujado en el pasado, si se prefiere.** `display: 'interpolate'` envía un estado cada 3 ticks y dibuja a los demás un poco por detrás, sobre una curva Catmull-Rom, con un retraso que sigue al jitter de la red (cuatro desviaciones típicas).

| Especificación `own` | |
|---|---|
| `spawn(owner, ctx)`, `step(state, input, ctx)`, `idle` | La cosa, un tick de ella, y "nada pulsado" |
| `affect(state, action, ctx)` | Lo que otro jugador le hizo, aplicado por su dueño; `ctx.at(tick)` es la cosa hace un momento (`rewind`) |
| `position(state)` | Dónde está: con ella, un jugador fuera de cualquier sala está en el mundo abierto (`mesh2play`) |
| `far(state)` | Lo que ven de ella los jugadores lejanos en una multitud: unos pocos bytes, que cuentan los vecinos |
| `eyes(state)` | Con qué ve, para el `visibleTo` de los demás: una mira, un equipo; pequeño, nunca su sitio exacto |
| `visibleTo(state, viewer)` | Quién puede verla: `true`; `false` (no se envía nada, desaparece de esa pantalla al momento); `'far'` (solo `far`, en un sitio aproximado). `viewer`: `place` (aproximado), `spread`, `eyes`. Ver [Lo que puede ver cada jugador](/es/guide/open-world#lo-que-puede-ver-cada-jugador) |
| `echo(state, last, guide, ctx)` | Un Echo más listo (opcional) |
| `isState`, `isInput` | Comprobaciones de lo que llega (recomendadas; lo demás se ignora) |
| `display`, `smooth`, `snap` | Cómo se dibujan los demás |

`ctx` trae el `tick`, `dt` (segundos), el `owner` de la cosa, `random()` (los mismos números en todos los aparatos) y la `config` de la partida.

| `VerifiedWorld` | |
|---|---|
| `move(input, kind?, name?)`, `guide(value, kind?, name?)` | La entrada de este jugador y su intención para los Echoes |
| `affect(player, action, data, kind?, thing?)` | Una acción sobre la cosa de un jugador; a una de este jugador, aplicada aquí en el siguiente tick |
| `spawn(kind, name, state?)`, `despawn(kind, name)` | Otras cosas que este jugador lleva para todos (un bot), vistas como `me/name` |
| `remove(player)` | Olvida a un jugador expulsado: sus cosas se van y no se lee nada más suyo |
| `forget(player)` | Deja de mostrar a un jugador fuera de la vista: sus cosas se van, y vuelven con su siguiente estado |
| `mine(kind, name?)` | La cosa propia de este jugador tal como está ahora |
| `frame(now?)` | Ejecuta los ticks que tocan (como mucho `maxCatchUp`) y devuelve `{ ran, alpha }` |
| `view(kind)` | Lo que hay que dibujar, por dueño: `state`, `echo`, `tick`; y `last`, `lastTick`: el último estado que envió su dueño, exacto, para decidir lo que todas las pantallas deben ver igual (quién ganó) |
| `presence(kind)` | `set(value)` y `others` (gana el último valor, como mucho `rate` por segundo) |
| `on('join' \| 'leave' \| 'affected' \| 'tick', fn)` | Jugadores que llegan y se van; acciones aplicadas a las cosas de este jugador; cada tick que ejecutó (para mirar a los demás y reaccionar) |
| `stats()` | Jugadores, Echoes, correcciones, mensajes, idas y vueltas, y `waits: 0` |
| `leave()`, `dispose()` | Irse avisando a los demás, o solo parar |

## Committee: una cosa compartida que llevan unos pocos

Una cosa compartida (un boss, la pelota, una puerta) que lleva un comité pequeño en lugar de un solo dueño. Un miembro dirige: reúne las acciones enviadas a la cosa, ejecuta un tick con ellas y envía el tick (sus acciones y el hash del estado después) a los demás, que también lo ejecutan y contestan si les salió lo mismo. Un tick que tiene la mayoría del comité (con el líder) queda confirmado: quien dirija después también lo tiene.

```ts
const boss = new Committee({ me, id: 'boss-1', spec: { spawn, step }, links, candidates: () => near, size: 3 });
links.onMessage((from, m) => boss.receive(from, m)); // cada mensaje con COMMITTEE_TAG
boss.act({ name: 'hit', data: { damage: 12 } });     // a cada miembro, ejecutada una vez
setInterval(() => boss.tick(), 50);
```

- **Quién la lleva.** Hashing de encuentro sobre los candidatos que da el juego (los que tienen la cosa cerca), con peso según lo que puede llevar cada uno: todas las pantallas llegan a la misma lista sin votar. Una vez por segundo el líder vuelve a elegir, así que el comité sigue a quien está cerca; un miembro que entra recibe el estado entero. Con `latency(member)` (lo lejos que está de los jugadores de cerca de la cosa, en ms: `World` da la ida y vuelta media en el Netmap), el suplente es el más cercano de los que llevan lo mismo, y el mando pasa a él, con un traspaso (nadie espera), cuando está más cerca que el líder por 20 ms y una quinta parte durante 3 s seguidos, pasados los primeros 10 s del líder: los miembros se quedan donde los puso el hash (cada cosa en otros jugadores), y los líderes no cambian de un lado a otro. `World` no toma por cercano a un miembro cuyo sitio no encaja con la ida y vuelta que este jugador le midió; un líder que miente sobre su propio sitio conserva el mando que tiene (igualmente podría negarse a pasarlo).
- **Nadie espera a los ticks del líder.** Cada miembro muestra el tick que toca por el reloj (`origin + n · tickMs`): pasado el último tick del líder predice los siguientes con las acciones que tiene, así la cosa se mueve cuando debe en cada pantalla y nadie la ve pararse cuando los ticks del líder llegan tarde (`late`). `view`, `viewAt`, `predicted` y `onView(fn)` dicen qué mostrar. El tick del líder, cuando llega, sustituye a la predicción, y lo que aún va por delante se predice otra vez desde él. Lo que una predicción mostró y el tick aún no tomó (una acción o un total que llegó antes a este miembro) se sigue mostrando: nada de lo que mostró va hacia atrás. Con `predict: 'late'`, un miembro muestra el último tick del líder y solo predice mientras sus ticks llegan tarde. Nada de valor va por una predicción: `state`, `onState` y `confirmed` son solo los ticks del líder. `extrapolate(state, from, to)`: lo que la cosa hace por sí sola desde un estado (su paso sin acciones, sin posiciones y sin nada sumado), que un jugador de fuera del comité muestra mientras el siguiente estado del líder llega tarde (`World`).
- **Su suplente.** El miembro que va después del líder (`substitute`; un ordenador antes que un móvil, el mismo mientras conteste). Mientras los ticks del líder llegan tarde, pasa lo que predice a los de fuera del comité. Un suplente que se calla deja de serlo en medio segundo: pasa a serlo el siguiente miembro. Uno que ya no puede llevarla (`may`, el `keep` del juego: lo mataron y volvió en otro sitio) sale en el acto, visto así dos ticks seguidos: un líder pasa antes el mando a su suplente (que entonces predice tick a tick mientras lo toma), un suplente deja de serlo, un miembro se sustituye.
- **Cuando se va el líder.** Si llega tarde más allá de sus huecos de siempre (su media y su desviación, como el temporizador de retransmisión de TCP: tarde a los dos ticks como pronto, ido a los seis, un arriendo, `leaseMs` 1,5 s, como mucho), se presenta primero el suplente, y el siguiente miembro medio arriendo después. Un miembro solo vota cuando ya no oye él mismo al líder, y el líder no vota a nadie mientras le contesten sus miembros, así que un miembro con un mal enlace no puede derribarlo; cada uno concede un turno, solo a un miembro que vaya al menos tan adelantado como él (a uno que va por detrás se le envían los ticks que le faltan), y en un comité de dos, el que queda. El elegido sigue desde lo que predijo, así que quien lo miraba no ve nada saltar hacia atrás. Cada acción se envía a cada miembro, así que el nuevo líder tiene las que el anterior no llegó a ejecutar, y ninguna se ejecuta dos veces. En los tests, un líder que se cae o desaparece se sustituye en menos de un segundo, y ningún miembro mostró lo mismo más de 170 ms con ticks de 100 ms, fuera cual fuera el fallo, en mil semillas de cada uno (`packages/mesh2play/test/faults.test.ts`).
- **Un líder lento** sigue el mismo camino: ticks más de medio arriendo por detrás del reloj durante un arriendo entero, y el siguiente miembro toma el relevo (en los tests, un líder cuyos mensajes llegan 700 ms tarde se sustituye en 3,5 s, y los demás vuelven a ir a tiempo). Mientras tanto se predicen sus ticks atrasados. Un miembro lento no ralentiza a nadie: el líder confirma con los miembros que contesten primero. Un líder cuya pestaña pasa a segundo plano (`World`) pasa antes el mando a su suplente.
- **Quieto mientras nada cambia.** Tras tres ticks que no cambian nada (ninguna acción, ningún total, el mismo estado: una puerta que nadie abre), el líder dice a sus miembros que está quieto y les envía un tick solo cada medio arriendo, diciendo que los de en medio no cambiaron nada; ellos los toman tal cual, le renuevan el arriendo y mientras no se presentan por nadie. La primera acción o total lo despierta: el tick siguiente sale en el acto. `changedAt` es el último tick que la cambió, así que quien la muestra a otros solo la envía cuando se mueve (`World`: si no, una vez por segundo). En los tests, un comité de tres que nadie tocaba envió 10 mensajes por segundo en vez de 42, y uno cuyo líder se cayó estando quieto tuvo otro en menos de dos arriendos.
- **Lo que da** (`gives(before, after, tick)`: un `Gift` con su `id`, único para siempre, su `player` y lo que recibe, `add` e `items`): se corre con cada tick en cada miembro, y se avisa con `onGift(fn)` cuando ese tick está confirmado aquí (uno cuyos propios ticks corrigió una foto del estado descarta lo que dieron: lo dan los demás). `World` hace que el comité firme un recibo `grant` por cada uno y que su líder lo envíe al hub.
- **Una red partida.** Un líder que no oye a ninguno de sus miembros durante un arriendo para; uno que ve un turno más alto se retira y devuelve las acciones de los ticks en los que nadie coincidió. Con tres miembros o más, solo dirige el lado que tiene la mayoría, así que los dos lados nunca confirman a la vez; después de la partición cada acción cuenta una vez.
- **Lo que suman los jugadores** (`add(amount)`: el daño de un golpe, puntos) se guarda en el estado del comité como el total acumulado de cada jugador, firmado por ese jugador y enviado a cada miembro: un tick toma el más nuevo de cada uno, así que uno enviado dos veces, tarde o a un líder nuevo cuenta una vez, y ninguno se pierde cuando cambia el líder. El paso ve lo que sumó cada uno desde el tick anterior en `ctx.added` (`SharedContext`). Un total que llegó por otro camino (subiendo por un árbol, comprobado en su raíz) entra con `offer(player, total)`; `countedOf(player)` es lo que ha contado el comité. Los totales van en el hash del estado, y un miembro que entra los recibe con el resto, comprobados con ese hash (en los tests llegaron enteros los totales de miles de jugadores, en trozos por WebRTC).
- **Quién dirige, demostrado.** Con `sign` y `verify`, los votos van firmados y el líder tiene un **mandato**: su turno, el comité que lo eligió con sus votos firmados, el comité anterior tal como lo firmó aquel líder (`p`) y el comité actual (`r`). `checkMandate(prev, next, verify)` dice si un jugador que conocía `prev` puede seguir a `next`: la mayoría del comité anterior lo votó, un turno más alto, o el mismo líder con un comité más nuevo. Uno falsificado (votos de jugadores de fuera del comité, un voto para otro turno), uno más viejo o un rival del mismo turno se rechaza. Un miembro solo sigue un turno más alto con su mandato (con `verify`): uno que sigue al mandato que conoce; para uno que no conoce ninguno, o uno demasiado viejo, uno votado por la mayoría de su comité, a la mayoría de los cuales conoce (miembros o candidatos, no nombres inventados); o la palabra firmada de su propio líder de que cedió ante ese. Un jugador que puede llevar la cosa y dice que dirige un turno más alto sin mandato no se lleva a nadie. `mandate`, `mandates` (los 8 últimos) y `onMandate(fn)`; el líder enseña su mandato cuando dice a otros quién dirige. `treeRoots(mandate)`: las raíces de los dos árboles de la cosa, tal como las firmó su líder en su comité (`x`): el líder de uno, su suplente del otro. Esto es lo que sigue una multitud (`World.shared` con `crowd`).
- **Límites.** De tres, si se van el líder y otro miembro en el mismo momento, la cosa espera hasta que vuelva uno (lo seguro: ningún lado puede dirigir solo); el que queda muestra lo que predice durante 4 s, y luego lo último. El suplente es un ordenador antes que un móvil, pero aún no se busca en otra red que la del líder. Los demás notan un líder que miente en un tick (otro hash), pero todavía no lo sustituyen: lo hará Proof-of-Play. Un jugador que no conoce ningún mandato toma el primero correcto que le enseñen; uno rodeado solo de mentirosos puede recibir uno falso (ve un estado falso y sus golpes esperan hasta que llega a los árboles de verdad; nada falso llega a los demás).

- **Quién la lleva.** Por defecto, el comité sale de un hash de la cosa y de cada candidato, ponderado por lo que puede llevar (`weight`), así que cada pantalla calcula la misma lista. Un candidato con `rank` (menos es mejor: el tiempo de ida y vuelta que los demás le midieron, por ejemplo) va antes que los que no lo tienen: los mejor clasificados son el comité y el mejor de ellos dirige, como en `examples/raid`, donde dirige el jugador más cercano a todos.
- **Auditores** (`auditors()` en el líder, `audit: true` en cada auditor): nodos del operador o testigos de fuera del comité reciben cada tick, lo ejecutan y comprueban su hash, pero nunca confirman, votan ni dirigen. `mismatches` cuenta los ticks que salieron de otra forma (un auditor, o un miembro, pide entonces el estado entero).
- **Elecciones que no se atascan.** Cada intento es en un turno por encima de cualquiera en el que este miembro se presentó o le pidieron votar; un miembro que ya votó en ese turno lo dice con el más alto que conoce, y el que pide se presenta de nuevo por encima en el acto; uno que aún oyó al líder viejo un momento da su voto en cuanto deja de oírlo; y uno que no salió elegido vuelve a intentarlo solo después de que los demás tuvieron su turno, con un pequeño retraso propio, así que dos nunca se presentan a la vez una y otra vez.
- **Dos comités que se encuentran** (formados por separado, como puede pasar con jugadores que llegan a un mundo abierto): sigue el líder con el turno más alto (si es el mismo, el que va mucho más adelantado, un comité que ya estaba antes de que empezara el otro; si no, el de id menor), y el otro cede, dice a sus miembros quién dirige ahora y firma que lo sigue (`onGiveWay`, un `Handover`), así que los que lo seguían siguen también al otro (`handedOver(prev, next)`). Se encuentran directamente (un miembro de los dos, o un líder al que le dicen quién dirige el otro) o a través de la multitud: `met(mandates)` en un líder toma el mandato de otro comité, firmado por su mayoría, que enseñó un jugador que sigue al otro; cede si ese es mejor, y le pide su mandato. Dos líderes que toman el mismo turno a la vez (un comité de dos, cada uno solo) se resuelven igual, y un miembro nunca los sigue por turnos. Un primer comité espera a tener tantos candidatos como quiere (`size`) durante `waitMs` (por defecto dos arriendos), y luego empieza con los que haya.
- **Un miembro que se va sin decir nada** (se fue su red y aún no se ve cerrado su enlace): callado dos arriendos, sale y no se le vuelve a elegir en 10 s, o hasta que ha dejado de estar entre los candidatos y vuelve. A uno que el líder saca (se calló, o llegó uno mejor) se le avisa, y nunca se presenta solo.
- **Candidatos de los que solo sabe** (`far: true`): se pueden elegir (el juego se enlaza con sus miembros), pero no se les dice cada segundo quién la lleva. En una multitud apiñada, los que pueden llevar una cosa rara vez están entre los pocos más cercanos de uno: `World` añade los que ven sus vecinos.
- **`provisional`**: menos miembros de los que quiere, `ideal` (el tamaño de su importancia haya quien haya), si no `size`: lo que da de valor espera.
- **Se rechazan los turnos por encima de 2^40**: uno enviado cerca de 2^53 dejaría sin turno siguiente.
- **Nadie ocupa el sitio de otro.** Un tick toma por turnos las acciones en espera de cada jugador (256 como mucho), y un jugador tiene 128 en espera como mucho (las más viejas salen primero): uno que lo inunda de acciones no retrasa las de nadie.

`state`, `at` (su tick), `confirmed`, `leader`, `members`, `isLeader`, `currentTerm`, `mismatches`, `onState(fn)`, `observe(term, members)` (lo que un jugador de fuera ha oído de él; un recién llegado lo toma y no empieza un comité propio). `size` puede ser una función (tantos como candidatos haya); `settleMs` (por defecto 0): un recién llegado espera ese tiempo antes de poder empezar el primer comité, para que se le pueda enseñar uno que ya exista.

## committeeSize

Cuántos jugadores calculan una cosa compartida, según su importancia: ninguno para `ambient` (todas las pantallas la calculan igual), un dueño para `low`, y si no, el número más pequeño con tramposos^k igual o por debajo del riesgo aceptado (1 entre 100 para `normal`, 1 entre 1.000 para `high`, 1 entre 100.000 para `critical`), como mínimo 2 y como máximo los candidatos.

```ts
import { committeeSize } from '@mesh2play/verified';
committeeSize({ importance: 'high', cheaters: 0.1, candidates: 12 }); // 3
```

[Referencia completa (inglés) →](/api/)
