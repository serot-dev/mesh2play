---
description: "Bots sin servidor en Mesh2Play: los mueven los jugadores, siguen cuando alguien se va, y cuánto cuesta jugar uno solo contra 39."
---
# Bots que mueven los jugadores

**Tendrás** una partida llena aunque haya poca gente: bots que persiguen, disparan y mueren igual en todas las pantallas, sin un servidor que los mueva, y que siguen se vaya quien se vaya.

Un bot no es de nadie, así que es una [cosa compartida](/es/guide/things#cosas-compartidas-de-todos): lo llevan dos de los presentes (uno lidera; el otro comprueba y toma el relevo), y los demás lo ven. Si juegas solo, tu aparato los mueve todos.

<Demo src="/demos/concepts/bots.html" title="Bots que mueven los jugadores" code="examples/concepts/bots/main.ts" />

## 1. Llenar los huecos

```ts
const busqueda = await world.rooms.match({ type: 'royale', size: 40, min: 1, waitSeconds: 30, party: true });
const room = await busqueda.ready;
setTimeout(() => fillWithBots(world, 40 - room.players.length, (squads) => empezar(squads)), 5000);
```

A cada jugador le puede salir un número distinto, si alguien aún está entrando. Por eso el número también es una cosa compartida, muy pequeña: el primero que se dice vale para todos.

<<< @/../examples/bots/bots.ts#fill

## 2. Las reglas de un bot

Son el `step` de cualquier cosa compartida: con su estado, lo que le han hecho los jugadores y quién está cerca, el estado siguiente. El azar sale de `ctx.random()`, y nada viene de fuera: a dos aparatos les tiene que salir lo mismo ([Determinismo](/es/guide/determinism)).

<<< @/../examples/bots/bots.ts#rules

- **Cuatro bots en una cosa**, un escuadrón, y no una cosa por bot: lo que envía una cosa para decir quién la lleva y en qué paso va es lo mismo con un bot que con cuatro.
- **Un bot dispara a un sitio, no a una persona**, y el disparo llega medio segundo después: a quien se aparta no le da.
- **Cada uno tarda lo suyo en reaccionar.** Si dispararan todos a la vez, todo el trabajo caería en un fotograma. Cuando lo hacían, un fotograma en Chrome llegaba a 32 ms; ahora, a 7.
- **Cuánto quita un golpe lo dicen las reglas.** Un juego modificado puede decir que ha dado, no cuánto. Si te importa el ritmo, guarda en el estado cuándo dio cada jugador por última vez y descarta lo que llegue demasiado pronto.

## 3. Jugarlos

`playBots`, a la que `fillWithBots` llama en todas las pantallas con ese número:

<<< @/../examples/bots/bots.ts#play

- **`near`** dice a los bots dónde está cada uno. Da solo a quien un bot podría ver: la lista viaja con cada paso.
- **A quién le han dado** lo dice cada uno de sí mismo, como con [cualquier otro disparo](/es/guide/open-world#disparos-justos-para-los-dos); de un bot, quien lo lidera.
- **Dibújalos con suavidad.** Cambian diez veces por segundo: mete cada estado en un `InterpolationBuffer` y dibuja desde él, como hace la demo.

## En una sala grande, ver todo el mapa

En una sala de más de 16 plazas, cada jugador se enlaza solo con quienes están dentro de su `sight`. Mientras haya bots, **haz que `sight` cubra todo el mapa**:

```ts
const world = await joinWorld({ hub, app, things: { hero }, sight: 600 }); // el mapa es de 400 × 400
```

Quien lidera un bot puede estar lejos de él, y el bot solo sabe de la gente que ve su líder. Con cuatro personas y un `sight` menor que el mapa, un bot no se enteraba de que tenía a alguien al lado más de la mitad del tiempo; con todo el mapa, siempre. A partir de 16 personas, cada una ve de cerca solo a las más próximas, así que `near` toma también a las demás de `world.crowd()`.

`sight` es lo que sabe el aparato, no lo que dibujas. Para que un juego modificado no vea a través de las paredes, di quién puede ver a cada uno con [`visibleTo`](/es/guide/open-world).

**No uses `keep` para dar cada bot a quien esté más cerca.** Lo probamos: los bots cambian de manos todo el rato, y el procesador trabaja entre cuatro y nueve veces más.

## Cuánto cuesta

Una partida de 40 plazas, con los bots en escuadrones de cuatro y todos luchando. Red simulada y hub de verdad, en una máquina en la nube a 2,1 GHz:

| Personas | Bots | Trabajo por fotograma | Cada una envía | Quien más envía |
|---|---|---|---|---|
| 1 | 39 | 0,4 ms | nada | nada |
| 2 | 38 | 0,4 ms | 39 KB/s | 63 KB/s |
| 4 | 36 | 0,3 ms | 66 KB/s | 178 KB/s |
| 8 | 32 | 0,3 ms | 96 KB/s | 241 KB/s |
| 20 | 20 | 0,3 ms | 120 KB/s | 365 KB/s |
| 40 | 0 | 0,2 ms | 97 KB/s | 130 KB/s |

- **Una persona sola contra 39 bots, en Chrome:** 0,8 ms por fotograma de media y 7 como mucho, de los 16 que tiene un fotograma. En un aparato cuatro veces más lento (con el freno del propio Chrome, no un móvil de verdad), 3,5 y 24: de vez en cuando un fotograma llega tarde.
- **Lo que limita es la subida de quien lidera más bots**, no el procesador: con 20 personas, 365 KB/s son 2,9 Mbit/s. En un mapa de un kilómetro, con 20 personas, una cosa por bot pedía 919 KB/s, y por escuadrones, 399.
- **Para enviar menos:** escuadrones más grandes, o `tickMs: 200`.
- **Cuando alguien se va:** quien lideraba más escuadrones (todos, con dos o cuatro personas) cerró la página, y ningún bot se quedó parado más de 133 ms en ninguna pantalla.

Esto son solo las reglas de los bots y la red: lo que dibuja tu juego y cómo buscan camino van aparte. Mídelo con tus números:

```bash
npx tsx examples/bots/run.ts 4 36
```

## Lo que no hacen

- **No juegan sin nadie.** Si se van todos, la partida se acaba.
- **Con una sola persona, lo que dan no vale nada.** Un comité de uno puede decir cualquier cosa, así que el hub no acepta de él botín ni puntuaciones ([lo que da una cosa](/es/guide/things#lo-que-da)).
- **No están ocultos para quien los mueve.** Ese aparato tiene que saber dónde están todos. Si eso no te vale, muévelos en una máquina tuya.

## Si algo falla, y qué sigue

- **Los bots no son los mismos en dos pantallas:** las reglas usan algo de fuera (`Math.random`, la hora, una variable).
- **No hacen caso a alguien que tienen al lado:** `sight` no cubre el mapa, o `near` deja fuera a esa persona.
- Sigue con: [salas y emparejamiento](/es/guide/rooms), [partidas grandes](/es/guide/big-matches), [comités](/es/guide/committees).
