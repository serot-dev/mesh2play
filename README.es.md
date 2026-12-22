<p align="center"><img src="docs/public/banner.jpg" alt="Mesh2Play — librería para desarrollar juegos online, por Serot.Dev" width="100%"></p>

# Mesh2Play

**Versión 0.4.0** · desarrollada por **Serot.Dev** · licencia MIT

Librería modular en TypeScript para **desarrollar juegos multijugador y experiencias online en tiempo real**: RPG de acción y MMO, shooters y battle royale, carreras, deportes y lucha, supervivencia y crafteo, juegos de cartas, de mesa y de preguntas, aventuras cooperativas y apps colaborativas. Construida sobre **[Anchored Mesh](docs/es/guide/anchored-mesh.md)**: los jugadores juegan juntos mediante **P2P verificado**, **Proof-of-Play** hace inútil hacer trampas, **[Weave](docs/es/guide/weave.md)** hace que los propios jugadores lleven a los pocos que no pueden conectarse directamente y un **hub ancla** mínimo guarda lo que debe perdurar (cuentas, progreso, economía y el veredicto anti-trampas). El bajo coste y la velocidad del P2P, sin sus problemas clásicos. Determinista, segura por diseño, sin lag perceptible y funciona en cualquier hosting web de bajo coste.

**[Documentación](https://serot-dev.github.io/mesh2play/es/)** · [English](README.md) · [Demo jugable de rollback](https://serot-dev.github.io/mesh2play/es/examples/duel) · [Juego de demostración: Carrera de plataformas](https://serot-dev.github.io/mesh2play/es/games/platform-race) · [Informar de un error](https://github.com/serot-dev/mesh2play/issues)

**Por qué Mesh2Play, en 30 segundos:** un juego online en cualquier hosting web de bajo coste (los jugadores ejecutan el juego, un hub ancla pequeño en PHP o Node guarda lo importante) · trampas con el valor detectadas sin servidores propios · cuentas, personajes, gremios, chat, voz, emparejamiento, inventario, intercambios, casa de subastas y tienda con dinero real incluidos · cualquier género, desde concursos tipo Kahoot, carreras y shooters hasta construcción, crafteo y MMO con salas y miles alrededor de un jefe · modular: tú escribes las reglas, ella pone el online · MIT, tu hosting, nadie te lo puede apagar. [Comparado con el cliente-servidor clásico, Nakama, Colyseus, Photon, PlayFab, SpacetimeDB y Trystero →](docs/es/guide/why.md)

| Paquete | Qué hace |
|---|---|
| [`mesh2play`](packages/mesh2play) | La única puerta de entrada: `joinWorld`, salas y el mundo abierto, cosas compartidas que llevan comités, árboles que siguen muchos |
| [`@mesh2play/verified`](packages/verified) | P2P verificado: cada jugador ejecuta lo que controla (`own`, `presence`), comités para las cosas compartidas, totales contados una vez, mandatos |
| [`@mesh2play/core`](packages/core) | Azar con semilla, matemáticas enteras, bucle de paso fijo, eventos, hash de estado |
| [`@mesh2play/ecs`](packages/ecs) | Entidades–componentes–sistemas deterministas y serializables |
| [`@mesh2play/world`](packages/world) | Mapas, terreno, área de interés, caminos, vóxeles, física en punto fijo |
| [`@mesh2play/rules`](packages/rules) | Atributos, contenido validado, inventario, equipo (anillos, dos manos), estados alterados, crafteo, combate y tipos de daño, botín, habilidades activas y pasivas, efectos, niveles, misiones, eventos del mundo, reglas PvP |
| [`@mesh2play/sync`](packages/sync) | Predicción/rollback, relay de entradas, reconciliación, replicación por deltas, compensación de latencia |
| [`@mesh2play/net`](packages/net) | WebSocket, WebTransport (HTTP/3, UDP), WebRTC (P2P), memoria; rutas validadas; tickets |
| [`@mesh2play/trust`](packages/trust) | Proof-of-Play: sorteo VRF, faro, checkpoints Merkle, tribunales, auditorías, disputas por bisección, fianzas |
| [`@mesh2play/auth`](packages/auth) | Login con email/contraseña y Google, sesiones revocables, freno de intentos, cookies/CSRF |
| [`@mesh2play/hub`](packages/hub) | El servidor opcional: API HTTP, cliente, hub de referencia, suite de conformidad (+ edición PHP en `hub-php/`); roles de staff, mantenimiento, avisos, moderación |
| [`@mesh2play/mesh`](packages/mesh) | Red de jugadores: enlaces y relevos (Weave), áreas de interés, árboles que siguen muchos, netplay, chat, simulador de red |
| [`@mesh2play/sdk`](packages/sdk) | Una sola entrada con valores seguros, integridad de assets |
| [`@mesh2play/client`](packages/client) | Proyección isométrica, joystick táctil, teclado, interpolación, idiomas |

## Empezar

**¿Vas a usar la librería?** Sigue el [Inicio rápido](docs/es/guide/quick-start.md) (hub + SDK + dos jugadores conectados por WebRTC, unos 15 minutos), y después las [Recetas](docs/es/recipes/index.md), [Buenas prácticas](docs/es/guide/best-practices.md) y [Seguridad y DDoS](docs/es/guide/security.md). Los paquetes de npm solo llevan código compilado (6–40 KB cada uno, comprimido); los ejemplos y la documentación se quedan en este repositorio.

**¿Vas a trabajar en la propia librería?**

```bash
npm install
npm run check       # tipos + lint + más de 500 tests + build + ejemplos
npm run examples    # duelo con rollback, mazmorra MMO, pizarra, Mesh mode, recetas
npm run bench       # prueba de carga: 250 / 1000 / 2000 jugadores en un proceso
npm run native:test # núcleo Rust contra los vectores de TypeScript, ABI de C, bindings de C#
npm run e2e:browser # dos páginas reales de Chrome: login, señalización, datos y voz por WebRTC, caída del hub (necesita Chrome)
npm run docs:dev    # web de documentación bilingüe (EN/ES) con referencia API
```

El hub para hosting compartido está en [`hub-php/`](hub-php/README.md): súbelo, abre `install.php` y listo.

## Juegos de demostración

Juegos completos hechos con Mesh2Play, para jugar, leer y cambiar. Cada uno tiene su propio README con cómo ejecutarlo en tu ordenador, y una página en la documentación para jugarlo online.

| Juego | Qué es | Jugar online | Código y cómo ejecutarlo |
|---|---|---|---|
| **Carrera de plataformas** | Carreras de plataformas de 1 a 8 jugadores por sala: rollback, bots, objetos, cinco circuitos, tienda de colores, cualquier pantalla | [Jugar](https://serot-dev.github.io/mesh2play/es/games/platform-race#jugar) | [README](projects/platformer/README.es.md) ([English](projects/platformer/README.md)) |

Para probar uno en tu ordenador (Node.js 20+; en Windows escribe `npm.cmd`):

```bash
npm install                                   # una vez, en la raíz del repositorio
cd projects/platformer && npm run hub         # terminal 1: el hub del juego
cd projects/platformer && npm run dev         # terminal 2: el juego, en http://localhost:5173
```

## Una muestra

```ts
import { World, defineComponent } from '@mesh2play/ecs';
import { attack } from '@mesh2play/rules';

const Health = defineComponent('health', { hp: 45 });
const world = new World({ seed: 1 });
const lobo = world.spawn();
world.add(lobo, Health);

const r = attack(world.rng, { dcMin: 3, dcMax: 8, acc: 8 }, { acMin: 0, acMax: 2, agi: 5 });
if (r.hit) world.require(lobo, Health).hp -= r.damage;   // el mismo resultado en todas las máquinas
```

## Lo más destacado

- **Sensación de cero lag**: sesiones de predicción/rollback que convergen bit a bit con 150–300 ms de latencia.
- **UDP en el navegador**: datagramas WebTransport y canales WebRTC no fiables, con vuelta automática a WebSocket.
- **Weave**: cada jugador de un juego mantiene unos pocos vecinos, los más cercanos en el Netmap; a los jugadores que no consiguen una buena conexión los lleva otro jugador conectado a ambos (de la sala, o un vecino presentado para la pareja), sellado de extremo a extremo, y un desvío por un vecino gana a una ruta directa lenta; los mensajes de la sala llegan siempre, por el hub si no hay otra cosa. Un TURN de pago va el último.
- **El mundo abierto**: sin salas ni sectores. Cada jugador se conecta solo con los jugadores cercanos (zonas de Voronoi), recibe a ritmo completo a quienes mira y al resto menos a menudo, y el objetivo comprueba cada disparo contra dónde estaba cuando el tirador lo vio: el trabajo de cada jugador depende de lo que ve, no de cuántos juegan.
- **Proof-of-Play**: sorteo VRF validado con los vectores del RFC 9381, checkpoints Merkle, disputas por bisección, recibos con finalidad según su valor, auditorías con trampas, fianzas y reputación.
- **Medido**: ~2000 jugadores por proceso en 50 ms por tick; 1.000 jugadores apiñados en un cuadrado, cada uno enviando unos 200 mensajes por segundo haya la multitud que haya; ~9.000 recibos agregados/s en un servidor PHP pequeño.
- **Hub mínimo**: una API HTTP y dos implementaciones (PHP para cualquier hosting con cPanel, TypeScript para Node/edge) con una sola suite de conformidad, probada en MariaDB, PostgreSQL y SQLite.
- **Nunca se queda colgado**: el juego va a velocidad normal con los jugadores que haya; con pocos, lo que tiene valor queda provisional, con loot sellado y detección de repeticiones, también sin conexión.
- **Economía incluida**: inventarios, tienda del juego, intercambios con depósito, casa de subastas y composición genérica (casas, bases, piezas de vehículos, mejoras), atómicos y a prueba de carreras en cualquier base de datos SQL, con un libro de cuentas inalterable para auditar.
- **Vende tus propios productos**: tienda con dinero real con Stripe o cualquier proveedor firmado, membresías y desbloqueos, límites de compra, reembolsos y concesiones de administrador.
- **Miles en un mismo sitio**: a un jefe de mundo lo lleva un comité de los jugadores cercanos y la multitud lo sigue por dos árboles; con 1.000 apiñados alrededor, su líder recibió unos 115 mensajes por segundo, y cuando se cayó toda la multitud siguió al siguiente 2,8 s después, con cada golpe contado una vez (simulado; [detalles](docs/es/guide/open-world.md#la-sigue-una-multitud-un-boss-de-mundo)).
- **Online tan fácil como en local**: `Netplay` da netcode con rollback a los juegos de acción en una docena de líneas.
- **Social, para cualquier juego online**: emparejamiento (por habilidad, en grupo, respetando bloqueos), grupos, salas e invitaciones, amigos, gremios, chat entre jugadores y mensajes a amigos y gremios, voz de jugador a jugador.
- **Un mundo que se queda**: datos compartidos con versión para pueblos, propiedades y mundos de bloques (`VoxelWorld`), con parcelas que solo su dueño puede escribir.
- **Sin ningún servidor** si quieres: señalización WebRTC copiando y pegando un código entre dos jugadores.

## Núcleo nativo (Rust): estado y plan

**Disponible ya** (`native/`): `mesh2play-core`, un crate de Rust con ABI de C (`native/core/include/mesh2play.h`) y bindings de C# (Unity, Godot .NET). Implementa todo lo que debe ser idéntico entre plataformas —RNG determinista y `seedFrom`, JSON canónico y hashes, Ed25519 estricto, recibos, raíces Merkle y firmas de lote, loot sellado y cadenas de intentos, paquetes binarios de replicación (`DeltaCodec`)— y está probado bit a bit contra vectores generados con los paquetes TypeScript (Rust, C y C# se comprueban en CI).

**Planificado para versiones futuras** (plan de implementación; se aceptan contribuciones):

1. **Target WebAssembly** del mismo crate (`wasm-bindgen`), publicado como backend opcional de los paquetes TypeScript.
2. **Paquetes para motores**: paquete UPM de Unity y `.uplugin` de Unreal con binarios precompilados para Windows, macOS, Linux, Android e iOS; una **GDExtension** de Godot para GDScript.
3. **Capa de simulación en Rust**: versiones de `@mesh2play/ecs` (snapshot/restore/hash), la física en punto fijo y las fórmulas de `rules`, verificadas con el mismo sistema de vectores, para que clientes nativos y web compartan tribunales.
4. **Runtime de la red en Rust**: overlay (gossip, relés, relevo) sobre WebRTC nativo (`webrtc-rs`/libdatachannel) y un cliente tipado del hub.
5. **Sorteo VRF y verificación drand** en Rust.
6. **Publicación automática**: artefactos en crates.io, NuGet y GitHub Releases generados por CI en cada versión.

No hay hub en Rust ni está previsto: los dos hubs son Node (TypeScript) y PHP. Comparten una API, una suite de conformidad y una prueba diferencial que envía las mismas operaciones aleatorias a los dos y exige respuestas idénticas. El crate de Rust es el núcleo nativo para motores, no un servidor.

## Auditoría

Mira [AUDIT.es.md](AUDIT.es.md): la última auditoría interna, qué se encontró y corrigió, y los huecos pendientes.

## Hoja de ruta

**La 0.5 se está diseñando en [design/](design/README.es.md):** la [arquitectura](design/architecture.es.md) rehecha alrededor de cinco piezas y una sola entrada, `joinWorld`, para que nadie espere a nadie y no haga falta un servidor TURN; su API se comprueba en cada build. Mira también [Contribuir → Hoja de ruta](docs/es/guide/contributing.md#hoja-de-ruta). Aún sin hacer y conviene saberlo: una auditoría de seguridad independiente (el material está listo: [modelo de amenazas](docs/es/guide/threat-model.md), [AUDIT-SCOPE.md](AUDIT-SCOPE.md)) y una prueba de carga con muchas máquinas y dispositivos reales (la prueba multiproceso `npm run load` ya usa HTTP y WebRTC reales).

El código, los comentarios y la API están en inglés para facilitar la adopción; la documentación está en inglés y en español.

## Estructura

```
packages/<nombre>/src   código fuente
packages/<nombre>/test  tests (Vitest)
examples/               ejemplos ejecutables, recetas, pruebas de carga y la demo para navegador
projects/<juego>/       juegos de demostración completos, cada uno con su README (Carrera de plataformas: projects/platformer)
hub-php/                el hub para hosting compartido (PHP ≥ 8.3, sin Composer)
native/                 núcleo Rust, cabecera C, bindings de C#, vectores entre lenguajes
docs/                   web VitePress (EN en /, ES en /es/) + API con TypeDoc
design/                 el contrato de diseño de la 0.5: arquitectura (EN/ES) y declaraciones de la API
```

## Licencia

MIT; ver [LICENSE](LICENSE). Mesh2Play está desarrollada por Serot.Dev.
