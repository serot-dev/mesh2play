[English](ARCHITECTURE.md) · **Español**

# Arquitectura

Qué partes tiene Mesh2Play, de qué responde cada una y dónde se toca para añadir algo. Cómo funciona cada una, con más detalle: [la guía](https://serot-dev.github.io/mesh2play/es/guide/anchored-mesh). *Jugador* es aquí cualquiera que participe, también en una app.

## Anchored Mesh

Personas enlazadas entre sí (la malla, *mesh*) y un hub pequeño que guarda lo que dura (el ancla, *anchor*).

<img src="docs/public/drawings/mesh-es.svg" alt="Personas enlazadas entre sí, y un hub pequeño que guarda lo que dura" width="420">

| Parte | Pregunta | Respuesta | Paquete |
|---|---|---|---|
| **Weave** | ¿Cómo llegan los mensajes? | Directos, o a través de otros; en multitudes, por árboles | `weave` |
| **P2P verificado** | ¿Quién lleva cada cosa? | Cada uno lo suyo; lo que es de todos, un comité que se vigila | `verified` |
| **Proof-of-Play** | ¿Por qué creer lo que alguien ganó? | Lo firman quienes lo vieron, no quien lo gana | `proof` |
| **Hub ancla** | ¿Quién lo guarda? | Comprueba firmas y guarda. Nunca mueve lo que pasa en vivo | `hub`, `hub-php` |

`mesh2play` junta las cuatro en una llamada, `joinWorld`. `core` es la base común: azar con semilla, las mismas cuentas en cada navegador, relojes.

### Los tipos de cosas

<img src="docs/public/drawings/things-es.svg" alt="Los tres tipos de cosas, y quién lleva cada uno: su dueño, un comité o nadie" width="420">

| Tipo | Quién la lleva | En un juego | En una app |
|---|---|---|---|
| **1. Propia** (`own`, `presence`, `topic`) | Su dueño | Un personaje, un gesto | Un avatar, un cursor |
| **2. Compartida** (`shared`, `turns`) | Un comité de los que están cerca | Un cofre, el balón | Un tablero, una votación |
| **3. Ambiental** (`ambient`) | Nadie: sale del reloj común | El día y la noche | Una cuenta atrás |

Lo que cuenta es quién la cambia, no quién la ve. Una cosa propia se escribe de una de tres formas. Con `own` tiene reglas (un personaje que corre y choca con las paredes), así que los demás saben por dónde seguirá. Con `presence` es solo un dato (dónde está un cursor), y los demás muestran el último que llegó. `topic` es un dato para cientos (las diapositivas de una charla): cada jugador lo pasa a unos pocos. Una cosa compartida llega a cientos igual, con `crowd: true` (un jefe de mundo).

### De lo que alguien hace a lo que se guarda

Igual para abrir un cofre que para aprobar una tarea.

1. Alguien actúa, y lo ve al momento.
2. El comité lo calcula, cada miembro por su cuenta: el líder lo lleva, el sustituto está listo para relevarlo y los miembros comprueban.
3. Si coinciden, firman un recibo (Proof-of-Play).
4. El hub comprueba el recibo y lo guarda una sola vez.

<img src="docs/public/drawings/committee-es.svg" alt="Un comité cuando todo va bien, cuando se va su líder y cuando su líder miente" width="420">

- Un comité tiene 2, 3 o 5 miembros, según la importancia. Si el líder se va, otro lo releva en menos de un segundo. Si miente, su resultado no coincide: lo cambian, y se deshace lo que se inventó.
- Cuánto se acepta por hora depende de quién miraba: el comité solo (nada, hasta que la app diga cuánto), un testigo lejano que sortea el hub (más), o una máquina del dueño de la app (sin límite).
- Cuando cientos siguen una cosa, se la pasan unos a otros por dos árboles. Cada persona reparte en uno y en el otro solo recibe, así que quien falle está, como mucho, en uno de los dos caminos.

### Los enlaces, por orden

1. **Directo**, con STUN. Es lo normal.
2. **A través de otro jugador**, sellado. Un edge hub puede ser ese jugador.
3. **TURN**, si lo hay y nadie más puede.
4. **El hub**, solo para los mensajes de una sala, nunca para lo que pasa en vivo.

### Un servidor opcional

Una app funciona con un solo hub. Un edge hub ([`@mesh2play/edge`](packages/edge/README.es.md)) es para quien lo necesite: un jugador que está siempre, en un servidor. Cada jugador que tiene cerca mantiene un enlace con él, y él

- presenta a los jugadores entre sí, y lleva los mensajes de quienes no pueden enlazar;
- pregunta al hub ancla por todos sus jugadores en una sola petición (`parts/edges.ts`): quién hay, y las señales que abren enlaces. El hub ancla sigue siendo quien sabe quién hay en una sala, así que los edge hubs no se dicen nada entre ellos;
- puede vigilar lo que dan las cosas.

Tiene su propia clave, nunca el `secret` del hub, y habla por un jugador solo con el pase que el hub le dio a ese jugador. Sin él, o si se cae, los jugadores preguntan ellos mismos al hub. Aún no está en npm.

## Dónde se toca para añadir algo

Los paquetes, por orden: `core`, `proof`, `hub`, `weave`, `verified`, `mesh2play`. Cada uno solo puede usar los anteriores.

| Para añadir | Toca | Y además |
|---|---|---|
| Un tipo de cosa o actividad nuevo | `packages/mesh2play/src`, **encima de `shared`** (como `turns.ts`) | Un ejemplo que sea un juego y otro que no |
| Algo que se guarda o se consulta | Los dos hubs, la parte de su tema: `packages/hub/src/parts` y `hub-php/src/Parts` | Un caso en `packages/hub/src/conformance`, un método en `client.ts` |
| Algo que solo necesita un producto | Nada en la librería: una ruta propia en el hub ([Añadir lo tuyo](https://serot-dev.github.io/mesh2play/es/guide/extending)) | |
| Otra forma de conectar | `packages/weave/src/transport` | Una prueba en la red simulada (`SimNet`) |
| Cómo trabaja un comité | `packages/verified/src/committee.ts` | Pruebas con una caída, un corte y un mentiroso |
| Una firma o una comprobación | `packages/proof/src` | Lo mismo en `hub-php` |
| Un paquete nuevo | Casi nunca: solo para algo opcional que la mayoría no querría | |

Si una pieza no cabe en las partes de arriba, háblalo antes en una incidencia.

### Por dentro del hub

Los dos hubs están partidos por temas, con las mismas partes y los mismos nombres (`rooms.ts` y `Rooms.php`, `receipts.ts` y `Receipts.php`…). Cada parte tiene sus rutas y lo que necesitan.

| | Node (`packages/hub/src`) | PHP (`hub-php/src`) |
|---|---|---|
| Cómo entra y sale una petición | `create-hub.ts` | `App.php` |
| Un tema: sus rutas, y lo que ofrece a los demás | `parts/<tema>.ts` | `Parts/<Tema>.php` |
| Lo que comparten todas las partes | `parts/state.ts`; `parts/hub.ts` las junta | `Parts/State.php` |
| Las reglas de las grandes, aparte de las peticiones | `economy.ts`, `rooms.ts`, `justice.ts`, `publications.ts` | `Economy.php`, `Rooms.php`, `Justice.php`, `Publications.php` |
| Lo que debe ser igual en los dos | `conformance/<tema>.ts` | La misma suite |

Solo Node tiene `parts/snapshots.ts`: lo guarda todo en memoria, y PHP en su base de datos.

## Reglas que valen en todas partes

- **Dos hubs, un comportamiento.** Lo que cambia en Node cambia en PHP, y la suite de conformidad pasa en los dos.
- **Lo que llega de fuera se comprueba**, con límite de tamaño y de frecuencia. Los permisos se comprueban en el hub. Nada secreto en el cliente, los registros ni el repositorio.
- **Criptografía** solo de libsodium, OpenSSL y `@noble`.
- **Nadie espera a nadie.** Toda espera tiene un plazo, y todo papel, alguien que lo releva.

Cómo enviar un cambio: [CONTRIBUTING](CONTRIBUTING.es.md).
