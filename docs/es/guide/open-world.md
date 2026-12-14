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
- **Presentaciones.** Un vecino que ve acercarse a alguien lo presenta. Basta con conocer a los vecinos de tu celda para enterarte de quién entra en tu zona.
- **Cómo entrar.** La sala `w:<juego>` del hub dice quién está en el mundo abierto (no dónde). Un recién llegado pregunta a uno de ellos, el más cercano en el Netmap; la pregunta pasa a quien esté más cerca del sitio del recién llegado hasta que nadie lo está más, y ese jugador lo recibe con los jugadores de alrededor.
- **Sitios con velocidad.** El sitio de cada jugador llega a sus vecinos con su velocidad; ellos calculan dónde está con ambos, y se envía uno nuevo cuando el cálculo se desvía una vigésima parte del alcance. Andar en línea recta cuesta un mensaje por segundo.

El [ejemplo de arena](https://github.com/serot-dev/mesh2play/blob/main/examples/arena/run.ts) mueve jugadores por una red simulada (60 ± 20 ms, 2 % perdido), con el mapa igual de lleno sea cual sea su número:

| Jugadores | Conexiones por jugador | Mensajes por jugador y segundo | Parejas a la vista sin verse |
|---|---|---|---|
| 60 | 11 | 37 | 0 |
| 200 | 12 | 36 | 0 |

```bash
npx tsx examples/arena/run.ts 200
```

## Aglomeraciones

En una aglomeración cada jugador solo ve a sus 16 más cercanos (10 en móvil, `crowd` en `joinWorld`), más a quien enfoca y a quien le disparó o a quien disparó en los últimos 5 s, y cada uno dice a sus vecinos a quién ve: los estados de un jugador solo van a esos. En la aglomeración de la arena (`npx tsx examples/arena/run.ts 150 crowd`: 150 jugadores en un cuadrado más pequeño que su alcance) cada uno ve de 16 a 26 y se conecta con unos 50, no con 149.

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

En la aglomeración de 150 de la arena, cada jugador ve unos 19 de cerca y 26 más en la multitud. Lo que cuentan los vecinos puede ser falso (alguno puede mentir): nada de lo que cuenten cuenta para nada, y a un jugador al que se mira se le pasa a ver de cerca en medio segundo, y entonces lo cuenta su dueño.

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

## Las salas, encima

Una sala es un grupo con plazas sobre las mismas conexiones: entrar en una saca del mundo abierto (los demás ven irse al jugador al momento) y salir de ella vuelve a él. Una sala de más de 16 plazas (un battle royale) también funciona por zonas cuando el juego tiene `position` y `sight`: cada jugador sentado se conecta solo con los cercanos, y `players` y `join`/`leave` siguen a la vista. En el hub, da a `w:` un límite como a `m:` (`roomLimits` en Node, `room_limits` en PHP): una sala de señalización admite 64 jugadores por defecto.

## Límites

- Cada jugador dice dónde está. Un tramposo puede decir que está en otro sitio para ver allí; los testigos de Proof-of-Play son los que pillan los movimientos imposibles.
- Las demás cosas de un jugador (un bot) las ve quien ve al jugador.
