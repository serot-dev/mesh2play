# Mesh2Play 0.5: arquitectura

> **Contrato de diseño, sin publicar.** El código de hoy es la 0.4. Esta página y la API de [`api/`](api) describen la 0.5; cada bloque de TypeScript de aquí compila contra esa API (`npm run docs:check`). Cuando salga la 0.5, pasa a la web de documentación. En inglés: [architecture.md](architecture.md).

Mesh2Play 0.5 rehace la parte de red de la librería alrededor de cinco piezas y una sola entrada, `joinWorld`, para que cualquier juego online o aplicación colaborativa funcione sin servidor de juego, sin que nadie espere a nadie y sin necesitar un servidor TURN.

**Por qué.** Las carreras jugadas uno al lado del otro iban a tirones, y todas las pantallas se paraban unos segundos cuando alguien se iba o perdía la señal. La causa de fondo era el modelo "todos esperan a todos" (rollback) y depender de un jugador como host. Además, la librería obligaba a elegir entre demasiadas piezas por género (`Netplay`, `Replicator`, `WorldLinks`, sectores, tribunales, Weave Relays, TURN).

**Principios:**

1. Una sola entrada y seis tipos de datos: el desarrollador dice qué es cada cosa, no qué algoritmo usar.
2. Nadie espera a nadie: cada jugador manda sobre lo que controla; un corte solo afecta a quien se corta.
3. Ningún nodo es imprescindible y ninguno carga con todos.
4. Una forma de funcionar por pieza y, como mucho, una reserva.
5. Todo identificable: jugadores, objetos, acciones, conexiones y publicaciones tienen id.
6. Nadie pierde nada sin una prueba reproducible.
7. Modular: cada pieza es un paquete con una interfaz pequeña que se puede sustituir.
8. Limpio: sin código deprecado ni duplicado, documentación en inglés y español con esquemas, y el hub PHP sigue funcionando en cualquier hosting.

## Anchored Mesh: cinco piezas

La arquitectura conserva su nombre, Anchored Mesh: los jugadores juegan entre ellos en una malla, y un hub mínimo ancla lo que tiene que durar. Encima de las piezas hay dos capas configurables que sirven a cualquier juego: las salas y la operación del juego.

```mermaid
flowchart TB
  game["Tu juego o aplicación: reglas y dibujo"] --> entry["joinWorld(): una sola entrada"]
  entry --> layers["Capas configurables: salas, operación del juego"]
  layers --> p1
  subgraph pieces[" "]
    p1["1 · Identidad: Anchor hub"]
    p2["2 · Conexión: Weave"]
    p3["3 · Malla: Weave + Netmap"]
    p4["4 · Estado: Verified P2P"]
    p5["5 · Confianza: Proof-of-Play"]
  end
  p1 -.-> f1["Invitado sin guardar"]
  p2 -.-> f2["Un vecino reenvía; si no, el hub"]
  p3 -.-> f3["Cercanía en el juego"]
  p4 -.-> f4["Echoes si alguien se corta"]
  p5 -.-> f5["El hub decide sin testigos"]
```

| Pieza | Nombre | Qué hace | Reserva |
|---|---|---|---|
| 1 · Identidad | Anchor hub | Cuentas, claves que firman, plazas de sala, guardado, publicaciones, listas negras | Invitado sin guardar |
| 2 · Conexión | Weave | Conexión directa entre jugadores, con el STUN gratuito que da el hub | Un vecino reenvía; si no hay ninguno, el hub |
| 3 · Malla | Weave + Netmap | Vecinos por latencia e interés; difusión en árbol que se repara sola | Cercanía en el juego mientras no hay medidas de latencia |
| 4 · Estado | Verified P2P | Seis tipos de datos; cada uno manda sobre lo suyo, nadie espera | Echoes: dobles que siguen moviendo a quien se corta |
| 5 · Confianza | Proof-of-Play | Acciones provisionales, testigos, auditoría externa, deshacer en cadena | El hub decide si no hay testigos |

El TURN deja de ser una pieza. Sigue disponible para quien lo quiera, pero ningún juego lo necesita: los jugadores sin conexión directa se llegan a través de un vecino, y en último caso a través del hub.

## Glosario

| Nombre | Qué es |
|---|---|
| Anchored Mesh | La arquitectura completa: una malla de jugadores más un hub que ancla lo que dura |
| Anchor hub | El servidor mínimo (PHP o Node, idénticos): identidad, plazas, guardado, publicaciones, veredictos |
| Weave | La malla: conexiones directas, vecinos, difusión y reenvío. Sustituye a Weave Relays |
| Netmap | Mapa de latencias (coordenadas Vivaldi): estima la ida y vuelta entre dos jugadores sin medirla |
| Verified P2P | Estado sin esperas: cada uno manda sobre lo suyo, y todo va firmado |
| Echo | Doble que sigue moviendo a quien se corta. Solo se mueve; nunca ataca, recoge ni comercia |
| Proof-of-Play | La confianza: acciones provisionales, testigos, auditoría externa y deshacer en cadena |
| Comité | Grupo dinámico de jugadores que calcula un objeto compartido y compara el resultado cada tick |
| Agrupador | Jugador que suma las acciones de muchos y reparte el estado, para que nadie hable con todos |
| Plaza | Permiso firmado por el hub para estar en una sala; los demás solo aceptan a quien la trae |
| Publicación | Noticia, evento, configuración o aviso firmado por el hub, con id, versión y horario |
| Acción provisional | Acción con consecuencias: se ve al instante y solo se guarda al confirmarse |
| Prueba reproducible | Pulsaciones firmadas, versión de reglas y el tick donde algo no cuadra; cualquiera puede repetirla |
| Versión de reglas | El código y la configuración con que se jugó una partida; las auditorías repiten con ella |
| Importancia | Lo que el desarrollador declara por tipo de objeto compartido; de ella sale el tamaño de su comité |
| Presupuesto | Lo que aguanta un aparato (subida, CPU, batería); nunca se le da más |

## Para el desarrollador: `joinWorld` y seis tipos

El desarrollador escribe las reglas y declara qué es cada cosa. No tiene que elegir nada más.

```ts
import { joinWorld, own, presence } from 'mesh2play';

type Runner = { x: number; vx: number };
type Pad = { left: boolean; right: boolean };

const world = await joinWorld({
  hub: 'https://my-hub.example',
  game: { id: 'race', version: '1.4.0' },
  things: {
    runner: own<Runner, Pad>({
      idle: { left: false, right: false },
      spawn: () => ({ x: 0, vx: 0 }),
      step: (r, pad, ctx) => ({ vx: pad.right ? 4 : pad.left ? -4 : 0, x: r.x + r.vx * ctx.dt }),
    }),
    cursor: presence<{ x: number; y: number }>(),
  },
});

const boss = world.shared<{ hp: number }, { damage: number }>('boss-1', {
  importance: 'high', // lo lleva un comité de tres
  spawn: () => ({ hp: 5000 }),
  step: (b, hits) => ({ hp: Math.max(0, b.hp - hits.reduce((s, h) => s + h.data.damage, 0)) }),
});
world.move({ left: false, right: true });                 // mine: at once, nobody waits
const hit = world.act('hit', { target: 'boss-1', damage: 12 }); // provisional until confirmed
console.log(await hit.settled);                           // 'confirmed', 'conflict' or 'undone'
```

| Tipo | Qué es | Ejemplos | Cómo se verifica |
|---|---|---|---|
| `own` | Lo que controla un jugador | Personaje, coche, nave | Repitiendo sus pulsaciones firmadas con las reglas |
| `shared` | Lo que se simula para todos | Boss, balón, NPC, objetos con físicas | Un comité compara cada tick; repetición |
| `turns` | Acciones en orden, en vivo o asíncronas | Ajedrez, cartas, tableros | Cada jugada se comprueba con las reglas |
| `doc` | Algo que varios editan a la vez | Pizarra, editor, kanban, terreno de bloques | Cambios firmados; se rechazan los de quien no tiene permiso |
| `presence` | Lo que solo importa ahora | Cursores, quién escribe, emotes | No se verifica: no vale nada |
| `secret` | Oculto hasta revelarse | Cartas en la mano, niebla de guerra, respuestas de un quiz | Compromiso y revelación; se verifica al revelar |

**Modo lockstep.** Para cuando todas las pantallas deben coincidir tick a tick: lucha de 2 a 4 jugadores (con rollback) y estrategia en tiempo real con miles de unidades (solo viajan las órdenes). Es una forma de llevar la partida de una sala, `lockstep(world, { match, players, start, sim })`, no otro tipo de cosa.

```ts
import { joinWorld, turns, secret, doc, presence } from 'mesh2play';

type Table = { pile: number[]; played: number };
type Move = { card: number };

const cards = await joinWorld({
  hub: 'https://my-hub.example',
  game: { id: 'cards', version: '2.0.0' },
  things: {
    table: turns<Table, Move>({
      start: () => ({ pile: [], played: 0 }),
      valid: (_t, m) => m.card >= 0,
      apply: (t, m) => ({ pile: [...t.pile, m.card], played: t.played + 1 }),
      mode: 'async', // players need not be online together
    }),
    hand: secret<number[]>(),
  },
});
await cards.secret<number[]>('hand').commit([3, 7, 9]);
cards.turns<Table, Move>('table').play({ card: 7 });

const board = await joinWorld({
  hub: 'https://my-hub.example',
  game: { id: 'whiteboard', version: '1.0.0' },
  things: { notes: doc({ schema: 'map', defaultRole: 'editor' }), cursor: presence<{ x: number; y: number }>({ rate: 20 }) },
});
const notes = await board.doc('notes', 'team-42');
await notes.share('a-player-key', 'reader');
board.presence<{ x: number; y: number }>('cursor').set({ x: 120, y: 80 });
```

| Juego o aplicación | Qué declara |
|---|---|
| Shooter, battle royale | `own` + `shared` (vehículos, cajas); el rebobinado para los disparos va incluido |
| Carreras | `own` + `shared` (objetos de la pista) |
| Deportes | `own` + `shared` (el balón: el control pasa a quien lo toca) |
| Lucha | `own` + lockstep |
| Estrategia en tiempo real | lockstep + `secret` (niebla de guerra) |
| MMO, ARPG | `own` + `shared` (bosses, NPC) |
| Supervivencia, mundos de bloques | `own` + `shared` + `doc` (terreno) |
| Cartas, tableros | `turns` + `secret`, en vivo o asíncrono |
| Quiz, juegos de fiesta | `turns` + `secret` + `presence` |
| Idle, PvP asíncrono | `turns` asíncrono, guardado en el hub |
| Pizarras, editores, kanban | `doc` + `presence` |
| Espacios sociales, eventos en directo | `own` + `presence` + publicaciones |

La librería nunca dibuja: maneja datos y `step`, así que funciona con cualquier motor (Phaser, Three.js, Babylon…). Con `dev: true`, cada acción se repite al momento en local y la librería avisa si el juego no es determinista, antes de publicarlo. Las piezas de debajo se pueden usar por separado.

## Weave: conexión, malla y reenvío

Weave conecta a cada jugador directamente con unos pocos vecinos elegidos por latencia e interés, difunde en árbol y reenvía a quien no tiene conexión directa.

```mermaid
flowchart LR
  hub["Anchor hub: entrar, guardar, último recurso"] -.-> mesh
  subgraph mesh["Weave: vecinos elegidos por latencia (Netmap)"]
    ana["Ana: su personaje"] --- ben["Ben: comité del boss"]
    ben --- cris["Cris: testigo"]
    cris --- dani["Dani: Echo, se cortó"]
    ana -. "reenvío por Ben" .-> cris
  end
```

| Mecanismo | Para qué | Base |
|---|---|---|
| Conexión directa | WebRTC con el STUN gratuito del hub; un canal rápido sin reenvíos y otro fiable | Ya existe (`PeerLinks`, `RtcPeer`) |
| Netmap | Estimar la ida y vuelta entre dos jugadores sin medirla; se alimenta del tráfico que ya hay | `Netmap` (coordenadas Vivaldi con altura) |
| La malla del juego | Cada jugador de un juego mantiene unos pocos vecinos, los más cercanos en el Netmap según las notas públicas de la sala de malla, primero ordenadores, uno al azar; las salas son una capa por encima | `GameMesh` (la reserva de HyParView en la 3c) |
| Difusión en árbol | Cada mensaje llega a todos con coste O(n); el árbol se repara solo y se construye con el Netmap | Plumtree |
| Quién está cerca en el juego | Conocer a los vecinos de tu celda basta para enterarte de quién entra en tu zona; la pregunta de un recién llegado pasa a quien esté más cerca de su sitio; los sitios van con su velocidad | `Areas` (un overlay de Voronoi, VON) |
| Conjuntos de interés | Ritmo completo para quienes mira un jugador (sus más cercanos, su foco, con quienes tuvo que ver), cada 200 ms para el resto | `Areas` (como en Donnybrook) |
| Reenvío por vecino | A quien no tiene una buena conexión directa se le llega por un vecino que ve a ambos, sellado de extremo a extremo: presentado para la pareja cuando no hay ninguno, o un desvío más rápido que la ruta directa | `Weave` (presentaciones, desvíos), `SealKeys` |
| La red de cada jugador | Dos respuestas de STUN distinguen un NAT fácil (un solo puerto público) de uno difícil (un puerto por destino), y si el UDP está bloqueado o hay IPv6 | `probeNat` |
| Relevos probados | El relevo se elige por resultados, no por su tipo de NAT: un ordenador que ya conecta sin TURN con jugadores de redes difíciles | `reachesHard` |
| Último recurso | Si no hay vecino que reenvíe, el hub: sondeo en PHP, WebSocket en Node; un borde Node junto a un hub PHP da el carril rápido | Ya existe (el borde como carril rápido junto a PHP, en la fase 3c) |

Los caminos, del mejor al último. Cada pareja sube todo lo que puede en la lista; si falla, lo vuelve a intentar cada vez menos a menudo, y al momento si cambia la red:

```mermaid
flowchart TB
  d["1 · Directo: IPv4 o IPv6, sin servidor"] --> n["2 · Un vecino que llega a ambos sin TURN"]
  n --> h["3 · El hub: Node rápido, PHP lento"]
  h --> t["4 · TURN, solo si el juego lo configuró"]
```

El TURN va el último aunque funcione: mientras un ordenador de la sala lleve a la pareja sin TURN y sin ser mucho más lento (40 ms como mucho), la lleva él, y la conexión por TURN queda de reserva. Los navegadores no pueden abrir puertos propios, así que los trucos de las herramientas nativas (muchos puertos a la vez, adivinar el puerto) no están a su alcance; dos jugadores solos en redes difíciles, o una red que bloquea UDP, siguen necesitando el hub o un TURN.

- **Escala.** El trabajo de cada aparato depende de su conjunto de interés, no de cuántos juegan: un móvil en una zona tranquila hace lo mismo con 100 jugadores en el mundo que con 100.000.
- **Misma red local.** Los navegadores ocultan las direcciones locales (mDNS) y muchos routers no dejan que dos aparatos de la misma wifi se encuentren por la dirección pública; entonces se llegan por un vecino. Si el juego tiene chat de voz y el jugador da permiso de micrófono, el navegador muestra las direcciones locales y la conexión pasa a ser directa. Es opcional, y el permiso nunca se pide solo para esto.
- **TURN opcional, el último.** Quien lo quiera puede usarlo (el hub ya reparte credenciales de proveedores), cerca de los jugadores: por TURN cada mensaje va al servidor y vuelve, así que solo lleva lo que ningún jugador puede llevar.
- **Modo sin hub.** Para juegos sin nada que guardar: se entra con un enlace o un código QR (`ManualSignaler` ya existe) y la malla presenta a los nuevos. Una curva de Morton convierte zonas del mundo en claves que conservan la cercanía, para encontrar jugadores de una zona sin punto central.
- **Visible.** La lectura `?net` y el panel de staff muestran por dónde va cada conexión (local, internet, vecino, hub) y su ida y vuelta, y la red de cada jugador (NAT fácil o difícil, UDP bloqueado, IPv6).

## Verified P2P: estado sin esperas

Cada jugador manda sobre lo que controla y lo ve al instante; a los demás los ve interpolados, y nadie espera a nadie.

### `own`

- **Colchón adaptativo:** cada vecino recibe el mínimo colchón de interpolación que su red necesita (media más cuatro desviaciones del jitter, como TCP); en la misma wifi es casi cero.
- **Interpolación Hermite** con la velocidad: los demás se mueven en curvas suaves.
- **Dead reckoning con umbral:** el emisor ejecuta el mismo Echo que usarán los demás y solo envía cuando la predicción se aleja más de un umbral. El Echo y el ahorro de datos son el mismo mecanismo.
- **Echoes:** por defecto siguen haciendo lo último y frenan, con las reglas del juego. Con guía, cada jugador manda unas pocas veces por segundo su intención (hacia dónde va, a quién persigue). Una función `echo()` propia es opcional. Un Echo nunca ataca, recoge ni comercia.
- **Acumulador de prioridad:** con un presupuesto de bytes, va primero lo importante y cercano, y nada espera para siempre.
- **Visibilidad:** cada jugador solo envía su posición a quien puede verle (`visibleTo`). Ahorra datos y frena los wallhacks.
- **Rebobinado:** un golpe se comprueba contra lo que veía el atacante, con un límite: la acción lleva el tick que vio el atacante y el dueño guarda sus últimos `rewind` ms (`AffectContext.at`).

### `shared`

| Clase | Ejemplo | Quién lo lleva |
|---|---|---|
| Ambiente (`ambient`) | Pájaros, patrullas fijas, clima | Nadie: cada pantalla lo calcula con la semilla y la hora |
| Reactivo (`low`) | Un enemigo que persigue, una puerta | Un dueño |
| Valioso (`normal` y más) | Un boss, un cofre con botín | Un comité según su importancia; auditoría de lo que se guarda |

- **Tamaño del comité.** Con una proporción *p* de tramposos, todos los miembros lo son con probabilidad *p*^k. Para un riesgo aceptado, el tamaño es k = ⌈log(riesgo) / log(p)⌉, como mínimo 2 (una caída no pausa nada) y como máximo los candidatos. Un miembro difunde el estado; los demás calculan y comparan un hash.

| Importancia | Riesgo aceptado | Miembros con *p* = 10 % |
|---|---|---|
| `ambient` | — | ninguno |
| `low` | — | 1 dueño |
| `normal` | 1 entre 100 | 2 |
| `high` | 1 entre 1.000 | 3 |
| `critical` | 1 entre 100.000 | 5 |

```ts
import { committeeSize } from '@mesh2play/verified';

committeeSize({ importance: 'high', cheaters: 0.1, candidates: 12 }); // 3
```

- **Quién entra.** Candidatos: los jugadores que tienen el objeto en su zona (Voronoi). Orden: rendezvous hashing ponderado por capacidad (red, ordenador o móvil, batería, pestaña visible, tiempo presente). Todas las pantallas llegan al mismo resultado sin votar.
- **Efectos sobre otros** (un golpe, un hechizo): los aplica el dueño de lo afectado. El daño a un boss, su comité; a un jugador, la pantalla de ese jugador sobre su propio personaje; un hechizo de área llega a cada afectado y cada uno lo aplica sobre sí mismo.
- **IA determinista:** un boss o un NPC depende solo de sus reglas, su semilla y las posiciones de los jugadores, para que los miembros del comité y los testigos la repitan igual.
- **Orden justo:** cada acción lleva un reloj lógico híbrido y se ordena por cuándo ocurrió (dentro del límite de rebobinado), no por cuándo llegó. Estar en el comité no da ventaja.
- **Relevo sin parones:** los siguientes de la lista ya reciben el estado como testigos; si un miembro cae, otro sigue desde el último estado. Un objeto compartido nunca pasa a ser un Echo.
- **El control sigue al contacto:** el balón pasa a quien lo toca.
- **Lo que nadie ve, duerme.** Al despertar se pone al día con una fórmula a partir del tiempo pasado. Los objetos reactivos de una zona se asignan juntos, por trozo de mapa.
- **Pocos candidatos:** si un objeto pide 3 miembros y solo hay 2 jugadores cerca, se usan esos, y lo valioso que da queda provisional hasta una auditoría externa. Un jugador solo calcula todo en su aparato, como en un juego para un jugador; solo se audita lo que se vaya a guardar.

### Los demás tipos

- **`turns`:** jugadas ordenadas por reloj lógico y comprobadas con las reglas; las partidas asíncronas se guardan en el hub.
- **`doc`:** se fusiona sin conflictos (CRDT), también sin conexión. Un adaptador para una biblioteca CRDT probada y unos pocos tipos propios sencillos (contador, conjunto, mapa, lista, texto). Roles (dueño, editor, lector) firmados por el hub.
- **`presence`:** lo último gana, baja prioridad, sin verificar.
- **`secret`:** compromiso y revelación; nadie lee ni cambia lo oculto antes de tiempo.
- **Lockstep:** rollback para lucha (sobre `RollbackSession`), y lockstep de órdenes para estrategia en tiempo real.

## Proof-of-Play: confianza sin servidor de juego

Nadie pierde nada sin una prueba reproducible. Eliminar a alguien, recoger botín, cruzar la meta o comerciar se ve al instante pero queda provisional; el hub solo guarda lo confirmado, y lo que está en revisión espera, no se borra.

```mermaid
flowchart TB
  a["Acción provisional: se ve al instante, firmada"] --> c["Testigos y auditores la repiten con las reglas"]
  c --> v["Válida: cuenta, el hub la guarda"]
  c --> k["Conflicto: deciden las reglas, sin castigo"]
  c --> t["Trampa probada: se deshace con lo que causó"]
```

| Resultado | Cuándo | Qué pasa |
|---|---|---|
| Válido | La repetición da lo mismo, o difiere menos que la tolerancia de red | Cuenta y se guarda |
| Conflicto | Lag, dos acciones a la vez, faltan datos, versiones distintas, un fallo de determinismo | Deciden las reglas (orden del reloj lógico); nunca castiga a nadie |
| Trampa | Solo con prueba de algo imposible: firma falsa, una pulsación que no da ese resultado, más velocidad o daño del que permiten las reglas, actuar sin pulsar, contradecir lo que otros firmaron | Se deshace esa acción y todo lo que causó |

**Quién comprueba:**

- **Testigos dentro de la partida**, sorteados con el beacon (ya existe) y ponderados por reputación, para que nadie elija a sus amigos.
- **Auditores externos para lo que sale de la partida** (experiencia, objetos, monedas, rankings): jugadores de fuera de esa partida, sorteados. Si no hay ninguno conectado, lo ganado espera. Un juego pequeño puede tener su propio auditor en Node.
- **La auditoría vale también después:** los registros firmados se guardan, y una trampa descubierta días más tarde se deshace igual.

**Mecanismos:**

- **Registro a prueba de manipulación:** cada acción lleva el hash de la anterior, y cada cierto tiempo se firma una raíz Merkle (`merkle.ts` ya existe). El auditor pide un trozo con su prueba.
- **Auditoría por muestreo:** a quien hace trampa en una fracción *f* de sus acciones lo pillan *k* revisiones al azar con probabilidad 1 − (1 − *f*)^*k*.
- **Deshacer en cadena:** cada acción apunta por hash a lo que la causó; deshacer quita la acción y sus descendientes, también en el hub (objetos, monedas, ranking, lo intercambiado con ellos).
- **Ed25519 nativo** en los navegadores (Firefox 129, Safari 17, Chrome 137); la implementación actual en JavaScript queda como reserva.

```ts
import { detection, checksFor } from '@mesh2play/proof';

detection(0.05, 60);   // ≈ 0.954: cheating in 5 % of actions, 60 checks
checksFor(0.05, 0.99); // 90 checks for 99 %
```

**Garantías contra el error:**

1. Un veredicto de trampa lleva su prueba, y cualquiera puede repetirla. Quien acusa con una prueba que no se reproduce queda en evidencia: firmó algo falso.
2. Un auditor solo no condena a nadie: hace falta un quórum. El hub Node puede repetir la prueba él mismo; el PHP se apoya en el quórum y en las apelaciones.
3. Se deshace lo justo: la acción imposible y lo que dependió de ella.
4. El veto solo llega con firmas falsas o acciones imposibles repetidas, nunca por una discrepancia aislada.
5. El jugador puede apelar y pedir una auditoría con más auditores.

**Determinismo.** Si un jugador no cuadra, se investiga. Si no cuadra nadie, es un fallo del juego: se marca como conflicto, sin castigo, y se avisa al desarrollador.

**Reputación.** El hub guarda por cuenta las acciones confirmadas y las refutadas; las cuentas nuevas pesan poco al sortear testigos. Se descarta EigenTrust: se ha demostrado que se puede manipular con cuentas falsas.

**Compinches.** Lo que se queda en la partida da igual. Lo que sale pasa por un auditor que no eligen. Dejarse ganar dentro de las reglas no se detecta repitiendo: se marcan patrones (siempre el mismo grupo, siempre el mismo ganador) y se limita lo que se gana contra los mismos rivales; decide el juego.

## Robustez: carga y cascadas

Ningún nodo es imprescindible y ninguno carga con todos. Es la lección de la caída de Skype en diciembre de 2010: pocos supernodos cargaban con muchos usuarios, un fallo del cliente tumbó a muchos a la vez, y su carga se amontonó sobre los que quedaban, que cayeron también.

| Riesgo | Protección |
|---|---|
| Un objeto compartido con cientos de jugadores (un boss con 500) | Un comité en vez de un dueño, y un árbol de agregación: las acciones que se suman se agrupan por el camino, y el estado baja por el árbol de difusión |
| Un buen ordenador convertido en supernodo | Dos opciones al azar: para reenviar, agrupar o entrar en un comité se sortean dos candidatos y gana el menos cargado (carga máxima del orden de log log n) |
| Una cascada cuando alguien cae | Rendezvous hashing ponderado por capacidad: solo se mueve lo que tenía el caído, repartido entre muchos (ya lo usa `pickEdge`) |
| Aparatos saturados | Un presupuesto por aparato: nunca se le da más; si se llena, se frena lo menos importante en vez de colgarse |
| Todos reconectando a la vez | Esperas que crecen en cada intento, con una parte al azar; el hub admite entradas a ritmo controlado |
| Una versión del juego con un fallo (lo que hundió a Skype) | Actualizaciones por fases (un porcentaje primero); versión mínima desde el hub (ya existe); cada mensaje se valida y se prueba con mensajes malformados; un vecino que provoca errores se aísla |
| El hub cae | Las partidas siguen entre jugadores; las identidades tienen margen de gracia; la lista de vetados queda en cada aparato; solo esperan las entradas nuevas y el guardado |

```mermaid
flowchart TB
  subgraph committee["Comité del boss: misma simulación, resultados comparados cada tick"]
    ben["Ben"] -.- cris["Cris"] -.- eva["Eva"]
  end
  a1["Agrupador: suma golpes"] <--> ben
  a2["Agrupador"] <--> cris
  a3["Agrupador"] <--> eva
  p1["Jugadores 1 a 170"] <--> a1
  p2["Jugadores 171 a 340"] <--> a2
  p3["Jugadores 341 a 500"] <--> a3
```

Una multitud de móviles con poca subida se frena (menos actualizaciones de los lejanos) en vez de caer; cuánto aguanta se mide en la prueba de carga, con tres escenarios: un boss con 500 jugadores, la caída del 30 % de los nodos a la vez y una entrada masiva tras una caída del hub.

### Hacia millones: red de hubs (0.6)

El juego no pasa por el hub, así que llegar a millones depende de repartir los datos y de quitarle al hub el trabajo que crece con cada jugador conectado.

| Cambio | Cómo |
|---|---|
| El latido va por la malla | Revisiones, vetos y presencia se difunden entre vecinos; solo una muestra consulta al hub. Con un millón de jugadores consultando cada 25 s son 40.000 consultas por segundo; si consulta el 1 %, unas 400 |
| Datos repartidos por rendezvous hashing | Cuentas, salas, gremios y nombres únicos van cada uno a un hub que cualquiera calcula con la lista de hubs; añadir un hub solo mueve su parte |
| Comercio entre hubs | Se bloquea en el hub del que paga, se abona en el del que recibe y se confirma con recibos firmados |
| Rankings globales | Cada hub calcula su top; al fusionar los tops sale el top global exacto |
| Lo ya global | Publicaciones y baneos (documentos firmados que los jugadores se pasan), azar público (drand), la firma del hub comprobada sin preguntarle |

Reglas desde ya, para no cerrar la puerta: toda identidad y plaza va firmada con la clave pública del hub; ningún id dice en qué hub vive; la presencia y las revisiones viajan por la malla desde el principio. Un único mercado global con millones comprando el mismo objeto necesita repartirse por objeto o un servicio propio.

## Salas

Una sala es una capa configurable sobre la malla: un grupo con nombre más plazas, visibilidad, dueño de sala y ajustes. Sin sala, un jugador está en el mundo abierto del juego: cada uno se conecta con los jugadores cercanos (`Areas`). La misma sala sirve para 2 o para 2.000: a partir de 16 plazas funciona sola por zonas.

| Visibilidad | Quién entra |
|---|---|
| `public` | Cualquiera; aparece en la lista y en la partida rápida |
| `private` | Quien tenga el código o el enlace; el enlace va firmado, caduca y puede tener un máximo de usos |
| `friends` / `guild` | Los amigos del creador o los miembros de su gremio |
| `invite` | Solo los invitados por nombre |

El dueño del juego define tipos de sala en la configuración del hub (mismas opciones en PHP y Node); el creador de cada sala elige dentro de ellos.

```php
'room_types' => [
  'race'  => ['max' => 8, 'spectators' => 20, 'visibility' => ['public', 'private'], 'guests' => true, 'hold_seconds' => 60],
  'guild' => ['max' => 200, 'visibility' => ['guild'], 'persistent' => true],
],
```

**Las plazas mantienen el límite.** El hub da las plazas de una en una: si dos cogen la última a la vez, uno entra y el otro pasa a la lista de espera. Los que están dentro solo aceptan a quien trae una plaza válida, aunque llegue presentado por un vecino. En el modo sin hub, la sala es un objeto `shared` y su comité reparte las plazas por orden de reloj lógico.

- **Límites:** `max` jugadores, espectadores aparte (ven, no actúan, no ocupan plaza de jugador), plazas reservadas (staff e invitados por nombre) y lista de espera.
- **Cortes:** la plaza se guarda un rato (configurable) mientras su Echo sigue en la partida; después entra el primero de la lista de espera.
- **Sin host del que depender:** la sala vive mientras quede alguien. Su dueño puede expulsar, vetar de la sala, cerrarla a nuevos, cambiar ajustes y cederla; si se va, la propiedad pasa al jugador que lleva más tiempo, sin votar (una sala persistente conserva su dueño).
- **Expulsar es retirar la plaza:** el hub la revoca y los demás dejan de aceptar a ese jugador al instante.
- **Ajustes** (modo, mapa, idioma, reglas): un pequeño documento firmado que solo edita su dueño.
- **Ciclo de vida:** se crea con el primer jugador y se cierra al quedar vacía; una sala persistente (sede de un gremio, mundo de un jugador) se guarda en el hub.
- **Partida rápida y emparejamiento** por habilidad, idioma y latencia (Netmap), rellenando huecos.
- **La lista de salas públicas** se publica como un resumen con revisión, para que miles mirando no carguen al hub.

```ts
import type { World } from 'mesh2play';

async function openRace(world: World): Promise<string> {
  const room = await world.rooms.create({ type: 'race', visibility: 'private', max: 6 });
  room.on('change', (r) => console.log(`${r.players.length} in the room`));
  return room.link({ uses: 5, expiresIn: 3600 }); // signed, expires, limited uses
}
```

## Operación del juego

El dueño del juego gestiona y ve todo lo que pasa, aunque las partidas no pasen por el hub: el hub firma y programa, la malla reparte.

**Listas negras que cumple la malla.** El hub firma una lista de quién no puede jugar (una marca de cada clave de dispositivo, las 1.000 más nuevas) que los jugadores se pasan: un baneado deja de ser aceptado en segundos, y un baneo levantado corre igual. Por un tiempo o hasta que se levante. Los silencios y las expulsiones se mantienen.

**Panel.** `/admin` en cada hub, la misma página en los dos: quién está conectado y cómo, avisos, veredictos (con lo que desharían, antes de hacerlo) y apelaciones, un jugador, publicaciones, salas (ver, cerrar), mantenimiento, lo que notó el hub y todo lo que hizo el staff. Roles de staff con permisos: cada uno ve su parte. Para la 0.6: telemetría, y webhooks de veredictos, baneos y apelaciones.

**Telemetría sin cargar al hub.** Cada minuto, cada jugador manda resúmenes de tamaño fijo que se suman entre sí: HyperLogLog (jugadores únicos), Count-Min (quién acumula más denuncias, qué errores se repiten) e histogramas (percentiles de latencia). El trabajo del hub no crece con lo que pasa en las partidas.

**Publicaciones.** Todo lo que publica el staff y no ha terminado va en un solo documento firmado por el hub, cada cosa con id, versión y horario. Los sondeos que los jugadores ya hacen dicen que hay uno más nuevo; el primero que lo oye se lo pide al hub y lo pasa. Cada pantalla activa cada cosa a su hora con el reloj compartido, sin tareas programadas en el servidor. Un evento o una configuración empieza, cambia y termina como pronto un minuto después de decirlo, así cada pantalla lo activa en el mismo tick y ningún comité corre un tick con dos distintas.

```mermaid
flowchart TB
  panel["Panel del dueño: escribe y programa"] --> hub["Anchor hub: firma un documento, sube la revisión"]
  hub --> first["El primer jugador que lo oye se lo pide"]
  first --> mesh["Weave: los vecinos se lo pasan, de sala en sala"]
  mesh --> screen["Cada pantalla lo activa a su hora"]
```

| Qué | Cómo funciona |
|---|---|
| Noticias y avisos | Varios a la vez, texto por idioma, inicio y fin |
| Eventos en vivo | Horario, configuración y contenido |
| Configuración remota | `ctx.config` en las reglas: el valor de ese tick, el mismo en todas las pantallas |
| Regalos, a todos o a algunos | Se guardan una vez con una regla de para quién son: un jugador o un millón cuestan lo mismo; se reclaman una vez por cuenta y los da el hub |
| Aviso urgente en partida | Llega a todos en segundos: el hub responde al momento a unos pocos sondeos en espera, la malla hace el resto |
| Mantenimiento y versión más nueva | En el estado del hub |
| Avisos fuera del juego | Los webhooks de hoy; Web Push (0.6) |
| Correo a un jugador (0.6) | En el hub, por cuenta |

Los destinatarios se eligen por idioma, dispositivo, versión, rol, mundo, porcentaje, o etiquetas que solo sabe el juego (país, nivel). El porcentaje sale de un hash de la cuenta y la publicación: no hay listas, el mismo jugador cae siempre del mismo lado, y pasar del 10 % al 50 % solo añade jugadores.

```ts
import type { World } from 'mesh2play';
import type { AdminAdded } from '@mesh2play/hub';

async function weekend(admin: AdminAdded): Promise<void> {
  await admin.publish({
    id: 'double-xp', type: 'event',
    from: Date.UTC(2027, 0, 8, 17), until: Date.UTC(2027, 0, 10, 23),
    title: { en: 'Double XP', es: 'Doble XP' }, content: { xp: 2 },
  });
  await admin.publish({ id: 'thanks', type: 'news', title: 'Gracias por jugar', gift: { add: { gold: 100 } } });
}

async function inGame(world: World): Promise<void> {
  const rate = world.published.config('dropRate', 0.05);
  for (const e of world.published.events) console.log(e.title, rate);
  for (const n of world.published.news) if (n.gift) await world.published.claim(n.id);
}
```

**Vista de todos los hubs.** No hay hub central: sería un punto más que puede caer y un cuello de botella. En su lugar, un panel federado: el panel de cualquier hub puede mostrar los totales de toda la red.

- Cada hub publica cada minuto un resumen firmado: contadores (jugadores, salas, partidas, economía), los resúmenes de tamaño fijo que se suman, y su salud.
- El panel descarga los resúmenes de todos los hubs y los suma. Los jugadores únicos salen con un error de alrededor del 1 % (HyperLogLog); el resto, exacto.
- Un clic en un hub abre su propio panel. Los roles de staff valen en toda la red porque van firmados.
- Un veto va al hub dueño de esa cuenta (rendezvous) y se difunde a toda la red con la lista de vetados.
- Opcionalmente, un observador (Node, o una tarea programada en PHP) guarda los resúmenes para ver tendencias y avisa por webhook. Si cae, no afecta a nada más.
- Cada hub expone sus métricas en formato OpenMetrics, para quien ya use Prometheus o Grafana.

## Paquetes

Seis paquetes de red (uno por pieza, más el núcleo y la entrada) y uno opcional de ayudas de juego, donde la 0.4 tenía doce. Cada uno lleva el nombre de su concepto. Lo que solo usa un servidor, o pesa, tiene su propia entrada (`@mesh2play/hub/server`, `@mesh2play/weave/msgpack`, `mesh2play/i18n`), así que un juego solo lleva lo que usa: la publicación lo comprueba.

| Paquete | Contiene | Viene de |
|---|---|---|
| `mesh2play` | `joinWorld`, los seis tipos, salas, publicaciones, lectura `?net`; la sesión del jugador, controles y suavizado | `sdk`, `client` |
| `@mesh2play/core` | Hash, azar con semilla, matemática determinista, bucle de paso fijo, versiones, resúmenes que se suman | `core` |
| `@mesh2play/weave` | Transportes, señalización, Netmap, vecinos, áreas, árboles, reenvío, chat, voz, red simulada | `net`, `mesh` |
| `@mesh2play/verified` | Verified P2P: los seis tipos por dentro, Echoes, comités, agregación, rollback y lockstep, replicación por cambios | `sync`, `mesh` netplay |
| `@mesh2play/proof` | Proof-of-Play: firmas, sorteos, checkpoints, recibos, votos, auditorías, disputas, reputación | `trust` |
| `@mesh2play/hub` (+ `hub-php`) | Anchor hub: cuentas, plazas, guardado, economía, publicaciones, panel, conformidad | `hub`, `auth` |
| `@mesh2play/game` (opcional) | Reglas de juego, mundo, físicas, caminos, mapas, vóxeles, ECS | `rules`, `world`, `ecs` |

Las dependencias van en una sola dirección: `core` ← `proof` ← `hub` ← `weave` ← `verified` ← `mesh2play`. Proof-of-Play está debajo de la red, porque los enlaces y los árboles firman lo que llevan; `weave` señaliza con el cliente del hub. `@mesh2play/game` no depende de la red, así que sirve también para juegos de un jugador.

## Fases

| Fase | Qué | Hecho cuando |
|---|---|---|
| 1 · Contrato | Esta página en inglés y español, la API de `api/`, glosario, paquetes | Se entiende con claridad; la API y cada bloque de aquí compilan |
| 2 · Estado sin esperas, salas | `joinWorld`, `own`, `presence`, Echoes, colchón adaptativo, Hermite, dead reckoning, lockstep sobre `RollbackSession`, plazas en los dos hubs, Ed25519 nativo; Platform Race migrada | Con 4 jugadores (2 móviles, 2 ordenadores) un corte o una salida no para a nadie (0 esperas en `?net`); redes simuladas con 10 % de pérdidas, 100 ms de jitter y cortes de 5 s; conformidad de plazas en los dos hubs |
| 3 · Weave y lo compartido | 3a: la red de cada jugador, TURN el último, relevos probados, menos reintentos de parejas que no conectan. 3b: la malla del juego por latencia (Netmap, vecinos, relevos presentados desde la malla, desvíos), las salas como capa por encima, fuera los puentes de red y las salas públicas antiguas. 3c-1: las conexiones del juego abiertas una vez por `joinWorld`, las salas como una escena, el mundo abierto (zonas de Voronoi, conjuntos de interés, disparos comprobados contra lo que vio el tirador). 3c-2: aglomeraciones (cada jugador ve y se conecta con sus pocos más cercanos, y dice a quién ve), salas grandes que pasan a zonas. 3c-3: la multitud vista a través de los vecinos (de primera mano, unas dos veces por segundo), acciones sobre jugadores lejanos y sobre áreas, firmadas y llevadas por otros. 3c-4: lo que puede ver cada jugador decidido por el juego (`visibleTo`, `eyes`, sitios aproximados), conexiones señalizadas por la malla (claves firmadas una vez, señales selladas), aglomeraciones de cientos que no pierden a sus más cercanos. 3c-5: un árbol de difusión firmado y un árbol de agregación (lo que todos ven o hacen a una sola cosa: un boss, un documento), un resumen lejano de la multitud más allá de lo que cada uno ve uno a uno, los mensajes a cada vecino juntos por tick, los móviles como hojas, un borde Node como carril rápido junto a un hub PHP, vecinos de reserva, un presupuesto de subida; comprobado con 1000 y 2000 en un mismo sitio (un boss, una guerra, un desfile). 3d: comités, dormir y despertar; `turns`, `doc`, `secret`; el paquete `@mesh2play/weave` | Todos los pares se llegan sin conexión directa; el TURN solo lleva lo que ningún jugador puede; la caída de un miembro de comité no pausa nada; funcionan una pizarra y un juego de cartas |
| 4 · Proof-of-Play | Acciones provisionales, tres resultados, testigos, auditores externos, cadena de hashes y Merkle, muestreo, deshacer en cadena en el hub, reputación, apelaciones, veredictos y denuncias en el panel, listas negras firmadas en la malla | Las trampas simuladas se deshacen con todo lo que causaron; 1.000 partidas honradas con lag dan 0 condenas; lo ganado por compinches no se guarda sin auditoría externa |
| 5 · Operación, limpieza, carga | Publicaciones, el panel completo; se borra lo antiguo; documentación completa; guía de migración; ejemplos nuevos; 0.5.0 | No queda código sin usar ni exportaciones sin documentar; la prueba de carga pasa los tres escenarios sin cascada |
| 6 · Red de hubs, documentos, partidas asíncronas (0.6) | `doc`, `secret`, partidas asíncronas guardadas en el hub, telemetría, Web Push; datos repartidos por rendezvous, latido por la malla, comercio entre hubs, rankings fusionados, panel federado, OpenMetrics | Añadir un hub solo mueve su parte; ningún intercambio entre hubs crea ni pierde valor, aunque un hub caiga a mitad; el panel muestra los totales de la red |

Cada fase acaba igual: el CI completo (los dos hubs incluidos), los archivos cambiados y una prueba en dispositivos reales.

## Riesgos, límites y decisiones

| Riesgo o límite | Cómo se mide o se mitiga |
|---|---|
| Un juego que no es determinista | Matemática determinista y azar con semilla; el modo desarrollo avisa; si no cuadra nadie, conflicto sin castigo |
| Multitudes de móviles con poca subida | Se frena en vez de caer; se mide en la prueba de carga |
| Wallhacks en shooters competitivos | Enviar la posición solo a quien puede verla los reduce; quien está cerca necesita saber dónde estás |
| Físicas compartidas en lockstep | Necesitan un motor de físicas determinista; se documenta |
| Dos jugadores solos sin conexión directa | El hub como último recurso (lento con PHP en hosting compartido); TURN opcional |
| El hub PHP no puede ejecutar el código del juego | Quórum de auditores y apelaciones; un auditor Node opcional |
| Algoritmos validados en artículos con simulaciones | Cada uno se mide en nuestras pruebas antes de fiarse |
| Una biblioteca CRDT de terceros | Licencia, tamaño y encaje confirmados antes de la fase 3 |
| Web Push en iPhone | Solo con el juego añadido a la pantalla de inicio; se documenta |

**Decidido:** reconstruir sobre las cinco piezas trasladando lo probado (ni parchear ni empezar de cero); se mantiene el nombre Anchored Mesh, Weave sustituye a Weave Relays, nombres nuevos Netmap y Echo; el rollback se queda como modo lockstep, no como pieza; seis paquetes de red más uno opcional; todo junto como 0.5.0 con guía de migración desde 0.4; TURN opcional, nunca necesario; nadie pierde nada sin una prueba reproducible; el hub PHP sigue funcionando en cualquier hosting, el hub Node añade repetir pruebas y WebSocket.

**Descartado:** celdas de tiempo real en servidores del borde (resuelven la conectividad pero exigen un servidor aparte del hosting y centralizan el juego); hosts de partida por sectores (`WorldLinks`, sectores elásticos), sustituidos por comités, zonas de interés y presupuestos; EigenTrust para la reputación; un hub central para los totales (en su lugar, un panel federado).
