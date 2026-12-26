# El mundo abierto

Un mundo para todo el juego, sin salas ni sectores: cada jugador ve lo que tiene cerca, y el trabajo de su aparato depende de lo que ve, no de cuántos juegan. Un shooter, un MMO, un espacio social.

```ts
type Hero = { x: number; y: number };
const hero = own<Hero, { dx: number; dy: number }>({
  idle: { dx: 0, dy: 0 },
  spawn: () => ({ x: 0, y: 0 }),
  step: (h, i) => ({ x: h.x + i.dx, y: h.y + i.dy }),
  position: (h) => h, // dónde está: el mundo abierto lo necesita
});
const world = await joinWorld({ hub, game: { id: 'arena', version: '1' }, things: { hero }, sight: 300 });
for (const h of world.view<Hero>('hero').values()) draw(h.state); // este jugador y los que tiene a la vista
```

Un jugador que no está en una sala está en el mundo abierto cuando su tipo `own` tiene `position` y el juego da un alcance de vista, `sight` (en las mismas unidades). Un juego 3D pasa los dos ejes de su suelo como `x` e `y`.

## Cómo se encuentran los jugadores

- **Celdas.** Cada jugador es un punto, y el mapa se reparte solo en celdas alrededor de los jugadores (Voronoi). Cada uno se conecta solo con los jugadores cuyas celdas tocan la suya y con los que tiene a la vista, un poco más allá para que la conexión esté abierta antes de que entren en la vista. Un sitio lleno de gente solo tiene celdas pequeñas: nadie hace de anfitrión.
- **Presentaciones.** Un vecino que ve acercarse a alguien lo presenta, primero a los más cercanos a ti. Basta con conocer a los vecinos de tu celda para enterarte de quién entra en tu zona.
- **Cómo entrar.** La sala `w:<juego>` del hub dice quién está en el mundo abierto (no dónde). Un recién llegado pregunta a uno de ellos, el más cercano en el Netmap; la pregunta pasa a quien esté más cerca del sitio del recién llegado hasta que nadie lo está más, y ese jugador lo recibe con los jugadores de alrededor.
- **Sitios con velocidad.** El sitio de cada jugador llega a sus vecinos con su velocidad; ellos calculan dónde está con ambos, y se envía uno nuevo cuando el cálculo se desvía una vigésima parte del alcance. Andar en línea recta cuesta un mensaje por segundo.
- **Conexiones por la malla.** Una conexión nueva se señaliza a través de un jugador ya conectado a los dos, sellada: unas pocas idas y vueltas, no las consultas del hub ([Weave](/es/guide/weave#conexiones-abiertas-por-la-malla)). En la arena, el 87 % de las conexiones se abren así, el 98 % en una aglomeración.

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

El trabajo de un jugador es el mismo con 80 o con 1000 alrededor. Más allá de los unos 70 que ve uno a uno, el mapa de un árbol muestra el resto ([más abajo](#algo-que-siguen-muchos-un-boss-un-marcador-un-documento)).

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
const world = await joinWorld({ hub, game: { id: 'ops', version: '1' }, things: { soldier }, sight: 300 });
```

- **Sitios aproximados.** Con `visibleTo` en un tipo, los jugadores cuentan su sitio a los demás solo en una rejilla (`grain` en `joinWorld`, por defecto una décima parte de `sight`), sin velocidad, en cuanto entran en otra celda. `viewer.place` es ese sitio aproximado; quien mira está a menos de `viewer.spread` de él (media diagonal de una celda), más lo que camine en unos 0,2 s: una regla que prefiera mostrar suma las dos cosas, como `inView` arriba.
- **Al momento, en los dos sentidos.** Una cosa que entra a la vista se envía con su siguiente estado (un cuarto de segundo como mucho). Una que se oculta desaparece de esa pantalla al momento, sin dibujarse como un Eco; se sigue enviando 150 ms después de ocultarse, para que un jugador en el borde no parpadee.
- **No se pasa.** En una aglomeración, un vecino cuenta a un jugador de los demás solo según la regla de su tipo para ese jugador.
- **También en una sala.** En una sala, cada jugador sentado cuenta a los demás su sitio aproximado y sus `eyes` cuando cambian, y decide la misma regla. `viewer.place` falta cuando el juego no tiene `position` (un juego de cartas): `visibleTo` decide solo por `eyes`.

En la arena con niebla (`npx tsx examples/arena/run.ts 60 fog`: luchadores visibles a 80 unidades, alcance 150) se dibuja cada luchador bien dentro de la niebla, se envía la mitad de estados (5 por jugador y segundo en lugar de 11) y ninguno llega a un jugador a más de unas 80 unidades fuera de la niebla (el sitio aproximado de quien mira, y los dos alejándose mientras se oculta). Los sitios aproximados de jugadores en movimiento cuestan más mensajes que los sitios con velocidad: 51 por jugador y segundo en total, en lugar de 38.

De qué protege: un tramposo que lea la red ve solo lo que su propia pantalla puede mostrar, más los sitios aproximados de quienes tiene cerca. De qué no: un jugador al que se le muestra algo puede pasárselo a un amigo fuera del juego, y cualquiera puede mentir sobre sus ojos o su sitio. Eso lo pilla Proof-of-Play.

## Algo que siguen muchos: un boss, un marcador, un documento

Cada jugador ve a unas pocas decenas de otros uno a uno. Algo que todos los de alrededor siguen a la vez (un boss del mundo, el marcador de un asedio, un documento compartido) obligaría a su dueño a enviar a miles y a escuchar a miles. Unos árboles lo hacen en su lugar (`world.topic`): la raíz publica, firmado con la clave de su aparato, cada jugador lo pasa a unos pocos, y lo que envían los jugadores sube.

```ts
type BossState = { hp: number; phase: number };
const boss: WorldTopic<BossState> = world.topic('boss:dragon', { root: ownerId, map: 100 });
boss.onData((b) => drawBoss(b)); // todos, también el dueño
boss.add(25); // un golpe: el total de este jugador crece
if (boss.isRoot) {
  boss.onTotal((all, added) => (hp = maxHp - all)); // los golpes de cada jugador, cada uno contado una vez
  boss.publish({ hp, phase }); // diez veces por segundo
}
for (const c of boss.map()?.cells ?? []) drawCrowd(c.x, c.y, c.players); // la forma de toda la multitud
```

- **Dos árboles.** Cada jugador pasa las cosas en uno de ellos y es una hoja en el otro, así que un jugador que se va, se atasca o miente está como mucho en un camino de cada jugador: lo que publica la raíz sigue llegando al momento por el otro camino, y un árbol que se queda detrás del otro menos de un segundo se arregla ahí. Si un árbol pierde tantos repetidores que se queda sin hueco, los jugadores que eran hojas en él también lo llevan hasta que vuelve a tenerlo. `paths: 1` reduce a la mitad los mensajes hacia abajo; entonces los que están debajo de un jugador cuya red se va esperan uno o dos segundos.
- **Quién lo pasa.** Ocho debajo de un ordenador, dos debajo de un móvil, y un ordenador ocupa el sitio de un móvil más cerca de la raíz. Un recién llegado pide sitio a sus vecinos del árbol, y si no a la raíz, que lo manda hacia abajo a donde hay hueco; uno cuyo padre se va pide primero a su abuelo. Nadie se conecta con la raíz salvo sus hijos; las conexiones de los árboles siguen abiertas en cualquier escena.
- **Totales, exactos.** `add` hace crecer el total acumulado de este jugador, firmado por él. Cada jugador pasa el más nuevo que recibió de cada uno y la raíz se queda con el más alto de cada uno, así que un total que llega dos veces, por los dos árboles, tarde u otra vez después de que un jugador se moviera cuenta una vez, y uno perdido con un jugador que se fue lo vuelven a enviar los de debajo (y su dueño cada 4 s mientras cambia). Para daño, puntos, votos emitidos. Nunca para dinero u objetos: para eso están los recibos firmados del hub.
- **Valores, baratos.** `set` da el valor de este jugador ahora (dónde está, un voto que puede cambiar), combinado por el camino (`reduce`: sumado, el mayor o el menor; un número o números por clave) y visto en la raíz con `onValue`. Vuelve a estar bien un momento después de que los jugadores se muevan; mientras tanto no es exacto.
- **Lo más nuevo, o cada mensaje.** Por defecto solo importa el mensaje más nuevo (un estado: los anteriores se saltan). Con `ordered`, cada mensaje llega a cada jugador una vez y en orden (un chat, las ediciones de un documento): cada jugador guarda los 256 últimos y uno que falta se pide a su padre; `onGap(from, to)` avisa de que algunos eran demasiado viejos para pedirlos (consigue el estado de otra forma). Un recién llegado empieza con el primer mensaje que recibe.
- **Confianza.** Lo que publica la raíz se comprueba con su clave: cualquier otra cosa por el camino se pasa, pero no se acepta. Cada total se comprueba en la raíz con la clave de su jugador antes de contar (como mucho 1000 por segundo en un ordenador y 200 en un móvil, `checks`; el resto espera su turno): uno falsificado por el camino nunca cuenta, se avisa al hijo del que vino y desde entonces comprueba cada total que pasa, y al jugador que vuelve a falsificar se le suelta y se le rechaza diez minutos. Lo que una firma no puede decir es si los golpes eran posibles: compruébalo en la raíz (ningún golpe mayor de lo que hace un arma, no más de los que puede dar un jugador), como hará Proof-of-Play.
- **El mapa.** Con `map`, cada jugador dice su celda y la raíz las cuenta una vez por segundo; todos reciben el recuento: la forma de toda la multitud, más allá de los que ve uno a uno.

Aquí la raíz de un árbol es fija: los árboles se paran si se va. Algo que siguen muchos y que tiene que sobrevivir a quien lo lleva (un boss de mundo) es una [cosa compartida que sigue una multitud](#la-sigue-una-multitud-un-boss-de-mundo): su raíz es el líder de su comité, y otro toma los árboles.

## Una cosa que llevan unos pocos: un boss, la pelota, una puerta

Una cosa que corre para todos se pararía cuando se va su dueño. `world.shared` se la da en su lugar a un comité pequeño de los jugadores de aquí (los de la sala, o los que ve este): uno dirige, reúne las acciones enviadas a la cosa y ejecuta cada tick; los demás también ejecutan cada tick y dicen si les salió lo mismo.

```ts
type Dragon = { hp: number };
type Hit = { damage: number };
const boss: WorldShared<Dragon, Hit> = world.shared('dragon', {
  importance: 'high', // tres miembros (ver committeeSize)
  spawn: () => ({ hp: 10_000 }),
  step: (d: Dragon, hits: readonly Action<Hit>[]) => ({ hp: d.hp - hits.reduce((n, h) => n + h.data.damage, 0) }),
});
boss.act('hit', { damage: 7 }); // ejecutada una vez, en el siguiente tick de quien dirige
boss.onState((d, tick, confirmed) => draw(d)); // todas las pantallas; el botín, solo confirmado
```

- **Nadie espera a sus ticks.** Un miembro muestra el tick que toca por el reloj (`boss.tick`), predicho con las acciones que tiene, y nada de lo que mostró va hacia atrás. Una pantalla de fuera del comité muestra el estado más nuevo que recibió, y mientras el siguiente llega tarde (dos ticks después de cuando llegó) lo corre por sí sola, sin acciones, sin posiciones y sin nada sumado (lo que la cosa hace por sí sola: temporizadores, ataques que caen, movimiento), así que nunca se para; no decide nada por los jugadores (a quién atacar después), que espera al estado del líder. El estado del líder sustituye a una predicción cuando llega (`boss.predicted`, `boss.newest`: el tick más nuevo del líder que tiene esta pantalla). `predict: 'late'`: un miembro muestra el tick más nuevo del líder, predicho solo mientras sus ticks llegan tarde.
- **Una cosa que nadie toca está quieta.** Mientras sus ticks no cambian nada (una puerta que nadie abre, un cofre que nadie coge), su líder envía a sus miembros un tick solo de vez en cuando y los demás reciben su estado una vez por segundo; el primer uso la despierta en el acto. En una sala de seis, una puerta que nadie usaba costó de 10 a 12 mensajes por segundo en vez de 39.
- **Que se vaya su líder no detiene a nadie.** Su suplente (el miembro que va después, un ordenador antes que un móvil) toma el relevo en menos de un segundo, desde lo que predijo; mientras los ticks del líder llegan tarde, el suplente envía a los demás lo que predice. Cada acción se envía a cada miembro, así que ninguna se pierde ni se ejecuta dos veces. Con cinco jugadores en una sala y su líder yéndose en mitad del combate, los 32 golpes contaron una vez en cada pantalla; un líder cuya pestaña pasa a segundo plano pasa antes el mando a su suplente.
- **Un líder lento no ralentiza a nadie**: uno cuyos ticks se quedan atrás se sustituye igual, y a un miembro lento sencillamente no se le espera.
- **Lo que se guarda va por `confirmed`**: el último tick que tiene la mayoría del comité, nunca una predicción. El daño se ve al momento; el botín, una puntuación o una victoria lo esperan.
- **Botín que guarda el hub** (`gives`): di lo que da de valor cada tick (`gives: (before, after) => (!before.owner && after.owner ? [{ id: 'fight-12/chest-3', player: after.owner, items: [{ kind: 'loot.chest' }] }] : [])`). Cuando el tick está confirmado, sus miembros firman un recibo `grant` por cada regalo (nunca el que lo recibe) y su líder lo envía al hub, que lo guarda una vez, también si el líder se va justo después. El hub lo acepta de jueces con reputación o, con `committeeValuePerHour`, de dos jugadores como mínimo, hasta ese valor por hora para cada jugador que lo recibe: unos pocos amigos solos con una cosa pueden darse eso y no más, y un comité de dos cuyo otro miembro recibe el botín no da nada. Los jugadores sin reputación solo dan: nunca quitan, mueven ni cambian lo que tiene un jugador, ni ponen una puntuación en una clasificación. En una sala de cinco, un cofre cogido estaba en las posesiones de quien lo cogió unos segundos después, una vez. Lo que da es de su jugador al momento, y no puede pasar a otro en un minuto (`committeeHoldSeconds`; `0`: al momento), así una trampa se [deshace](/es/guide/hub#deshacer-lo-que-causo-una-trampa) antes de llegar a nadie.
- **Se guarda mientras no hay nadie cerca** (`sleep: { space, version, wake }`): en el mundo abierto, un boss muerto sigue muerto y un cofre abierto sigue abierto cuando todos se van (las cosas de una sala acaban con ella). Después de que los jugadores le hagan algo, cuando paran 2 s (cada 30 s si siguen), su comité firma su estado y cuándo, cada miembro comprobando la hora con su propio reloj, y su líder lo guarda en el hub (un espacio que el hub tiene en `committeeSpaces`, `'sleep'` por defecto; firman dos cuentas, la misma confianza que su botín). Lo que el tiempo solo le hace nunca se guarda: `wake` lo vuelve a dar. El siguiente comité que empieza desde `spawn` lo lee antes de tomar lo que hacen los jugadores (1,5 s como mucho; si el hub tarda más, la cosa sigue como recién creada mientras tanto, `provisional` y sin dar nada, y cuando el hub contesta es lo que se guardó, con todo lo que hicieron los jugadores desde entonces encima: un boss muerto nunca vuelve porque el hub fuera lento). **Lo que el tiempo le hizo es cosa del juego**: `wake(state, sleptMs)` da lo que es la cosa tras ese tiempo sin nadie cerca (un boss curado, movido por su ruta, el botín desaparecido), o undefined si ya no es válida (empieza como recién creada). Escríbelo como lo que `step` habría dado sin nadie cerca, calculado de una vez, para que los dos coincidan tanto si los jugadores se quedaron como si se fueron; da a los regalos ids sacados del estado (`fight-12`), así un boss que despierta muerto nunca vuelve a dar nada. Un estado guardado por otra `version` del juego no se despierta, y el que guardó una versión más nueva nunca se pisa. El hub suelta lo que nadie escribe en 90 días (`committeeKeepDays`); una cosa a la que alguien vuelve tras una semana se guarda otra vez. Cada miembro lee el hub y la despierta él mismo, y comprueba con ello el tick del líder: un líder que la despierta de otra forma es sustituido, como en cualquier tick. Dos comités que la despiertan a la vez se encuentran y uno cede; el hub guarda cada versión una vez. Un comité de uno no guarda nada: no hay dos cuentas que firmen. En los tests un boss que mataron cuatro jugadores seguía muerto para los tres que llegaron después; uno herido se había curado tanto como si se hubieran quedado, su botín había desaparecido, y una versión más nueva del juego lo empezó como recién creado.
- **Misiones** (también `gives`): un regalo con un `kind` del juego y sus `data`, en lugar de botín, es una nota que el hub guarda en el libro de cuentas del jugador, firmada por el comité a partir de un tick confirmado, nunca de lo que dice una pantalla: `{ id: 'fight-12/wolves', player, kind: 'quest', data: { quest: 'wolves', step: 2 } }`. El juego reconstruye el avance de una misión desde el libro de cuentas (`game.rebuild`, [Economía](/es/recipes/economy#_3-estado-propio-desde-el-libro-de-cuentas)); la recompensa es un regalo aparte cuando se confirma el último paso.
- **Intentos: se ven al momento, se guardan al confirmarse** (`attempt`): para lo que puede no salir (dos jugadores abren el mismo cofre), `const { outcome } = chest.attempt('pick', null)` actúa como `act`, y `outcome` dice cómo fue cuando se confirma el tick en que corrió: `confirmed`, `conflict` (el paso lo rechazó con `ctx.refuse(action)`: otro llegó antes) o `undone` (nunca corrió: se perdió por el camino o llegó tarde; corre en los 3 s siguientes a hacerse o nunca, así `undone` es definitivo). Muéstralo al momento y deshazlo en pantalla si no se confirma. Un jugador de fuera del comité lo sabe con el estado que le envía el líder; con `crowd`, por los árboles con los 64 intentos más recientes. En los tests, a dos jugadores que cogían un cofre a la vez se les dijo `confirmed` y `conflict` según lo que decía el cofre en todas las pantallas, y a uno cuyo mensaje se perdió se le dijo `undone` y no corrió cuando llegó más tarde.
- **Orden justo** (`fair`, ms): dentro de un tick las acciones van en el orden en que se hicieron (el tiempo de cada una, con 250 ms hacia atrás como mucho desde que llegó; si llegó directamente de su jugador, la mitad de la ida y vuelta de ese jugador y 30 ms como mucho, así un jugador cercano no puede decir que actuó antes que uno lejano). Con `fair: 200`, una acción corre solo cuando han pasado 200 ms desde que se hizo, así un jugador más lejos del líder que cogió antes se lleva el cofre: estar cerca del líder no da ventaja, y cada acción espera eso más. Para cofres disputados y carreras a una meta; déjalo en 0 para un combate.
- **La pelota sigue a quien la toca** (`lead`): di quién debería dirigirla según su estado (`lead: (ball) => ball.holder`), y la dirección pasa a ese jugador uno o dos ticks después de tocarla, así su regate no espera a nadie; los demás ven la pelota por sus ticks. Nunca dos líderes, ninguna patada perdida; mientras alguien la tiene, la dirección se queda con ese jugador, por lejos que esté.
- **No todos en un mismo Wi-Fi**: los demás miembros son jugadores de otras redes que la del líder mientras haya suficientes (dos hermanos en un mismo Wi-Fi no son líder y suplente), así que si se va esa red solo cae el líder.
- **En una red partida** sigue el lado que tiene la mayoría del comité, y a los 10 s el otro también, por su cuenta; al volver a juntarse sigue el lado mayor, con todo lo que se hizo en cualquiera de los dos, una vez, y el hub da cada regalo una vez, a un solo jugador.
- **Cada sitio tiene la suya**: el boss de una sala no es el del mundo abierto, aunque el juego pida los dos con el mismo id. Entrar en una sala empieza (o sigue) el de la sala; al volver al mundo, está como lo dejaron los que se quedaron.
- **Quién.** Se elige con hashing de encuentro, igual en todas las pantallas, siguiendo a quien está cerca; un móvil cuenta menos que un ordenador. `importance` fija el tamaño: `normal` dos, `high` tres, `critical` cinco. Su líder es el miembro más cercano a los demás en el Netmap: uno lejos de ellos (en otro continente, por ejemplo) pasa el mando a un miembro más cercano a los pocos segundos, sin que nadie espere, también un móvil a un ordenador, y uno que dice estar más cerca de lo que dicen sus idas y vueltas nunca se toma por cercano. En el mundo abierto, cerca incluye también a la multitud que ven sus vecinos, así que en una multitud apiñada, donde los que pueden llevarla rara vez están entre los pocos más cercanos de uno, sigue teniendo todos sus miembros.
- **En un sitio lleno de gente,** un líder solo ve a los jugadores más cercanos a él, y uno al que no ve puede estar justo al lado de la cosa. Ese jugador pide sus estados, y está enlazado con su líder y su suplente mientras la sigue. Cada jugador dice además a los que ve, de uno en uno, quién lleva cada cosa (cada 250 ms mientras es noticia, luego cada 2 s): dos comités que empezaron por separado, sin verse, se hacen uno, y un recién llegado encuentra el que hay. El líder envía a cada seguidor uno a uno, a 64 por tick como mucho: con más, cada uno recibe uno de cada dos, de cada tres… y entre uno y otro su pantalla sigue ejecutando la cosa. Para más de unos treinta, declara la cosa con [`crowd`](#la-sigue-una-multitud-un-boss-de-mundo) (la consola lo dice cuando pasa): la pasan entre todos, y a su líder le cuesta lo mismo con cien que con diez mil.
- **Un miembro que se va sin decir nada** (se fue su red y aún no se ve cerrado su enlace) sale tras dos arriendos en silencio y se sustituye, así que el siguiente que se vaya no deja al comité sin su mayoría. Al que sale se le avisa, y nunca se presenta solo.
- **Los puntos que tienen que ser exactos** van con `add`: `boss.add(25)` aumenta el total de este jugador para ella, firmado, y el paso ve lo que sumó cada jugador desde el tick anterior en `ctx.added`, cada golpe una vez dirija quien dirija.
- **Todavía no.** De tres, si se van el líder y otro miembro en el mismo momento, la cosa espera hasta que vuelva uno. Sus miembros sustituyen a un líder que miente (el hash de un tick, un total que nadie firmó), pero no a dos de tres que mienten juntos: eso lo cierra la auditoría de fuera de Proof-of-Play. Un jugador de fuera del comité solo sigue a un líder que muestran sus mandatos (con `crowd` o sin él); uno que no conoce ninguno toma el primero correcto que le enseñan.

#### Cada cuánto hace tick

`tickMs` (100 por defecto) es lo que espera una acción al tick siguiente (la mitad de media) y cuántos mensajes cuesta: cada tick va del líder a cada miembro y vuelve, y a cada jugador que la sigue (por los árboles, con `crowd`). Con la predicción continua ninguna pantalla espera a los ticks, así que un tick solo tiene que ser tan corto como cambia la cosa.

| Tipo de cosa | `tickMs` | |
|---|---|---|
| Un combate donde cada golpe debe verse al momento (un duelo, un boss pequeño) | 50 | Una acción espera 25 ms de media; el doble de mensajes que por defecto |
| Un boss, un boss de mundo | 100 | Por defecto: el ejemplo del boss de mundo con 300 jugadores, 46 mensajes por segundo en la raíz de los árboles |
| Una puerta, un cofre, un ascensor, un punto de captura | 250 a 500 | Cambia unas pocas veces por minuto: una quinta parte de los mensajes, o menos |

#### Cosas que no lleva nadie: `ambient`

Lo que solo depende de la hora no necesita comité: el día y la noche, el tiempo, la ruta de una patrulla, los precios de un mercado. `world.ambient` lo calcula en cada pantalla a partir de la hora del hub, igual en todas, sin mensajes.

```ts
type Weather = { sky: 'clear' | 'rain'; wind: number };
const weather: WorldAmbient<Weather> = world.ambient('weather', {
  tickMs: 60_000, // un estado nuevo cada minuto
  at: (minute, ctx) => ({ sky: Math.floor(minute / 30) % 2 ? 'rain' : 'clear', wind: Math.round(ctx.random() * 40) }),
});
weather.onState((w) => drawSky(w));
```

`at(tick, ctx)` recibe el tick (el 0 es el 0 del reloj del hub) y números aleatorios iguales en todas las pantallas para el mismo tick. Lo que cambian los jugadores (una puerta que abren, un recurso que recogen) es en cambio una cosa compartida; su calendario (un boss cada dos horas) es un `EventCalendar` con el mismo reloj.

### La sigue una multitud: un boss de mundo

Con `crowd`, el líder del comité es también la raíz de dos árboles ([Algo que siguen muchos](#algo-que-siguen-muchos-un-boss-un-marcador-un-documento)): su estado baja por ellos a todos los que la siguen, por lejos que estén, y lo que suma cada jugador sube por ellos, comprobado en la raíz y contado por el comité.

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

## Las salas, encima

Una sala es un grupo con plazas sobre las mismas conexiones: entrar en una saca del mundo abierto (los demás ven irse al jugador al momento) y salir de ella vuelve a él. Una sala de más de 16 plazas (un battle royale) también funciona por zonas cuando el juego tiene `position` y `sight`: cada jugador sentado se conecta solo con los cercanos, y `players` y `join`/`leave` siguen a la vista. El hub deja entrar en ella a tantos como diga el `max` de su tipo.

## Límites

- El hub deja entrar a 1.000 jugadores a la vez en un mundo abierto. Uno más no ve a nadie hasta que alguien sale (se vuelve a preguntar cada 15 s, y se dice en la consola): sube `w:` y `m:` en el `roomLimits` del hub, o abre más [mundos](/es/recipes/worlds). En [Cuántos jugadores](/es/guide/scaling#cuantos-jugadores) están todos los límites.
- Cada jugador dice dónde está. Un tramposo puede decir que está en otro sitio para ver allí; los testigos de Proof-of-Play son los que pillan los movimientos imposibles.
- Las demás cosas de un jugador (un bot) las ve quien ve al jugador, salvo que su tipo tenga `visibleTo`.
