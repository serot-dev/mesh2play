---
description: "Un mundo para todos con Mesh2Play, sin salas: cada persona se enlaza con quien tiene cerca. Multitudes, disparos justos para los dos, qué puede ver cada cual y algo que siguen miles."
---
# El mundo abierto

**Tendrás** un solo mundo donde coincide todo el mundo, sin salas: un juego de tiros, un MMO, una ciudad que se visita, una feria con puestos.

<Drawing name="world" />

Un mundo para todo el juego, sin salas ni sectores: cada jugador ve lo que tiene cerca, y el trabajo de su aparato depende de lo que ve, no de cuántos juegan. Un shooter, un MMO, un espacio social.

```ts
type Hero = { x: number; y: number };
const hero = own<Hero, { dx: number; dy: number }>({
  idle: { dx: 0, dy: 0 },
  spawn: () => ({ x: 0, y: 0 }),
  step: (h, i) => ({ x: h.x + i.dx, y: h.y + i.dy }),
  position: (h) => h, // dónde está: el mundo abierto lo necesita
});
const world = await joinWorld({ hub, app: { id: 'arena', version: '1' }, things: { hero }, sight: 300 });
for (const h of world.view<Hero>('hero').values()) draw(h.state); // este jugador y los que tiene a la vista
```

Un jugador que no está en una sala está en el mundo abierto cuando su tipo `own` tiene `position` y el juego da un alcance de vista, `sight` (en las mismas unidades). Un juego 3D pasa los dos ejes de su suelo como `x` e `y`.

## Cómo se encuentran los jugadores

- **Celdas.** Cada jugador es un punto, y el mapa se reparte solo en celdas alrededor de los jugadores (Voronoi). Cada uno se conecta solo con los jugadores cuyas celdas tocan la suya y con los que tiene a la vista, un poco más allá para que la conexión esté abierta antes de que entren en la vista. Un sitio lleno de gente solo tiene celdas pequeñas: nadie hace de anfitrión.
- **Presentaciones.** Un vecino que ve acercarse a alguien lo presenta, primero a los más cercanos a ti. Basta con conocer a los vecinos de tu celda para enterarte de quién entra en tu zona.
- **Cómo entrar.** La sala `w:<app>` del hub dice quién está en el mundo abierto (no dónde). Un recién llegado pregunta a uno de ellos, el más cercano en el Netmap; la pregunta pasa a quien esté más cerca del sitio del recién llegado hasta que nadie lo está más, y ese jugador lo recibe con los jugadores de alrededor.
- **Sitios con velocidad.** El sitio de cada jugador llega a sus vecinos con su velocidad; ellos calculan dónde está con ambos, y se envía uno nuevo cuando el cálculo se desvía una vigésima parte del alcance. Andar en línea recta cuesta un mensaje por segundo.
- **Conexiones por la malla.** Una conexión nueva se señaliza a través de un jugador ya conectado a los dos, sellada: unas pocas idas y vueltas, no las consultas del hub ([Weave](/es/guide/connection#conexiones-abiertas-por-la-malla)). En la arena, el 87 % de las conexiones se abren así, el 98 % en una aglomeración.

El [ejemplo de arena](https://github.com/serot-dev/mesh2play/blob/main/examples/arena/run.ts) mueve jugadores por una red simulada (60 ± 20 ms, 2 % perdido), con el mapa igual de lleno sea cual sea su número:

| Jugadores | Conexiones por jugador | Mensajes por jugador y segundo | Parejas a la vista sin verse |
|---|---|---|---|
| 60 | 11 | 37 | 0 |
| 200 | 12 | 36 | 0 |

```bash
npx tsx examples/arena/run.ts 200
```

## Aglomeraciones

En una aglomeración cada jugador solo ve a sus 16 más cercanos (10 en móvil, `crowd` en `joinWorld`), más a quien enfoca y a quien le disparó o a quien disparó en los últimos 5 s, y cada uno dice a sus vecinos a quién ve: los estados de un jugador solo van a esos. Dos veces por segundo, sus vecinos le cuentan también dónde están ahora los jugadores que ven (los resúmenes de la multitud, más abajo), así que entre cientos sabe a tiempo cuáles tiene más cerca. En la aglomeración de la arena (`npx tsx examples/arena/run.ts 500 crowd`: todos en un cuadrado más pequeño que su alcance, andando y disparando):

| Jugadores juntos | Conexiones por jugador | Vistos de cerca | Más en la multitud | Mensajes por jugador y segundo | De sus 10 más cercanos, sin ver 2 s |
|---|---|---|---|---|---|
| 80 | 39 | 17 | 12 | 245 | ninguno |
| 200 | 47 | 19 | 33 | 240 | ninguno |
| 300 | 49 | 20 | 42 | 247 | ninguno |
| 500 | 45 | 20 | 48 | 223 | 0,5 % |
| 1000 | 40 | 19 | 52 | 201 | 1,4 % |

El trabajo de un jugador es el mismo con 80 o con 1000 alrededor. Más allá de los unos 70 que ve uno a uno, el mapa de un árbol muestra el resto ([más abajo](#lo-que-una-persona-envia-a-cientos-una-charla-una-retransmision)).

## Ver toda la multitud

Además de los pocos que ve de cerca, un jugador ve el resto de la multitud a través de sus vecinos: dos veces por segundo, cada jugador dice a los jugadores más cercanos que lo ven dónde están los que él ve, a qué velocidad van y qué muestra el juego de ellos de lejos (`far` en el tipo: un equipo, un aspecto, la vida). Solo lo que ve de primera mano, de sus dueños, nunca lo que le contaron. `world.crowd()` los da, movidos por su velocidad entre dos avisos; dibújalos más ligeros.

```ts
type Fighter = { x: number; y: number; team: number; hp: number };
const fighter = own<Fighter, { dx: number; dy: number }>({
  idle: { dx: 0, dy: 0 },
  spawn: () => ({ x: 0, y: 0, team: 1, hp: 100 }),
  step: (f, i) => ({ ...f, x: f.x + i.dx, y: f.y + i.dy }),
  position: (f) => f,
  far: (f) => ({ team: f.team, hp: f.hp }), // lo que ven de él los jugadores lejanos
});
for (const c of world.crowd().values()) drawFar(c.place, c.look);
```

Lo que cuentan los vecinos puede ser falso (alguno puede mentir): nada de lo que cuenten cuenta para nada, y a un jugador al que se mira se le pasa a ver de cerca en medio segundo, y entonces lo cuenta su dueño.

## Actuar sobre muchos

- `world.affect(player, …)` sobre uno de la multitud: lo lleva el vecino que lo ve. Va firmado con la clave de este aparato, así que nadie puede cambiarlo ni inventarse uno por el camino, y su dueño lo aplica con sus reglas como siempre.
- `world.affectArea({ x, y }, radius, 'blast', data)`: cada cosa que estaba dentro en este tick recibe el golpe una vez, también las del que lo lanza. Llega a los jugadores que ven a quien lo lanza, y cada uno lo lleva una vez más a sus vecinos dentro del área, también firmado. Cada dueño comprueba dónde estaba su cosa en el tick de la explosión (`action.seen`), no dónde está cuando le llega.

## Ritmo completo para lo que importa

- Los estados de un jugador van a quien lo ve (cada uno con su alcance: una mira lo alarga, `world.sight(900)`).
- A ritmo completo solo a quienes lo miran: sus 6 más cercanos, su `focus(players)` (a quién apuntan, su equipo) y con quienes tuvieron que ver en los últimos 5 s. El resto recibe cada cosa cada 200 ms, calculada entre medias. El resultado de un golpe y una cosa que aparece van a todos al momento.
- Un jugador que sale de la vista desaparece de la pantalla al momento (`on('leave')` dice `far`), sin dibujarse como un Eco.

## Disparos justos para los dos

Un disparo (`affect`) va solo a su objetivo, con el tick en que la pantalla del tirador lo mostraba (`action.seen`). El objetivo guarda sus últimos 250 ms (`rewind`) y comprueba el disparo contra dónde estaba entonces: `ctx.at(action.seen)`.

```ts
type Fighter = { x: number; y: number; hp: number };
const fighter = own<Fighter, { dx: number; dy: number }>({
  idle: { dx: 0, dy: 0 },
  spawn: () => ({ x: 0, y: 0, hp: 100 }),
  step: (f, i) => ({ ...f, x: f.x + i.dx, y: f.y + i.dy }),
  position: (f) => f,
  affect: (f, a, ctx) => {
    const then = a.seen === undefined ? undefined : ctx.at(a.seen); // undefined: más antiguo que rewind
    const aim = a.data as { x: number; y: number };
    return then && Math.hypot(then.x - aim.x, then.y - aim.y) < 4 ? { ...f, hp: f.hp - 10 } : f;
  },
});
```

En la arena, así acierta entre el 93 y el 99 % de los disparos que apuntan a lo que veía el tirador (el resto se apuntó mientras la imagen del objetivo aún suavizaba un giro); comprobados contra dónde está el objetivo cuando llega el disparo, acertaría entre el 2 y el 4 %.

## Lo que puede ver cada jugador

Quien ve a un jugador recibe sus estados, salvo que el juego diga otra cosa. Un juego que oculta jugadores (paredes, niebla, invisibilidad, una mano de cartas) da al tipo `visibleTo`, y cada dueño envía su cosa solo a aquellos para los que devuelve `true`. `'far'` da a quien mira solo el aspecto `far` de la cosa en un sitio aproximado, en `world.crowd()`: una silueta caliente tras una pared, un punto en un radar.

```ts
type Soldier = { x: number; y: number; thermal: boolean };
const soldier = own<Soldier, { dx: number; dy: number; thermal?: boolean }>({
  idle: { dx: 0, dy: 0 },
  spawn: () => ({ x: 0, y: 0, thermal: false }),
  step: (s, i) => ({ x: s.x + i.dx, y: s.y + i.dy, thermal: i.thermal ?? s.thermal }),
  position: (s) => s,
  far: () => 'warm', // todo lo que muestra una mira a través de una pared
  eyes: (s) => ({ thermal: s.thermal }), // con qué ve este jugador, se cuenta a los demás
  visibleTo: (s, viewer) => {
    if (!viewer.place) return false;
    if (inView(s, viewer.place, viewer.spread + SPEED * 0.2)) return true; // las paredes y la niebla del propio juego
    return (viewer.eyes as { thermal?: boolean } | undefined)?.thermal ? 'far' : false;
  },
});
const world = await joinWorld({ hub, app: { id: 'ops', version: '1' }, things: { soldier }, sight: 300 });
```

- **Sitios aproximados.** Con `visibleTo` en un tipo, los jugadores cuentan su sitio a los demás solo en una rejilla (`grain` en `joinWorld`, por defecto una décima parte de `sight`), sin velocidad, en cuanto entran en otra celda. `viewer.place` es ese sitio aproximado; quien mira está a menos de `viewer.spread` de él (media diagonal de una celda), más lo que camine en unos 0,2 s: una regla que prefiera mostrar suma las dos cosas, como `inView` arriba.
- **Al momento, en los dos sentidos.** Una cosa que entra a la vista se envía con su siguiente estado (un cuarto de segundo como mucho). Una que se oculta desaparece de esa pantalla al momento, sin dibujarse como un Eco; se sigue enviando 150 ms después de ocultarse, para que un jugador en el borde no parpadee.
- **No se pasa.** En una aglomeración, un vecino cuenta a un jugador de los demás solo según la regla de su tipo para ese jugador.
- **También en una sala.** En una sala, cada jugador sentado cuenta a los demás su sitio aproximado y sus `eyes` cuando cambian, y decide la misma regla. `viewer.place` falta cuando el juego no tiene `position` (un juego de cartas): `visibleTo` decide solo por `eyes`.

En la arena con niebla (`npx tsx examples/arena/run.ts 60 fog`: luchadores visibles a 80 unidades, alcance 150) se dibuja cada luchador bien dentro de la niebla, se envía la mitad de estados (5 por jugador y segundo en lugar de 11) y ninguno llega a un jugador a más de unas 80 unidades fuera de la niebla (el sitio aproximado de quien mira, y los dos alejándose mientras se oculta). Los sitios aproximados de jugadores en movimiento cuestan más mensajes que los sitios con velocidad: 51 por jugador y segundo en total, en lugar de 38.

De qué protege: un tramposo que lea la red ve solo lo que su propia pantalla puede mostrar, más los sitios aproximados de quienes tiene cerca. De qué no: un jugador al que se le muestra algo puede pasárselo a un amigo fuera del juego, y cualquiera puede mentir sobre sus ojos o su sitio. Eso lo pilla Proof-of-Play.

## Lo que una persona envía a cientos: una charla, una retransmisión

Cada jugador ve a unas pocas decenas de otros uno a uno. Lo que una persona le cuenta a todos a la vez (las diapositivas de una charla, los comentarios de una partida) la obligaría a enviar a miles y a escuchar a miles. Unos árboles lo hacen en su lugar (`world.topic`): esa persona, la raíz, publica, firmado con la clave de su aparato, cada jugador lo pasa a unos pocos, y lo que envían los jugadores sube.

```ts
const talk: WorldTopic<{ page: number }> = world.topic('talk', { root: speaker, map: 100 });
talk.onData((t) => showSlide(t.page)); // todos, también quien habla
talk.add(1); // un aplauso: el total de esta persona crece
if (talk.isRoot) {
  talk.publish({ page: 3 });
  talk.onTotal((all) => showClaps(all)); // los de todos, cada uno contado una vez
}
for (const c of talk.map()?.cells ?? []) drawCrowd(c.x, c.y, c.players); // la forma de toda la multitud
```

- **Dos árboles.** Cada jugador pasa las cosas en uno de ellos y es una hoja en el otro, así que un jugador que se va, se atasca o miente está como mucho en un camino de cada jugador: lo que publica la raíz sigue llegando al momento por el otro camino, y un árbol que se queda detrás del otro menos de un segundo se arregla ahí. Si un árbol pierde tantos repetidores que se queda sin hueco, los jugadores que eran hojas en él también lo llevan hasta que vuelve a tenerlo. `paths: 1` reduce a la mitad los mensajes hacia abajo; entonces los que están debajo de un jugador cuya red se va esperan uno o dos segundos.
- **Quién lo pasa.** Ocho debajo de un ordenador, dos debajo de un móvil, y un ordenador ocupa el sitio de un móvil más cerca de la raíz. Un recién llegado pide sitio a sus vecinos del árbol, y si no a la raíz, que lo manda hacia abajo a donde hay hueco; uno cuyo padre se va pide primero a su abuelo. Nadie se conecta con la raíz salvo sus hijos; las conexiones de los árboles siguen abiertas en cualquier escena.
- **Totales, exactos.** `add` hace crecer el total acumulado de este jugador, firmado por él. Cada jugador pasa el más nuevo que recibió de cada uno y la raíz se queda con el más alto de cada uno, así que un total que llega dos veces, por los dos árboles, tarde u otra vez después de que un jugador se moviera cuenta una vez, y uno perdido con un jugador que se fue lo vuelven a enviar los de debajo (y su dueño cada 4 s mientras cambia). Para daño, puntos, votos emitidos. Nunca para dinero u objetos: para eso están los recibos firmados del hub.
- **Valores, baratos.** `set` da el valor de este jugador ahora (dónde está, un voto que puede cambiar), combinado por el camino (`reduce`: sumado, el mayor o el menor; un número o números por clave) y visto en la raíz con `onValue`. Vuelve a estar bien un momento después de que los jugadores se muevan; mientras tanto no es exacto.
- **Lo más nuevo, o cada mensaje.** Por defecto solo importa el mensaje más nuevo (un estado: los anteriores se saltan). Con `ordered`, cada mensaje llega a cada jugador una vez y en orden (un chat, las ediciones de un documento): cada jugador guarda los 256 últimos y uno que falta se pide a su padre; `onGap(from, to)` avisa de que algunos eran demasiado viejos para pedirlos (consigue el estado de otra forma). Un recién llegado empieza con el primer mensaje que recibe.
- **Confianza.** Lo que publica la raíz se comprueba con su clave: cualquier otra cosa por el camino se pasa, pero no se acepta. Cada total se comprueba en la raíz con la clave de su jugador antes de contar (como mucho 1000 por segundo en un ordenador y 200 en un móvil, `checks`; el resto espera su turno): uno falsificado por el camino nunca cuenta, se avisa al hijo del que vino y desde entonces comprueba cada total que pasa, y al jugador que vuelve a falsificar se le suelta y se le rechaza diez minutos. Lo que una firma no puede decir es si los golpes eran posibles: compruébalo en la raíz (ningún golpe mayor de lo que hace un arma, no más de los que puede dar un jugador).
- **El mapa.** Con `map`, cada jugador dice su celda y la raíz las cuenta una vez por segundo; todos reciben el recuento: la forma de toda la multitud, más allá de los que ve uno a uno.

Aquí la raíz de un árbol es fija: los árboles se paran si se va. Lo que cambian varios, o tiene que sobrevivir a quien lo lleva (un boss de mundo), no es un topic, sino una [cosa compartida que sigue una multitud](#la-sigue-una-multitud-un-boss-de-mundo): su raíz es el líder de su comité, y otro toma los árboles.

## La sigue una multitud: un boss de mundo

Con `crowd`, el líder del comité es también la raíz de dos árboles ([Lo que una persona envía a cientos](#lo-que-una-persona-envia-a-cientos-una-charla-una-retransmision)): su estado baja por ellos a todos los que la siguen, por lejos que estén, y lo que suma cada jugador sube por ellos, comprobado en la raíz y contado por el comité.

```ts
type WorldDragon = { hp: number };
const raid: WorldShared<WorldDragon, never> = world.shared('world-dragon', {
  importance: 'high',
  crowd: true,
  keep: (player) => nearLair(world, player), // solo los jugadores cerca (y vivos) pueden llevarla
  spawn: () => ({ hp: 1_000_000 }),
  step: (d: WorldDragon, _acts, _near, ctx) => ({ hp: d.hp - [...ctx.added.values()].reduce((n, v) => n + v, 0) }),
});
raid.add(25); // un golpe, de cualquiera que la siga
```

- **Un líder nuevo toma los árboles.** Enseña un mandato: su turno y los votos firmados de la mayoría del comité anterior. Cada jugador lo comprueba antes de seguirlo, así que nadie sigue una raíz falsa; los árboles se quedan, la raíz nueva conserva a los jugadores que tiene debajo, los que estaban debajo de la vieja se unen a ella, y cada jugador vuelve a enviar su total, así que ningún golpe se pierde ni cuenta dos veces. El suplente es la raíz del segundo árbol: pasa por él el estado del líder (firmado por el líder, así que no puede cambiarlo) y, mientras el líder llega tarde, lo que predice; un suplente que pasa a dirigir conserva su árbol, y la raíz de un árbol no pasa nada en el otro, así que la multitud nunca espera a que se arregle un árbol. En una red simulada con 120 jugadores siguiendo un boss que llevan cinco: cuando el líder se cayó o se fue su red, ningún jugador pasó más de 0,35 s sin un estado nuevo del boss (el jugador mediano, 0,24 s; su pantalla siguió corriendo el boss mientras) y toda la multitud siguió al líder nuevo entre 1,0 y 1,3 s después; cuando lo mataron y volvió en otro sitio (`keep` dijo que no), pasó el mando a su suplente en el acto, y ningún jugador pasó más de 0,35 s sin uno; un líder cuyos mensajes llegaban 800 ms tarde se sustituyó y se siguió en 1,1 a 1,4 s; tras una partición solo siguió el lado con la mayoría del comité, y después cada golpe contó una vez.
- **`keep`**: quién puede llevarla. Los jugadores lejos de ella la siguen pero nunca la dirigen ni empiezan un comité propio; uno que ya no puede llevarla (lo mataron y volvió en otro sitio: el líder, su suplente o cualquier miembro) sale de su comité en el acto, y un líder pasa antes el mando a su suplente, así que nadie espera; en el mundo abierto un primer comité espera unos segundos a ver a los jugadores cerca, y dos que se formaron por separado antes de verse acaban siendo uno (el líder que cede firma que sigue al otro, y los que lo seguían siguen también a ese). También se encuentran a través de la multitud: cada 3 s cada jugador le dice a un vecino al azar qué raíz sigue; uno que sigue a otro comité enseña su mandato, y cede el líder con el turno más bajo (con el mismo turno, el que va muy por detrás; si no, el de id más alto). Dos comités empezados por separado en una multitud mezclada de 80 eran uno, seguido por todos, unos 2 s después.
- **Lo que le hace la multitud** (`act`: recoger un cofre) va al comité directamente desde un jugador enlazado con un miembro, y subiendo por los árboles hasta el líder desde los demás, firmado por su jugador: de una forma u otra se ejecuta una vez, también con un cambio de líder. Cada repetidor pasa 20 por segundo de cada jugador, así que uno que inunda no ocupa el sitio de nadie.
- **La forma de la multitud**: con `crowd: { map: 10 }`, `raid.map()` da cuántos de los que la siguen hay en cada celda, como el mapa de un topic, con un segundo o dos de retraso: dibújalo debajo de los que una pantalla ve uno a uno.

En la arena con un boss (`npx tsx examples/arena/run.ts 1000 boss`: todos apiñados, a partir de 500 tan juntos como 500, luchando entre sí y golpeando al boss una vez por segundo; ocho jugadores que guardan su guarida lo llevan, y a mitad de camino su líder se cae):

| Jugadores | Cada cambio del boss de más de 0,5 s, en pantalla | Profundidad de los árboles | Mensajes de los árboles que recibe su raíz por segundo | Toda la multitud ve el estado del siguiente líder | Golpes contados |
|---|---|---|---|---|---|
| 80 | 99,9 a 100 % | 2 a 4 | 32 a 39 | entre 1,2 y 1,4 s tras la caída (12 semillas) | cada uno que salió de su jugador, una vez |
| 1000 | 99,9 % | 5 | 115 | 2,8 s | cada uno que salió de su jugador, una vez |

El líder oye un par de cientos de mensajes por segundo en vez de miles de golpes; lo que se pierde en una caída es el último golpe del jugador que se cayó, si aún no había salido de él.

Con 2.000 jugadores apiñados alrededor de un boss (`npx tsx examples/worldboss/run.ts 2000`, versión 0.6), la raíz recibió 110 mensajes por segundo y la multitud vio el estado del siguiente líder 1,6 s después de la caída; los 45.192 golpes contaron una vez, y cada jugador envió 249 mensajes por segundo (239 con 1.000). Lo que sí empeora un poco es la imagen: cada jugador tenía en pantalla al 94 % de sus seis más cercanos, frente al 97 % con 1.000.

Con 3.000: 153 mensajes por segundo en la raíz, el estado del siguiente líder 1,6 s después de la caída, 244 mensajes por segundo de cada jugador, y el 89,5 % de los seis más cercanos en pantalla. Los 70.225 golpes se contaron, pero al acabar la prueba, 4 s después del último cofre, algunas pantallas aún mostraban 37 menos: los últimos golpes de un jugador pueden tardar unos segundos en llegar a todos.

## Las salas, encima

Una sala es un grupo con plazas sobre las mismas conexiones: entrar en una saca del mundo abierto (los demás ven irse al jugador al momento) y salir de ella vuelve a él. Una sala de más de 16 plazas (un battle royale) también funciona por zonas cuando el juego tiene `position` y `sight`: cada jugador sentado se conecta solo con los cercanos, y `players` y `join`/`leave` siguen a la vista. El hub deja entrar en ella a tantos como diga el `max` de su tipo.

## Límites

- El hub deja entrar a 1.000 jugadores a la vez en un mundo abierto. Uno más no ve a nadie hasta que alguien sale (se vuelve a preguntar cada 15 s, y se dice en la consola): sube `w:` y `m:` en el `roomLimits` del hub, o abre más [mundos](/es/guide/rooms). En [Cuántos jugadores](/es/guide/scaling#cuantos-jugadores) están todos los límites.
- Cada jugador dice dónde está. Un tramposo puede decir que está en otro sitio para ver allí; los testigos de Proof-of-Play son los que pillan los movimientos imposibles.
- Las demás cosas de un jugador (un bot) las ve quien ve al jugador, salvo que su tipo tenga `visibleTo`.

## Pruébalo

<Demo src="/demos/concepts/move.html" title="Moverse y verse" code="examples/concepts/move/main.ts" />

## Si algo falla, y qué sigue

- No aparece nadie: la cosa `own` necesita `position` y `joinWorld` necesita `sight`, en las mismas unidades.
- Sigue con [partidas grandes](/es/guide/big-matches), [esconder la latencia](/es/guide/latency) y [3D y motores](/es/guide/3d).
