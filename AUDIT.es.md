# Auditoría de Mesh2Play — del 25-11 al 2-12-2026

Auditoría realizada por **Serot.Dev**.

## En cifras

| | |
|---|---|
| Pasadas de revisión | 263 |
| Hallazgos registrados | **404** |
| Arreglados en el código (la mayoría con un test automático, el resto comprobado a mano; la mayoría en los dos hubs) | **390** |
| Revisados sin nada que arreglar (no eran fallos: ángulos comprobados que se quedan como tests) | 3 (#238, #240, #243) |
| Abiertos | 0 conocidos |
| Tests al final | 419 tests de TypeScript (también en Node 20 y 24), los 15 ejemplos por conceptos y el duelo con rollback jugados en Chrome real, el hub de Node bajo Bun, Deno y workerd, dos páginas reales de Chrome por WebRTC (datos, voz, un relé TURN, una caída del hub), 200 jugadores con WebRTC real en el hub PHP con MariaDB y con PostgreSQL, el hub PHP bajo Apache con MariaDB, detrás de nginx + PHP-FPM y en PHP 8.4 y 8.5, los paquetes npm empaquetados en un proyecto vacío, la suite de conformidad en Node y en PHP con SQLite, MariaDB y PostgreSQL (incluidas todas las pruebas opcionales), 82 tests de la suite PHP por base de datos, los cuatro fuzzers, 11 tests de Rust, la API C y el binding de C# ejecutados contra la biblioteca nativa, 430 fragmentos de documentación comprobados; desde la publicación, el CI de GitHub: Node 20, 22 y 24, y PHP 8.3, 8.4 y 8.5, cada uno con SQLite, MariaDB 11 y PostgreSQL 16 (`en_US.UTF-8`) |


Revisión interna de la versión 0.3.0. **No** sustituye a una auditoría de seguridad independiente, que sigue siendo recomendable antes de que haya dinero real en juego.

## Alcance y método

- **Código leído:** los dos hubs (TypeScript y PHP), la economía, los pagos, las primitivas de confianza, el runtime de la red (overlay, `PeerLinks`, `Netplay`, señalización), el SDK y los bindings del núcleo en Rust.
- **Ataques reproducidos:** cada fallo sospechado se escribió primero como un ataque en `packages/hub/test/attacks.test.ts`, se confirmó contra el código antiguo y después se corrigió. Los mismos ataques se añadieron a la suite de conformidad, así que el hub PHP se comprueba igual en MariaDB, PostgreSQL y SQLite.
- **Comprobación final:** 143 tests de TypeScript, 6 de Rust más los bindings de C y C#, la suite de conformidad del hub PHP en 3 bases de datos (con 4 procesos simultáneos en MariaDB y PostgreSQL), todos los ejemplos, el benchmark de 5.000 nodos y la compilación de la documentación en los dos idiomas.

## Resumen

| Área | Antes | Después |
|---|---|---|
| Integridad de la economía | **Crítico**: 3 cuentas nuevas podían fabricar oro sin límite | Los jueces necesitan reputación, cuentas distintas y nunca ser el beneficiario; valor mínimo; auditores de confianza |
| Auditorías | Repetir el checkpoint público confirmaba cualquier cosa; un auditor podía contar dos veces | Los auditores necesitan reputación, cuentan una vez y no pueden auditar lo que les beneficia; `trustedAuditorsOnly` |
| Reputación | Se inflaba repitiendo denuncias | Una denuncia por cuenta y nodo |
| Atomicidad | El crafteo necesitaba 2 recibos (se podía crear sin pagar) | Recibos `transact`, todo o nada |
| Abusos P2P | Inundaciones sin límite, agotamiento de conexiones, entradas del futuro lejano | Presupuestos, límites, filtros y ventanas de entrada |
| Extensibilidad | La lógica propia en el servidor obligaba a hacer un fork | Hooks, rutas propias, `authenticate` y guía de extensión |
| Documentación | Sin guía de extensión ni tabla de errores; el modelo de seguridad no se explicaba | Añadidos los dos, en inglés y español |

## Fallos corregidos

| # | Gravedad | Área | Fallo | Corrección | Comprobado con |
|---|---|---|---|---|---|
| 1 | Crítica | Recibos del hub | 3 cuentas registradas cualesquiera (cuentas alternativas) podían cofirmar un `grant` y fabricar monedas u objetos sin límite. | Los jueces necesitan reputación ≥ `judgeMinReputation` (100 por defecto) o la confianza del operador (`POST /v1/admin/trust`). Deben ser cuentas distintas y el beneficiario nunca puede juzgar. | ataques #1 y #2; conformidad «security: fresh or self-interested judges» |
| 2 | Crítica | Recibos del hub | `value` lo declaraba el propio recibo, así que con `value: 1` cualquier concesión se saltaba la auditoría. | Valor mínimo calculado según lo que mueve el recibo (`economyValues`); `max(declarado, calculado)` decide la auditoría. | ataque #3; conformidad «value floor» |
| 3 | Alta | Auditorías | Cualquier cuenta confirmaba repitiendo el checkpoint público del recibo. Una cuenta podía responder varias veces. El beneficiario podía auditar su propio recibo. | Los auditores necesitan reputación (o ser de confianza con `trustedAuditorsOnly`); cada cuenta cuenta una vez; beneficiarios y miembros quedan excluidos. La documentación explica que el hub no puede demostrar que un auditor repitió de verdad el checkpoint, así que se recomiendan auditores del operador para lo que tenga valor. | ataques #3 y #4; conformidad |
| 4 | Alta | Reputación | Repetir denuncias `agree` inflaba la reputación (una cuenta → 150 puntos). | Una opinión por (cuenta, nodo); una nueva sustituye a la anterior. | ataque #5; conformidad |
| 5 | Alta | Economía | Craftear con dos recibos (consumir + conceder) podía entregar el resultado aunque el pago fallara. | Tipo de recibo `transact`: remove, destroy, modify, add, items y entitle en un solo paso atómico. | ataque #8; conformidad «atomic transactions» |
| 6 | Media | Economía | Un `grant` con un uid explícito igual al sku de un objeto único de la tienda se lo quedaba antes de que nadie lo comprara. | Prefijos reservados `shop:` / `order:` / `admin:`; los objetos únicos de la tienda usan `shop:<sku>`. | ataque #6; conformidad |
| 7 | Media | Economía | Consumir un contenedor amueblado dejaba su contenido bloqueado para siempre. | Se rechaza consumir un contenedor con contenido (y se marca). | ataque #7; conformidad |
| 8 | Media | Hub TS | Las comparaciones de token, ticket edge y token de administrador no eran de tiempo constante. | `safeEqual` en todas. | revisión de código |
| 9 | Media | Hub TS | La IP del cliente se leía de `x-forwarded-for` por defecto, así que el límite de peticiones se saltaba falsificando esa cabecera. | Solo se usan cabeceras de proxy con `trustProxyHeaders`; `toNodeHandler` pasa la dirección real del socket. | revisión de código |
| 10 | Media | Hub TS | `toNodeHandler` cargaba en memoria peticiones de cualquier tamaño (DoS por memoria). | Límite de 1 MB con respuesta 413. | revisión de código |
| 11 | Media | Red | Un vecino podía inundar de gossip sin límite. | Presupuesto por vecino (`maxPerSecond`, 200 por defecto): lo que excede se descarta y quien insiste se desconecta. | test «flooding neighbour» |
| 12 | Media | Red | Cualquier usuario del hub podía hacer que un jugador abriera conexiones WebRTC sin límite. | `PeerLinks` con `maxPeers` (16 por defecto) y un filtro `accept`. | test «PeerLinks refuses strangers» |
| 13 | Baja | Netplay | Un jugador podía hacer que los demás guardaran entradas de ticks arbitrariamente lejanos. | Se ignoran las entradas fuera de ±120 ticks. | revisión de código; el test de Netplay sigue convergiendo |
| 14 | Baja | Tienda | El webhook de Stripe no comprobaba el importe pagado. | `amount_total` y la moneda deben coincidir con el pedido; si no, se crea una marca `order_amount_mismatch`. | revisión de código |
| 15 | Baja | Escala del hub TS | Las comprobaciones de intercambios y anuncios recorrían todo el historial; los contadores del límite de peticiones crecían sin fin. | Índices de abiertos; contadores acotados. | tests |
| 16 | Baja | Escala del hub PHP | Listar el mercado sin filtrar por tipo no podía usar un índice para ordenar. | Índice `(status, created)`. | esquema v5 (migración automática) |
| 17 | Latencia | Señalización | Durante la conexión se consultaba cada 1 s, así que conectar tardaba 2–3 s. | 300 ms mientras se conecta (en reposo sigue siendo 10 s). | ejemplo de inicio rápido |

## Valoración de la modularidad

Las mecánicas nuevas se escriben en el propio código del juego, con piezas que ya existen (mira `docs/es/guide/extending.md`):

| Tipo de mecánica | Cómo | ¿Hace falta un fork? |
|---|---|---|
| Reglas, hechizos, IA, física | tus sistemas deterministas + contenido con `Registry` | no |
| Progreso persistente (misiones, logros) | tipos de recibo propios + `rebuild` | no |
| Todo lo que gasta para producir (crafteo, mejoras, comercio con NPC) | recibos `transact` | no |
| Casas, bases, vehículos, mascotas, cartas | objetos + `attrs` + `contents` + `modify` | no |
| Reacciones en el servidor | `hooks.onReceiptFinal` / `on_receipt_final` | no |
| Endpoints propios | `hub.authenticate` + composición de fetch / `extra_routes` | no |
| Mensajes de red, transportes y almacenes propios | mensajes por `PeerLinks`, interfaces pequeñas | no |
| Operaciones atómicas nuevas del hub (p. ej. subastas con pujas) | cambiar los dos hubs + la suite de conformidad | sí (contribución) |

## Huecos pendientes (por prioridad)

1. **Privacidad / RGPD (alta para juegos en la UE):** todavía no hay endpoints para borrar la cuenta ni para exportar los datos. Hay que añadir `DELETE /v1/me` (anonimizar) y `GET /v1/me/export` antes de lanzar en la UE.
2. **Auditoría de seguridad independiente y prueba de carga real:** las dos siguen pendientes. Todas las cifras de la documentación salen de una sola máquina.
3. **El hub no puede demostrar que un auditor es honesto:** no puede comprobar que el auditor repitió de verdad la simulación. Usa auditores del operador (`trustedAuditorsOnly`) para todo lo que tenga valor con dinero real; un protocolo a prueba de esto (auditores que envían la transcripción de la bisección) queda para el futuro.
4. **El gossip de la red no está autenticado de extremo a extremo:** un vecino puede falsificar el campo `origin`. Firma con `signValue` todo lo que importe y verifícalo al recibirlo. Un gossip firmado integrado queda para el futuro.
5. **Validación de compras de App Store / Google Play:** no está integrada (usa el webhook genérico firmado).
6. **Persistencia del hub TypeScript:** solo guarda en memoria. En producción usa el hub PHP o contribuye un adaptador de almacenamiento.
7. **Herramienta para archivar el libro de cuentas:** se puede archivar, pero aún no hay endpoint ni script.
8. **Paginación del inventario:** `GET /v1/assets` lo devuelve todo; los jugadores con decenas de miles de objetos necesitan `after`/`limit`.
9. **Baneos en los hubs edge:** se aplican cuando caduca el ticket (15 min por defecto; configurable).
10. **Señalización más rápida:** long-polling o Server-Sent Events acortarían aún más las conexiones en los hostings que lo permitan.
11. **Motores nativos:** el núcleo en Rust cubre el determinismo y la confianza; el ECS, las reglas, la red y WebRTC aún no son nativos.

## Valoración de la documentación

- **En inglés y español, con las mismas páginas en los dos idiomas:** inicio rápido, instalación (con tamaños de los paquetes), conceptos, 12 páginas de paquetes, 12 recetas, guía por tipo de juego, guía de extensión, seguridad (con DDoS y el nuevo modelo de jueces), escalado, API del hub con tabla de errores y motores nativos.
- **Ejemplos ejecutables en CI:** inicio rápido (HTTP y WebRTC reales), recetas (azar, mundos, economía, escalado, comercio, composición), duelo, mazmorra, pizarra, modo Mesh y benchmarks.
- **Limitación conocida:** la referencia de la API generada con TypeDoc solo está en inglés.

## Segunda pasada (el mismo día): lógica, aritmética y reglas de verificación

Nueva batería de ataques: `packages/hub/test/attacks2.test.ts`. Mismo método que en la primera pasada: cada ataque se reprodujo primero, después se corrigió y luego se añadió a la suite de conformidad. Ahora todos los hubs se prueban con 4 procesos simultáneos en SQLite, MariaDB y PostgreSQL.

| # | Gravedad | Fallo | Corrección |
|---|---|---|---|
| 18 | Alta | **Adelantarse:** quien veía un recibo podía enviarlo antes sin firmas; el hub lo recordaba como `rejected` para siempre y el recibo legítimo quedaba bloqueado. | Los recibos rechazados no se recuerdan. En PHP, una actualización condicional garantiza que solo uno de varios envíos simultáneos lo finaliza (comprobado: 10 envíos en paralelo abonan una sola vez). |
| 19 | Alta | **Auditores hostiles:** un auditor con reputación que respondía mal dejaba un recibo legítimo `disputed` para siempre. | Las auditorías son votos: final cuando confirmaciones − desacuerdos ≥ `requiredAudits`; en disputa solo si los desacuerdos ganan por uno más. `POST /v1/admin/resolve` resuelve las disputas. |
| 20 | Alta | **Reputación Sybil:** cinco cuentas nuevas podían hundir cualquier nodo en −100 (o inflarlo). | Solo las cuentas con reputación mueven la reputación; se confiere desde los nodos de confianza del operador hacia fuera. |
| 21 | Alta | **Repetir tiradas de botín:** el cliente elegía el id de la caja (por ejemplo, con el tick de la muerte), así que renombrar la caja volvía a tirar. | Una tirada sellada por id de caja estable hasta `POST /v1/loot/claim`; rechazarla o renombrarla no sirve de nada. La documentación pasa a ids estables. |
| 22 | Media | **Desbordamiento y redondeo:** concesiones de 2^52 llevaban los saldos por encima de 2^53 (pérdida de precisión en JS). Los días de los derechos no tenían límite. La comisión `importe × bp` podía superar 2^53. | ≤ 10¹² por operación, saldos ≤ 2^53−1 (se rechaza con `economy_overflow`), derechos ≤ 100 años, fórmula de comisión exacta, comisión limitada a 0–10000 bp. |
| 23 | Media | **Límites de compra:** abrir varios pagos antes de pagar se saltaba `limit`. | El límite se vuelve a comprobar cuando llega el pago; los pedidos de más quedan como `over_limit` (marca para el administrador, a reembolsar). |
| 24 | Media | **Divergencia entre hubs:** JS redondea los enteros por encima de 2^53 y PHP los mantiene exactos, así que el mismo recibo daba hashes distintos (y las firmas de clientes JS fallaban en PHP). | Los dos hubs rechazan enteros no seguros en los recibos. |
| 25 | Media | **Gossip falsificado o suprimido:** un vecino podía falsificar `origin` o enviar antes un id de mensaje para que el real se descartara como duplicado. | `MeshNode` con `identity` + `requireSigned`; las firmas se verifican **antes** de deduplicar. |
| 26 | Hueco cerrado | **RGPD:** faltaban la exportación y el borrado. | `GET /v1/me/export`, `DELETE /v1/me` (pide reautenticarse). Se borran los datos personales; las posesiones y las ofertas abiertas se cancelan con devolución; se revocan las sesiones; queda un id seudónimo en recibos y pedidos. |
| 27 | Hueco cerrado | **Inventarios enormes:** `GET /v1/assets` lo devolvía todo de golpe. | Paginación (`after`, `limit`, `next`); la exportación sigue incluyendo todas las páginas. |

### Aritmética y reglas comprobadas como coherentes

- Quórum = ⌊miembros/2⌋+1 firmantes válidos distintos. Claves o cuentas repetidas no pueden ocupar varios asientos.
- Valor usado para decidir la auditoría = max(declarado, calculado); el cálculo es idéntico en los dos hubs (probado).
- Aritmética del depósito en intercambios y devoluciones al cancelar o caducar: los saldos de antes = los de después (conformidad).
- Mercado: comprador −precio, vendedor +precio−comisión, la comisión sale de la economía, un único comprador (conformidad con compradores simultáneos).
- Los derechos se alargan desde max(ahora, caducidad actual); lo permanente sigue siendo permanente.
- `transact` lo valida todo antes de escribir; no se crea nada si no se paga todo.

### Huecos que siguen abiertos

Siguen abiertos los puntos 2–7 y 9–11 de la primera pasada. El punto 4 (gossip sin firmar) queda resuelto al activar `requireSigned`; sigue desactivado por defecto por compatibilidad, así que actívalo en producción. Los puntos 1 y 8 están cerrados.

## Tercera pasada: robustez en tiempo real (sectores, combates, latencia)

Método: `examples/bench/stress-sectors.ts` (`npm run bench:sectors`) intenta romper el sistema de sectores. Cada fallo de abajo se midió antes de corregirlo, se corrigió y después se fijó con una prueba. Las ideas de diseño se contrastaron con libp2p gossipsub v1.1, Unreal Iris, Netcode for Entities, el traspaso de autoridad al estilo SpatialOS, EVE Online y GGPO.

| # | Gravedad | Fallo | Corrección | Antes → después |
|---|---|---|---|---|
| 28 | Alta | **Traspasos de ida y vuelta**: una entidad que se movía de lado sobre un borde cambiaba de dueño casi en cada tick. | Propiedad pegajosa `ownerOf(actual, x, y, margin)`; se elimina `crossing()`. | 603 → 0 traspasos/min |
| 29 | Alta | **Distribuciones distintas**: cada nodo calculaba los sectores elásticos con su propia visión (algo distinta) de las posiciones. | La autoridad de la región publica `toJSON()`; los demás la cargan con `load()` (validada y acotada). | no coinciden → idénticas |
| 30 | Alta | **Bordes que parten combates contra jefes**: un combate sobre una línea de cuadrante se repartía entre 4 tribunales. | `pin()` sobre las zonas de encuentro; las líneas de corte las rodean. | 4 sectores → 1 |
| 31 | Alta | **Ping bajo falso**: el pong llevaba la marca de tiempo del propio par, así que cualquier nodo podía declarar ~0 ms y ganar más asientos en los tribunales. | RTT cronometrado contra el ping realmente enviado; `measuredRtt()` (mediana de lo que miden otros) para los pesos. | 23,3 % → 5,5 % de asientos para un nodo lejano |
| 32 | Media | **Una pausa del recolector de basura ralentizaba todo un combate**: la dilatación del tiempo seguía una media. | Mediana de los últimos 5 ticks; los vecinos que comparten un combate siguen al más lento (`capBp`). | 45 % de velocidad → 100 % |
| 33 | Media | **CPU en un asedio**: cada cliente volvía a comparar todas las entidades visibles. | Detección de cambios compartida por tick, deltas solo de lo que se envía y top-K en O(n). | 17,5 → 7,6 ms/tick (55 clientes × 600 entidades) |
| 34 | Media | **Difundir basura no tenía coste**: los mensajes inválidos se descartaban, pero quien los enviaba seguía conectado. | Faltas al estilo gossipsub: lo rechazado no se reenvía; 3 faltas = desconexión + baneo de 10 min. | — |
| 35 | Media | **Aislamiento (eclipse)**: los desconocidos que llamaban podían ocupar todas las conexiones. | `PeerLinks({ reserveOutbound })` reserva una cuarta parte de los huecos para las conexiones que abres tú. | — |
| 36 | Media | **`TribunalSession.isLegitimate`** aceptaba a cualquier candidato, no solo a los miembros y suplentes actuales. | Corregido. | — |
| 37 | Baja | **Ida y vuelta por la red al matar al jefe**: la semilla del botín se pedía en el momento de la muerte. | `loot()` guarda la semilla sellada: se pide al empezar el combate y al matarlo responde desde memoria. | — |

### ¿Compensan los sectores?

Sí, para el mundo: el coste de cada host depende de los jugadores de su sector, no del total. En un único punto caliente solo ayudan hasta el alcance de interacción. A partir de ahí las herramientas son la replicación con presupuesto, una frecuencia de red menor, la dilatación del tiempo y un host más potente para ese sector.

Medido: un asedio de 600 jugadores en 64×64 casillas se reparte en 15 sectores. El más cargado (55 jugadores) necesita ~8 ms por tick y ~1,7 MB/s de subida (JSON, 20 Hz). Detalles: `docs/es/guide/sectors.md`.

### Lo que sigue abierto tras esta pasada

Lo mismo que antes, y además:
- El mensaje de traspaso en sí (estado + entradas pendientes) es una receta documentada, no un protocolo empaquetado.
- En la prueba los paquetes de replicación van en JSON; un códec binario reduciría la subida unas 2–3 veces.

## Cuarta pasada: todo lo que seguía abierto

Cada punto se ha construido, probado y documentado en inglés y español, y se ha comprobado en los dos hubs cuando aplica.

| # | Estaba abierto | Ahora |
|---|---|---|
| 38 | Los ejemplos de la documentación podían desalinearse del código | `npm run docs:check` compila más de 320 fragmentos TypeScript contra los paquetes y revisa los de PHP, en la integración continua. Encontró 3 fallos reales: el SDK no aceptaba `localStorage`, `load()` no tenía tipos y la guía de auth usaba una variable antes de declararla. Todos corregidos. |
| 39 | Los paquetes de replicación iban en JSON | `DeltaCodec`: binario sin estado, con los campos del esquema como varints y los números cuantizados. Ocupa 3,5× menos que JSON y 2,7× menos que MessagePack en los paquetes del asedio. Probado con 5000 entradas hostiles. |
| 40 | El traspaso de sector era solo una receta | `SectorHandoff`: liberar, adoptar, confirmar, reintentos, números de secuencia y `abandon` cuando cae un tribunal. En una red que pierde el 30 % de los paquetes y duplica el 20 % (30 semillas), nunca hay dos hosts simulando la misma entidad y su estado sobrevive a cada salto. |
| 41 | Los baneos llegaban a los edges al caducar el ticket (≤ 15 min) | Lista de revocaciones firmada con el secreto compartido; los edges la descargan cada 10 s (Node y PHP). En la conformidad, un ticket baneado falla en el edge al momento. |
| 42 | El spam de amistad solo tenía límite de frecuencia | ≤ 100 solicitudes enviadas pendientes, ≤ 500 recibidas, ≤ 1000 amigos. Para el jugador bloqueado, un bloqueo parece una cuenta que no existe. |
| 43 | La señalización esperaba a la siguiente consulta | Espera larga (long-poll; en Node por defecto, en PHP hay que activarla). En la prueba de carga, 100 jugadores repartidos en 4 procesos se conectaron por WebRTC en 1,7 s. |
| 44 | El hub de Node lo perdía todo al reiniciar | `hub.snapshot()` y `createHub({ restore })`, con guardado atómico en `dev-hub.ts`. Sesiones, posesiones y libro de cuentas sobreviven exactamente. |
| 45 | El libro de cuentas crecía para siempre | Archivo (PHP `bin/archive.php`, Node `hub.archive()`): NDJSON comprimido y raíz Merkle. Los ids se conservan, así que nada se abona dos veces. PHP y TypeScript dan la misma raíz (comprobado). |
| 46 | Sin validación de App Store / Google Play | Apple: JWS, cadena x5c hasta la Apple Root CA G3 fijada, OIDs de Apple y ES256. Google: Play Developer API con cuenta de servicio, y confirmación de la compra. Cada compra se canjea una sola vez y solo para la cuenta que indica. Se gestionan los avisos de reembolso de Apple. Al preparar la cadena de prueba apareció una codificación de OID errónea, corregida antes de publicar. |
| 47 | Una auditoría no podía demostrar que se había repetido la partida | Exámenes a ciegas (al auditor no se le envía el hash declarado) y compromiso y revelación para las respuestas que van por gossip. |
| 48 | Al núcleo nativo le faltaban las piezas nuevas | `DeltaCodec` y propiedad de sectores en Rust, en la ABI de C y en C#. Los bytes son idénticos a TypeScript (vectores). |
| 49 | Sin prueba de carga con procesos reales | `npm run load`: procesos del sistema separados, HTTP y WebRTC reales. 400 jugadores conectados en 6,6 s, 286 000 paquetes entregados (100 %), 20 116 recibos en 15 s, 0 errores, todo con 2 núcleos de CPU. |
| 50 | Sin material para una auditoría independiente | `docs/es/guide/threat-model.md`, `AUDIT-SCOPE.md` y `SECURITY.md` actualizado. |

### Sigue abierto

- **Auditoría de seguridad independiente.** El material está listo; la auditoría en sí necesita un equipo externo.
- **Prueba con varias máquinas, dispositivos y redes reales.** El script ya lo permite (`--offset`); hacen falta las máquinas.
- **Reembolsos de Google.** Todavía no se descargan solos; consulta la API de compras anuladas. Los de Apple llegan por notificación.
- **OCSP de Apple.** No se consulta en línea.
- **Versiones nativas del ECS, las reglas y la red de jugadores.** Forman parte del plan del README.

## Quinta pasada: coherencia entre los dos hubs y preparación para producción

Herramienta nueva: `packages/hub/test/differential.test.ts`. Envía las mismas operaciones aleatorias al hub de Node y al de PHP y compara cada respuesta (normalizando ids y horas). Los valores incluyen casos límite: cantidades negativas, decimales y enormes, uids reservados, tipos inválidos, derechos por encima del tope, etc. Se ejecuta en la integración continua.

| # | Encontrado | Corrección |
|---|---|---|
| 51 | Versión de guardado negativa: Node respondía `bad_request` y PHP `conflict` | PHP la valida antes (`bad_request`) |
| 52 | La lista de amigos salía en distinto orden | Los dos ordenan por id de cuenta |
| 53 | Se aceptaba un intercambio de nada por nada | Rechazado en los dos (`bad_request`) |
| 54 | Id de nodo mal formado: Node `400`, PHP `404` | Los dos `404` |
| 55 | Node medía el tamaño de la petición en caracteres y PHP en bytes; Node no limitaba el tamaño del guardado | Los dos miden bytes; guardados ≤ 64 KiB en los dos |
| 56 | **SDK:** una segunda cuenta en el mismo dispositivo heredaba el registro sin conexión y las semillas de botín del jugador anterior | Registros y semillas por cuenta; lo jugado antes de iniciar sesión pasa a la primera cuenta que entra |
| 57 | **SDK:** una segunda cuenta no podía iniciar sesión en el mismo dispositivo (la clave ya estaba registrada a la primera, 409) | Una clave de dispositivo por cuenta |
| 58 | PHP hacía llamadas salientes de dos formas (cURL para Stripe y streams para lo demás), y los streams suelen estar desactivados en hostings compartidos | Un único cliente HTTP (cURL, con streams como alternativa); el instalador lo comprueba |
| 59 | Las distribuciones de sectores publicadas no validaban las zonas fijadas | Validadas |
| 60 | La documentación pedía PHP 8.4+ y el hub acepta 8.3 | Alineado; lista de comprobación de producción ampliada |
| 61 | Una prueba del VRF pasaba más o menos 1 de cada 16 veces sin comprobar nada: su «corrupción» a veces dejaba la prueba igual | Ahora cambia un bit seguro; toda la suite pasa 4 veces seguidas |

**Resultado:** rutas, códigos de error y opciones coinciden entre los dos hubs. En PostgreSQL, 1800 operaciones aleatorias dieron respuestas idénticas; en MariaDB y SQLite, 1200 en cada una. Pasan la conformidad, las baterías de ataques, los vectores nativos, los ejemplos de la documentación y la prueba de carga.

No hay hub en Rust. El crate de Rust es el núcleo nativo para motores y coincide byte a byte con los paquetes TypeScript (vectores).

## Sexta pasada: preguntas desde siete ángulos

Método: una lista de 20 preguntas desde siete ángulos (uso como desarrollador, entrada hostil, concurrencia, tiempo, ciclo de vida, coherencia, tiempo real), en [docs/es/guide/qa-questions.md](docs/es/guide/qa-questions.md). Cada pregunta se convirtió en una prueba; cada fallo encontrado se convirtió en un test que se queda. Baterías nuevas: `concurrency.test.ts` (tormentas de 20 peticiones a la vez), `lifecycle.test.ts`, `paths.test.ts` (parámetros de ruta y consulta hostiles), `php-canonical.test.ts` (~62 000 valores aleatorios con hash en TypeScript y PHP), `scripts/check-packages.mjs` (instala los paquetes empaquetados en un proyecto nuevo y genera un bundle de navegador). Todo se ejecuta en CI.

| # | Encontrado | Arreglo |
|---|---|---|
| 62 | El bundle de navegador fallaba: el cliente del hub arrastraba `node:crypto` por las comprobaciones de compras integradas | IAP reescrito sobre WebCrypto; la comprobación de paquetes genera un bundle de navegador en CI |
| 63 | PHP escribía algunos números de otra forma en el JSON canónico (`1.0e-7` frente a `1e-7`) y las firmas no coincidían | PHP formatea los números exactamente igual que JavaScript; 62 000 valores aleatorios comparados |
| 64 | Las claves `__proto__`, el anidamiento muy profundo (500 en Node) y las claves que empiezan por NUL se trataban de forma distinta | Los dos hubs las rechazan con `bad_request` |
| 65 | PHP bajo carga: dos solicitudes de amistad cruzadas podían dejar un vínculo a medias; una partida duplicada, un interbloqueo o una carrera perdida respondían 500; una carrera hacía fallar un lote entero de recibos | Bloqueos de filas en orden fijo, reintentos automáticos de interbloqueos y carreras perdidas, `conflict` (409) si se agotan los reintentos |
| 66 | No había forma de cerrar sesión en todos los dispositivos ni de cambiar la contraseña | `POST /v1/auth/logout-all` y `POST /v1/auth/password` en los dos hubs, el cliente y el SDK |
| 67 | Los dos hubs aceptaban direcciones de correo distintas | Una regla, idéntica en ambos |
| 68 | **Replicator:** en un canal no fiable, un paquete perdido perdía ese cambio para siempre | Modo `acks: true`: los paquetes llevan todos los cambios sin confirmar; probado con un 40 % de pérdida, duplicados, desorden y confirmaciones perdidas |
| 69 | Las listas de intercambios salían en órdenes distintos | Ordenadas por caducidad y después por id |
| 70 | **Mesh:** con un 20 % de pérdida, un nodo con pocos vecinos podía perderse un mensaje de gossip; los mensajes mal formados de un par no se comprobaban | Reparación del gossip (`ihave`/`iwant`): todos los nodos reciben cada mensaje con un 30 % de pérdida; los mensajes mal formados se descartan y cuentan como falta |
| 71 | Parámetros de ruta: el UTF-8 no válido respondía 500 en los dos hubs; PHP convertía `+` en espacio; Node aceptaba ids que PHP rechazaba | Mismos patrones en los dos, decodificados igual; una codificación no válida es `bad_request` |
| 72 | Los números de la consulta se leían distinto (`limit=0`, `12abc`, `2.5`) y la longitud de los textos solo se limitaba en PHP | Una regla en los dos: solo enteros, mismos límites |
| 73 | **SDK:** `rebuild()` podía quedarse en bucle si un hub devolvía un cursor que no avanzaba | Se detiene cuando el cursor no se mueve |
| 74 | Un certificado truncado en un recibo de Apple provocaba un error interno | Se rechaza como recibo no válido |

**Resultado:** la suite completa (201 tests), la conformidad PHP, las tormentas, el ciclo de vida, los parámetros hostiles y el test diferencial pasan en SQLite, MariaDB y PostgreSQL sin errores en los registros de los hubs. Pasan los vectores nativos, los ejemplos de la documentación, la compilación de la documentación y la comprobación de paquetes.

## Séptima pasada: límites, decodificadores y las últimas diferencias entre hubs

Ángulo nuevo: límites y recursos (preguntas 21–23). Comprobaciones nuevas: fuzzing diferencial del códec binario (30 000 paquetes válidos, alterados y aleatorios decodificados por TypeScript y Rust, en `native/test.sh`), paquetes hostiles en los dos lenguajes, framing en tiempo lineal, la ventana del rollback, las claves del límite de ritmo comparadas con PHP, una prueba de actualización de instalaciones PHP (en CI con las tres bases de datos), y `paths.test.ts` ampliado a tamaños de cuerpo en 38 rutas y a los datos de registro.

| # | Encontrado | Arreglo |
|---|---|---|
| 75 | **DeltaCodec:** un par podía enviar NaN o Infinito, que rompen cualquier comparación en el estado del juego | Se rechazan al decodificar y al codificar, en TypeScript y Rust |
| 76 | Un campo llamado `__proto__` desaparecía sin aviso en TypeScript y se conservaba en Rust | Se rechaza en los dos |
| 77 | Ticks e ids por encima de 2^53 perdían precisión; en Rust una clave de campo preparada podía provocar un pánico (que aborta a través de la ABI de C), y las longitudes podían desbordarse en plataformas de 32 bits (WebAssembly) | Se rechazan; aritmética comprobada. Los dos decodificadores rechazan ahora exactamente los mismos paquetes |
| 78 | Un valor `f32` grande se codificaba como Infinito y nadie podía decodificar el paquete | Se rechaza al codificar |
| 79 | **ReplicaStore:** un paquete JSON mal formado con un tick NaN desactivaba para siempre la protección contra paquetes viejos; una clave `__proto__` cambiaba el prototipo de una entidad | Se comprueban los paquetes; uno malo lanza un error y no cambia nada |
| 80 | **Framing:** un fotograma de 64 KiB enviado byte a byte costaba ~340 ms de CPU (copias cuadráticas) | Lineal |
| 81 | **Rollback:** un par podía hacer que una sesión guardara entradas para cualquier tick futuro (memoria) | Solo se guardan los ticks en los que puede estar un par real; si no, `addRemoteInput` devuelve `false` |
| 82 | El límite de ritmo contaba cada dirección IPv6: cualquiera podía ir cambiando de dirección dentro de su /64. La limpieza de Node podía recorrer 100 000 entradas en cada petición sin reducirse nunca | Límite por bloque IPv6 /64 en los dos hubs (la misma función, comparada con PHP); se eliminan los cubos inactivos |
| 83 | Estado que crecía sin límite: salas y bandejas vacías (Node), avisos de administración y ramas sin conexión (los dos), filas del límite de ritmo (PHP), claves del freno de login (los dos) | Todo acotado, con las mismas cifras en los dos hubs |
| 84 | PHP: equivocarse con la contraseña actual bloqueaba un minuto fijo; el login y el hub de Node duplican el bloqueo cada vez | La misma regla en todas partes |
| 85 | Los límites de cuerpo no coincidían: PHP leía 256 KiB pero permitía 512, permitía 512 KiB en todas las rutas JSON (Node 64 KiB), y Node no limitaba los webhooks | 512 KiB por petición, 64 KiB en rutas JSON, 80 KiB en partidas guardadas y compras, en los dos |
| 86 | Contraseñas: un carácter NUL hacía fallar el registro en PHP (500); las contraseñas largas con emoji recibían errores distintos; Node contaba unidades UTF-16 y PHP caracteres | Las mismas reglas en los dos (caracteres para el mínimo, bytes para el máximo, NUL rechazado) |
| 87 | PHP caducaba como mucho 100 ofertas de intercambio por petición, así que una oferta caducada aún se podía aceptar | Por lotes, y los dos hubs comprueban la caducidad al usar una oferta |
| 88 | Las actualizaciones de PHP solo creaban las tablas que faltaban | También añaden las columnas que faltan; prueba de actualización en CI |
| 89 | **Documentación:** 13 códigos de error sin documentar, `unavailable` no estaba en `HubErrorCode`, la descripción de `ipOf` era incorrecta y faltaban cinco opciones en el README de PHP | Documentado; tabla nueva con todas las opciones de los dos hubs |

**Resultado:** la suite completa (207 tests), la conformidad PHP, las tormentas, el ciclo de vida, los parámetros hostiles y el test diferencial pasan en SQLite, MariaDB y PostgreSQL sin errores en los registros de los hubs. Pasan los tests nativos (con el fuzzing), los ejemplos de la documentación, la compilación de la documentación, la comprobación de paquetes y la prueba de carga (replicación del asedio: 7,8 ms por tick).

## Octava pasada: un juego real, de principio a fin

Método: `examples/raid` juega un combate contra un jefe hasta el final en un entorno realista (tiempo virtual): seis jugadores desde fibra hasta otro continente con jitter, pérdidas, duplicados y un corte de 4,5 s; un host elegido por la latencia medida; una reserva en caliente; tres jueces del operador que repiten cada tick; y el botín a través del hub. Escenarios en CI (`packages/mesh/test/raid.test.ts`): sin incidentes, jugadores lentos mezclados con rápidos, una caída del host con el jugador volviendo, un cliente tramposo, y la misma banda contra el hub PHP (comprobado en SQLite, MariaDB y PostgreSQL).

| # | Encontrado | Arreglo |
|---|---|---|
| 90 | Tras una reconexión o un cambio de host, un jugador seguía viendo entidades que habían desaparecido entretanto: un reenvío completo solo crea, nunca quita lo que el cliente aún tiene | `ReplicaStore.reset(fromTick)` |
| 91 | Carrera: el estado de la sesión nueva podía llegar antes del reset del cliente y no volver a enviarse nunca; en la banda, los dos sanadores acabaron sin ver a nadie y murieron todos | `Replicator.welcome()` / `ready()`: entre los dos no se envía nada, y un `ready` tardío de una sesión anterior se ignora |
| 92 | Tras un cambio de host, los jueces que habían recibido más frames que el nuevo host divergían de él | Documentado y hecho en el ejemplo: cada seguidor restaura su snapshot en el tick del nuevo host |
| 93 | Un cliente que solo contaba los paquetes de estado como señal de vida pedía reconectar sin fin mientras esperaba su reenvío completo | Documentado: cualquier mensaje del host cuenta |
| 94 | No había botín de grupo: cada juego tenía que programar el botín personal, compartido y mixto, y quién se lleva qué | `distributeLoot` y `lootGrants`: personal, compartido o las dos cosas; al azar, según contribución, por turnos, necesidad/codicia, líder o para quien lo recoja primero; botes repartidos; contribución mínima; uids deterministas para no entregar nada dos veces |
| 95 | No había ayuda para elegir host por latencia (solo pesos de sorteo) | `rankHosts()`: por la mediana del RTT que midieron los demás |

**Latencia:** pulsar → verlo es el viaje de ida y vuelta al host más la espera hasta el siguiente tick más el jitter, en todas las conexiones, y no cambia cuando entran jugadores lentos o con pérdidas (tabla en la [guía de la red](docs/es/guide/mesh-network.md)). Un cliente tramposo (20 pulsaciones por tick, números de secuencia absurdos, curas apuntadas al jefe) no actúa más rápido de lo que permiten las reglas ni cambia la latencia de nadie.

**Resultado:** victoria con y sin caída del host, 0 divergencias entre host, reserva y jueces, 0 entidades fantasma, cada premio en el hub exactamente una vez (Node, y PHP en tres bases de datos). Suite completa: 219 tests.

## Novena pasada: miles de jugadores en un mismo sitio, revisado captura a captura

Método: `examples/worldboss` enfrenta a 2.000 jugadores simulados, con seis tipos de conexión, contra un jefe de mundo. Usa sectores elásticos con hosts jugadores, nodos del operador para la zona caliente y un único dueño del jefe. Genera capturas (SVG/PNG) de la realidad junto a lo que ven jugadores concretos, y esas capturas se revisaron a ojo. En CI corre una versión con 150 jugadores (`packages/mesh/test/worldboss.test.ts`).

| # | Encontrado | Arreglo |
|---|---|---|
| 96 | **Replicator:** al empezar una sesión, el host podía construir un paquete con un tick anterior al reset del cliente. El cliente lo ignoraba, y su confirmación del tick anterior lo daba por recibido. Esas entidades no se volvían a enviar nunca: en las capturas, había jugadores que no veían a su propio héroe y se quedaban quietos todo el combate | `welcome()`/`ready()` guardan el primer tick de la sesión; no se construye ni se confirma nada anterior |
| 97 | Tras reaparecer lejos, un jugador dejaba de escuchar al sector dueño de su héroe y lo perdía | El nuevo dueño se lo comunica al jugador (en el ejemplo; documentado) |
| 98 | El daño se deduplicaba por id de sector, pero los ids vuelven tras una fusión, así que el daño de un host nuevo podía descartarse como repetido | Se deduplica por encarnación del host; la vida perdida por el jefe coincide ahora exactamente con el daño hecho |
| 99 | El dueño del jefe recibía un mensaje por jugador y tick (2.000 por tick) | Los hosts de sector reenvían el estado del jefe y suman el daño de sus jugadores: unos 5 mensajes por tick |
| 100 | El sector del jefe tiene cientos de jugadores: ninguna conexión doméstica puede alojarlo | La zona caliente la alojan nodos del operador; el resto, los jugadores |
| 101 | Un jugador que escucha a varios hosts recibía el presupuesto entero de cada uno, y las multitudes densas cambiaban sin parar (cada recién llegado es un envío completo) | `Replicator.build(…, maxUpdates)`: un presupuesto por cliente, repartido según lo que muestra cada host; primero los más cercanos, con histéresis |
| 102 | Rendimiento: `Replicator.ack` recorría todas las entidades conocidas, la diferencia creaba conjuntos para cada entidad en cada paquete, y `AOIGrid` construía textos en cada consulta | Confirmaciones indexadas, diferencias sin crear objetos, claves de celda numéricas |
| 104 | Las apariciones no respetaban el presupuesto: una multitud que entraba en vista llegaba de golpe (624 kbit/s por jugador con 2.000) | Las apariciones comparten el presupuesto, primero las más cercanas: 150–185 kbit/s con 300–600 jugadores |
| 105 | Repetir la misma banda contra una base de datos PHP dejaba sin nada al segundo grupo: el id del botín (jefe + tick de la muerte) se repetía y el hub rechazaba los objetos como ya entregados | Los ids del botín incluyen la instancia del jefe; la receta lo indica |
| 103 | La estima por velocidad empeoraba las posiciones con presupuesto: un héroe que se para sigue «moviéndose» hasta que llega su actualización | No se usa. `ReplicaStore.changedAt` queda disponible para quien la quiera |

**Resultado con 2.000 jugadores:** victoria, 0 errores de propiedad en unos 12.000 cruces de frontera, cada golpe contado una vez, 16 de 16 cofres recogidos y todos los premios en el hub. La latencia por conexión es la misma que con 6 jugadores. Las capturas muestran el héroe de cada jugador donde está de verdad, la multitud con la misma forma que la realidad, los cofres en el suelo en el mismo sitio para todos justo después de la muerte del jefe, y desaparecidos para todos al recogerlos.

## Décima pasada: que no se filtre nada y que nada se cuelgue

Ángulos: qué puede saber un jugador de otro (cada lectura de los dos hubs, los registros, el flujo de replicación, las direcciones IP), cuánto congela el juego una caída, y la caída de un host de sector en el jefe de mundo. Tests nuevos: `privacy.test.ts` (los dos hubs, en CI), WebRTC solo por relé, relevo de traspasos, y caídas en `raid.test.ts` y `worldboss.test.ts`.

| # | Encontrado | Arreglo |
|---|---|---|
| 106 | Cualquier jugador podía ver los saldos y membresías de cualquiera (`GET /v1/assets?account=`), lo que revela lo que gasta con dinero real | Por defecto los demás solo ven los objetos (`publicHoldings`: `'items'`, `'all'` o `'none'`); lo tuyo lo ves siempre entero |
| 107 | Cualquier jugador podía leer el libro de cuentas de cualquiera: todo lo que ganó y compró | Solo tu cuenta y tus claves, y los jueces y auditores (los tribunales reconstruyen el estado con él); `publicLedger` lo abre |
| 108 | La documentación decía que un servidor TURN oculta la IP de los jugadores, y no es así: el navegador sigue enviando sus direcciones local y pública como candidatos, y un candidato de relé lleva la dirección pública como «dirección relacionada» | `privacy: 'relay'` en `RtcPeer`/`PeerLinks`: conexiones solo por relé, solo se envían candidatos de relé con la dirección relacionada en blanco, y se ignoran los candidatos directos del otro lado |
| 109 | PHP registraba los errores de la base de datos tal cual, con los valores que citan (correos, tokens) | Los valores se borran en el registro; se guardan clase, archivo y línea |
| 110 | Un host que aún no conocía la posición de un jugador le enviaba héroes de cualquier sitio (hasta 23 casillas: un truco de mapa) | La posición viaja con la suscripción; hasta entonces solo se envía el héroe propio. Probado: no llega nada fuera del área de interés |
| 111 | Una caída congelaba el combate unos 3 s | Latido en cada tick y relevo a los 500 ms: un parón de unos 0,5 s (1 s para un jugador de otro continente), sin perder ninguna acción confirmada |
| 112 | Un host de sector que caía durante un traspaso podía dejar un héroe con dos dueños o sin ninguno | `SectorHandoff.save()`/`load()`: la reserva retoma los traspasos con los mismos números de secuencia |
| 113 | Tras un relevo, los jugadores descartaban el flujo caído y sus héroes desaparecían hasta que el nuevo se llenaba | La reserva da la bienvenida a los espectadores; los jugadores siguen mostrando los héroes congelados hasta que el nuevo flujo los tiene, y le dan presupuesto en proporción a lo que mostraba el anterior |

**Resultado:** ningún campo privado visto por otro jugador en Node ni en PHP (SQLite, MariaDB, PostgreSQL); en el jefe de mundo caen dos hosts a media vida (126 héroes) y el combate termina sin héroes perdidos ni duplicados, con el daño exacto y todos los cofres y premios en el hub; los jugadores del sector caído notan un parón de unos 0,6–0,9 s.

## Undécima pasada: un hosting de 5 € y las direcciones de los jugadores sin coste

Ángulos: cuánto cuesta el hub por jugador (el objetivo es un juego con miles de jugadores cuyo hub funcione en un hosting compartido de 5 € o en una Raspberry Pi), qué le pasa a un jugador que se queda inactivo, y cómo proteger las IP de los hosts sin pagar relés. Medido: el hub PHP con SQLite limitado a un núcleo de CPU. Tests nuevos: `presence.test.ts` (reloj inyectado), atribución del atacante en la suite de conformidad (los dos hubs), `FloodWatch`.

| # | Encontrado | Arreglo |
|---|---|---|
| 114 | Un jugador se anunciaba una vez y después solo consultaba; la presencia duraba 60 s, así que tras un minuto inactivo nadie podía conectarse a él (`signal/send` respondía `not_found`) | Consultar mantiene presente al jugador (se renueva como mucho cada 30 s), en los dos hubs |
| 115 | Los dos hubs devolvían los pares de la sala en órdenes opuestos (Node los más antiguos primero, PHP los más nuevos) | Los dos devuelven primero los más activos: son los que antes responden a un recién llegado |
| 116 | Los jugadores inactivos consultaban cada 10 s: 6 peticiones por minuto cada uno, demasiadas para un hosting barato | 25 s por defecto (2,4 por minuto), 5 s para los anfitriones de bienvenida (`greeter: true`: hosts de sector y reservas), así que los recién llegados siguen conectando en segundos |
| 117 | Nada le decía al operador quién inundaba a los hosts | `POST /v1/signal/attacked`: el hub guarda quién señalizó a quién durante 10 minutos (sin direcciones) y marca la cuenta que señalizó a tres hosts denunciados como atacados por tres cuentas con reputación (las cuentas nuevas no pueden incriminar a nadie) |
| 118 | Un host inundado seguía de host hasta caer | `FloodWatch`: salta cuando la mayoría de los pares pierden la mitad de sus paquetes dos segundos seguidos (un solo par con mala wifi nunca lo dispara), y el host cede el puesto a su reserva |

**Resultado:** el hub PHP con SQLite en un núcleo responde unas 614 consultas inactivas/s y 295 guardados/s. 2.000 jugadores en 40 sectores necesitan unas 110 peticiones por segundo, una cuarta parte de ese núcleo, así que caben en un hosting de 5 €; una Raspberry Pi debería quedar en el mismo orden (no medido). Docs: [Hub › En un hosting de 5 €](docs/es/guide/hub.md), [Seguridad › Las IP de los jugadores sin coste](docs/es/guide/security.md).

## Duodécima pasada: salas con amigos y jugadores a los dos lados de una frontera

Ángulos: qué va en la librería y qué debe construir el desarrollador del juego (la librería gana las invitaciones a sala; la interfaz, el emparejamiento y las reglas quedan en el juego), si dos jugadores cercanos se ven siempre cuando entre ellos pasa una frontera de sector, y si el estado añadido en la undécima pasada puede crecer sin fin. Nuevo: una métrica `near` en el jefe de mundo (cada héroe a menos de 6 casillas de un jugador de la muestra, comparado con lo que ese jugador ve), comprobada en CI, e invitaciones en la suite de conformidad (los dos hubs).

| # | Encontrado | Arreglo |
|---|---|---|
| 119 | Cada host elegía qué héroes enviar a un jugador con una cuenta ligada a la parte del presupuesto de ese host. Un flujo vecino pequeño recibía un círculo diminuto, así que el jugador veía héroes lejanos de su propio sector y no veía a los cercanos del otro lado de la frontera: faltaba el 10 % de los héroes a menos de 6 casillas con 400 jugadores, el 15 % entre sectores | El jugador elige un único radio de visión y lo envía a todos los hosts que escucha (más pequeño en una multitud densa, contando cada héroe una vez). Ahora falta el 0,75 % con 400 jugadores y el 1,4 % con 150, por un sector que se acaba de dividir, durante un momento |
| 120 | Router de Node: una ruta cuyo nombre de parámetro no tenía patrón (`:from`) no encajaba con nada sin avisar, así que `DELETE /v1/invites/…` respondía `not_found` | El hub se niega a arrancar con un parámetro de ruta desconocido |
| 121 | El registro de quién señalizó a quién (atribución del atacante) solo se limpiaba cuando un host denunciaba un ataque, así que crecía sin fin en un servidor tranquilo, en los dos hubs | Se limpia con el resto del estado de señalización (Node cada minuto, PHP en el 1 % de las señales) |

**Resultado:** los jugadores a menos de 6 casillas se ven el 99 % del tiempo a cualquier lado de una frontera, con el mismo ancho de banda (unos 160 kbit/s con 400 jugadores). Las invitaciones a sala funcionan igual en los dos hubs: solo entre amigos, una por amigo, 10 minutos, y un bloqueo las oculta al momento. Receta nueva: [Salas con amigos](docs/es/recipes/rooms.md).

## Decimotercera pasada: capturas de antes, durante y después

Ángulo: mirar los momentos como los ven los jugadores, no solo como números. `examples/worldboss/moments.ts` ejecuta el combate una vez, encuentra momentos (dos jugadores que caminan el uno hacia el otro cruzando una frontera de sector; una muerte y su reaparición) y los repite, de forma determinista, con capturas 1 s antes, durante y después. Los dos momentos están en la documentación.

| # | Encontrado | Arreglo |
|---|---|---|
| 122 | Las capturas justo después de recortar los sectores (de 4 a 13) mostraban a un jugador sin 37 de los héroes que tenía alrededor durante unos 1,2 s. Dos causas: un sector retirado entregaba todos sus héroes antes de que sus jugadores se hubieran suscrito a los sectores nuevos, y el flujo de un sector nuevo recibía el presupuesto mínimo porque aún estaba vacío | Cada jugador reparte su presupuesto según dónde están los héroes que ve, no según lo que cada flujo ya envió, y un sector retirado sigue enviando 1 s los héroes que entregó (congelados); la copia del host nuevo gana en cuanto llega. Héroes a menos de 6 casillas que faltaban: del 1,4 % al 0,02 % con 150 jugadores, del 0,75 % al 0,6 % con 400 |
| 123 | Las capturas se generaban con fondo transparente, así que los títulos no se leían fuera de un visor oscuro | La captura lleva su propio fondo |

**Comprobado en las capturas, y correcto:** los dos jugadores se ven antes, durante y después de cruzar; todos ven los mismos ataques de área y cofres; un jugador que reaparece lejos de todos solo ve al jefe y sus ataques (no le llega nada fuera de su zona de interés) hasta que vuelve a entrar. Medido también: el héroe propio se muestra de media a unas 0,16 casillas de la verdad (la copia del host, con un viaje de ida y vuelta de retraso); un juego real lo predice con `Reconciler`.

## Decimocuarta pasada: un pequeño juego de grupo y «¿qué pasa si un jugador se va?»

Ángulo: en lugar del gran combate, un juego diminuto de 4 jugadores hecho para la pregunta (`examples/party`: moverse y coger tu moneda, con `Netplay`, latencia y pérdidas), con todas las pantallas dibujadas una al lado de otra antes, durante y después. Preguntas: ¿y si un jugador se va para siempre? ¿Y si su conexión se corta un momento y vuelve? ¿Y si un jugador intenta expulsar a otro?

| # | Encontrado | Arreglo |
|---|---|---|
| 124 | Un jugador que se iba (cuelgue, pestaña cerrada) congelaba la partida para todos, para siempre: cada pantalla espera sus entradas | `Netplay` expulsa a un jugador tras `dropAfter` fotogramas sin noticias (180 por defecto, 3 s a 60 Hz): los demás votan, se ponen de acuerdo en el tick en que se fue (la última entrada más baja que tiene cualquiera de ellos, + 1) y siguen con él quieto; `onDrop(jugador, tick)` avisa al juego. `RollbackSession.retire(jugador, tick)` lleva la cuenta |
| 125 | Tras un corte de 1 s que perdía lo que estaba en camino (una reconexión), la partida se congelaba para siempre: las entradas perdidas nunca se reenviaban, y el jugador no estaba callado, así que nadie lo expulsaba | Un par atascado pide las entradas que faltan (`need`) y su dueño las reenvía de sus últimas 240. Probado con 0,5–2,8 s sin conexión: nadie expulsado y todas las pantallas terminan idénticas |
| 126 | Con las votaciones, un solo par podría haber expulsado a cualquiera al instante | Un voto solo cuenta en una pantalla donde ese jugador lleva callado al menos la mitad de `dropAfter` |

**Visto en las capturas:** con 100 ms de ida, la pantalla de un jugador lejano muestra a los demás unas unidades desplazados durante un momento (predicción), y luego convergen; los tres que se quedan terminan con pantallas idénticas; el jugador expulsado se queda quieto en todas. También ejecutados, y bien: `duel`, `dungeon`, `quick-start`, `mesh`, `whiteboard`, `recipes`.

## Decimoquinta pasada: botín de todo tipo, con un cliente tramposo

Ángulo: los tres tipos de botín que pide un diseñador — individual (cada jugador tira el suyo y solo lo ve él), general (una tirada para el monstruo, lo ven todos) y reservado (solo puede cogerlo quien dio el último golpe) — probados en un juego pequeño con cuatro clientes, uno de ellos modificado para hacer trampas (`examples/loot`), con todas las pantallas dibujadas.

| # | Encontrado | Arreglo |
|---|---|---|
| 127 | No había regla para «solo el último golpe» ni «solo quien más contribuyó», ni forma de dejar el botín en el suelo reservado a alguien | `assign: 'last-hit'` (con `lastHit`) y `'top'`; `onGround: true` deja cada objeto en `result.ground` con su dueño (`owner`), y los personales además privados (`private`) |
| 128 | Ocultar a los demás el botín personal dependía por completo de cada juego | `canSee(drop, jugador)` dice qué se puede enviar a cada cliente, `canPickUp` y `pickUpError` qué acepta la autoridad, y `pickedUp` lo convierte en un premio para `lootGrants` |
| 130 | Las reglas de asignación eran una lista fija: un juego no podía decir «la reliquia es para quien usó la llave» ni «una insignia solo para quien va en equipo» | `assign` acepta también tu propia función determinista (los jugadores con derecho con tus campos y un `rng` con semilla; `undefined` lo deja libre), y `personal` una función que da a cada jugador su propia tabla o ninguna. Una regla que nombra a un jugador sin derecho se rechaza |
| 129 | En la primera versión del ejemplo, la autoridad respondía «reservado» para el objeto privado de otro y «no está en el suelo» para un uid que no existía. Los uid se pueden adivinar, así que un tramposo sabía quién había conseguido una gema | `pickUpError` responde `not_found` en los dos casos. Probado: cada intento de adivinar el uid privado de otro recibe la misma respuesta que un uid que no existe |

**Resultado:** cada pantalla muestra solo sus objetos privados y el cofre reservado al último golpe; ningún objeto privado llegó a nadie más que a su dueño; el tramposo solo se llevó su propio oro (el cofre desde lejos: rechazado; uid adivinados: `not_found`; dos veces: `not_found`). En 2.000 muertes, una probabilidad del 50 % dio botín personal al 50 % de los jugadores y botín compartido en el 50 % de las muertes (±3 %).

## Decimosexta pasada: ampliar sin cambiar la librería

Ángulo: todo lo que un juego necesite y no esté en la librería debe encajar alrededor de ella, nunca dentro. Comprobado: cada paquete declara lo que importa (no falta nada ni sobra nada, y ninguno tiene efectos secundarios); los tipos de recibo propios quedan finales en los dos hubs sin tocar las posesiones; transportes, simulaciones y reglas de botín son interfaces y funciones simples. Preguntas: ¿y si un juego necesita su propio endpoint en el servidor? ¿Y si la simulación de un juego al final no es determinista?

| # | Encontrado | Arreglo |
|---|---|---|
| 131 | El hub de Node no permitía añadir endpoints propios (el de PHP tiene `extra_routes`), así que un juego en Node tenía que envolver el hub y reimplementar la comprobación de sesión | `extraRoutes`: tus manejadores bajo `/v1`, con `ctx.account()` (401/403 como en todo el hub), `ctx.params`, `ctx.body()` (con los límites del hub) y `ctx.fail()` |
| 132 | El hub PHP ponía `extra_routes` en medio de sus propias rutas, así que un endpoint del juego podía tapar `/ledger`, `/receipts/batch` o las rutas edge | Tus endpoints van después de todos los del hub, en los dos hubs; probado que uno no puede sustituir `/me` |
| 133 | Una simulación no determinista (un ajuste local, el reloj, decimales) hacía que las pantallas se separasen sin avisar | `Netplay` compara un hash del estado asentado cada 60 ticks (`checkEvery`) y llama a `onDesync(tick, jugador)`; `RollbackSession.settledState(t)` da ese estado. Probado: silencio cuando todas las pantallas coinciden; cada lado recibe el aviso cuando una simulación se desvía |

## Decimoséptima pasada: un MMORPG a través de las fronteras de sector

Ángulo: un combate a caballo de una frontera, la situación más habitual en un MMORPG por sectores. Un jugador de un host golpea a un monstruo del host vecino (lo ve como fantasma) mientras el monstruo sigue caminando por un tercer sector. También revisado: los bloqueos de mercado, intercambios y casas (un objeto en depósito, colocado o amueblado no se puede vender) y los uid del botín, ya cubiertos por la suite de conformidad.

| # | Encontrado | Arreglo |
|---|---|---|
| 134 | Nada en la librería llevaba una acción hasta el host dueño de su objetivo. Cada juego tenía que escribirlo, y las versiones fáciles pierden golpes (un paquete perdido, o el monstruo cambió de manos por el camino) o los aplican dos veces (un reintento que sigue al monstruo hasta su nuevo dueño) | `RemoteActions` (`@mesh2play/world`): reintenta hasta tener respuesta, reenvía a quien se entregó el objetivo, aplica cada acción una vez en el dueño, y la memoria de acciones aplicadas viaja con la entidad en su traspaso (`carry`/`adopt`). Probado con un monstruo que recorre tres sectores, recibe un golpe cada 2 ticks, con el 30 % de paquetes perdidos y el 20 % duplicados: cada golpe se aplica exactamente una vez en menos de 3 s. Sin el reenvío se perdía la mitad de los golpes; sin la memoria, se aplicaron 362 golpes de 150 enviados |
| 136 | `Netplay` detectaba una desincronización (pasada 16) pero las pantallas seguían separadas | Se arreglan solas: cuando están los hashes de todos los jugadores de una comprobación, el grupo más grande de estados iguales tiene razón (empate: el id de jugador más bajo); una pantalla fuera de él le pide su estado y sigue desde ahí con las entradas que ya tiene (`RollbackSession.resync`, `history`). Probado: la pantalla separada se resincroniza y todas terminan idénticas; sin la resincronización la prueba falla |
| 135 | En la primera versión de `RemoteActions`, un host podía enviar una acción haciéndose pasar por otro host | El primer salto tiene que venir de su origen, y el uid de la acción tiene que ser del propio origen |

## Decimoctava pasada: lo que necesita cualquier juego online (emparejamiento y chat)

Ángulo: comparar la librería con lo que necesitan WoW, Diablo, Mir3, GTA Online, Skyrim cooperativo o Minecraft, y con los backends de juegos (Nakama, Epic Online Services) y las librerías P2P (Trystero, PeerJS). Falta para «cualquier juego online»: emparejamiento, chat, grupos, un mundo compartido persistente, ayudas para 3D/vóxeles y voz. Esta pasada añade los dos primeros; los demás vienen después.

| # | Encontrado | Arreglo |
|---|---|---|
| 137 | No había emparejamiento: solo salas e invitaciones | `POST`/`GET`/`DELETE /v1/match` en los dos hubs (`findMatch`, `matchStatus`, `cancelMatch`): un ticket por cuenta, misma cola y tamaño, cerca en habilidad con una ventana que crece mientras se espera, respetando bloqueos; los tickets sin consultar en 30 s salen de la cola |
| 138 | En la primera versión solo se probaba el ticket más antiguo: un jugador al que nadie se acercaba retenía a todos los que iban detrás | Se prueban todos los tickets en espera, del más antiguo al más nuevo, y se forman tantas partidas como se pueda. Conformidad: dos jugadores coinciden pasando por delante de uno «solitario» |
| 139 | En la primera versión de la comprobación de conformidad, dos jugadores que entraban en la cola en el mismo milisegundo hacían que la prueba supusiera un orden que los hubs no prometen | La comprobación verifica lo prometido: una pareja bloqueada nunca coincide, y uno de los dos coincide con el tercer jugador |
| 140 | No había chat | `Chat` (`@mesh2play/mesh`): decir en un canal, susurrar a un jugador, silenciar; cada receptor descarta las líneas demasiado largas, las inundaciones (5 y después 20 por minuto), los caracteres de control y de dirección (sin líneas falsas de «SISTEMA:» ni texto al revés), los remitentes bloqueados y lo que rechace el filtro del juego. El remitente es el de la conexión, nunca el del mensaje |

**Resultado:** el emparejamiento pasa las mismas comprobaciones de conformidad en Node y en PHP (SQLite, MariaDB, PostgreSQL); en PHP, un ticket que dos peticiones intentan emparejar a la vez se empareja una sola vez (la segunda reintenta). Recetas nuevas: Emparejamiento y Chat.

## Decimonovena pasada: grupos, mensajes, un mundo que se queda, bloques y voz

Ángulo: el resto de lo que necesita cualquier juego online (pasada 18), construido con las mismas reglas: los dos hubs iguales, pruebas de conformidad y de concurrencia en Node y en PHP (SQLite, MariaDB, PostgreSQL), piezas sencillas que el juego combina.

| # | Encontrado | Arreglo |
|---|---|---|
| 141 | No había grupos | `/v1/party` en los dos hubs: un líder, invitaciones (10 min, respetando bloqueos), entrar, salir, expulsar, ceder el liderazgo; el grupo tiene su propia sala y entra en la cola como un solo ticket (`findMatch(…, { party: true })`); cualquier cambio saca su ticket de la cola |
| 142 | No había mensajes para jugadores desconectados ni chat de gremio | `/v1/messages`: a amigos o a tu gremio, limpiados como en `Chat`, 30 por minuto, 200 por buzón durante 30 días; en la exportación de datos, y borrados con la cuenta y con un gremio vacío |
| 143 | Nada guardaba un mundo compartido entre sesiones | `/v1/shared/:space/:key`: valores con versión (sin escrituras perdidas), los espacios `player:<id>` solo los escribe su dueño, el resto solo cuentas con reputación; listados byte a byte en los dos hubs (en PHP las claves se guardan en hexadecimal, así que la ordenación sin mayúsculas de MySQL no puede juntar `A` y `a`) |
| 144 | Nada para mundos de bloques | `VoxelWorld` (trozos de 16³, trozos cambiados, codificación compacta que rechaza trozos mal formados), `chunkKey`, `chunksAround`. `examples/voxels`: un jugador que llega después carga exactamente lo construido; se rechazan las escrituras sin derecho |
| 145 | No había voz | `VoiceChat` (`@mesh2play/net`): audio WebRTC entre jugadores que se han unido entre sí (una llamada a la que nadie se unió se ignora), sin llamadas cruzadas se una quien se una primero, silenciar, `privacy: 'relay'`, `proximityVolume`. Su señalización es la de la conexión de datos, ahora compartida (`Negotiator`) y separada por canal |
| 146 | El cliente codificaba `:` en los segmentos de la ruta (`player%3A…`) y los dos hubs comparan la ruta sin decodificar: todas las llamadas de datos compartidos respondían `not_found` | Los segmentos de la ruta conservan `:` |
| 147 | En MariaDB, 20 jugadores entrando en un grupo con un solo hueco: entraron 3. La transacción leía el grupo antes de bloquearlo, así que contaba los miembros con una foto antigua | El grupo se bloquea antes de leer nada. 20 intentos → exactamente 1, en las tres bases de datos; 20 jugadores en cola para partidas de 4 → exactamente 5 partidas, nadie en dos |

## Vigésima pasada: todos los tipos de chat, y 3D

Ángulo: dos preguntas. ¿Tiene un juego el chat que necesita (global, de gremio o clan, de grupo), sea del tipo que sea? ¿Y sirve la librería para cualquier juego 3D, no solo para mundos de bloques?

| # | Encontrado | Arreglo |
|---|---|---|
| 148 | El chat tenía canales entre jugadores conectados y mensajes a amigos y gremios, pero no un canal global ni de comercio, ni chat de grupo para miembros no conectados contigo | `/v1/messages` acepta también `party` y `channel`: el hub ofrece los canales públicos que configures (`chatChannels` / `chat_channels`, `['global']` por defecto), quien lee pide los que muestra (`?channels=global,trade`), y las líneas de jugadores que ha bloqueado se quedan fuera. Los mensajes del grupo desaparecen con el grupo. Mismas reglas y comprobaciones en los dos hubs |
| 149 | La zona de interés era solo 2D: un jugador en el suelo recibía los aviones que volaban 900 m por encima | `AOIGrid({ layerHeight })`: la altura cuenta en `set`, `near`, `within`, `anyNear` y `diff` (último argumento); sin ella nada cambia. `examples/sky` muestra las dos vistas |
| 150 | `InterpolationBuffer` suavizaba solo x e y, y al girar pasando por 0° daba la vuelta larga | `push(t, x, y, z)` y `sample()` con z; `lerpAngle` |
| 151 | Nada explicaba cómo hacer un juego 3D con la librería | Guía [Juegos 3D](docs/es/guide/3d.md): qué hace cada pieza en 3D, qué modelo de física encaja (simulado por un host con la física del motor, o rollback con reglas de punto fijo), ancho de banda |

## Vigesimoprimera pasada: ¿son una sola cosa los hubs, el cliente y la librería?

Ángulos: cada ruta de los dos hubs y del cliente; las mismas operaciones aleatorias en los dos hubs, ahora con mensajes, grupos, emparejamiento y datos compartidos; la exportación y el borrado de datos; lo que sobrevive a un reinicio del hub de Node; lo que hace una pieza de la librería con los mensajes de otra; y las páginas de referencia de cada paquete.

| # | Encontrado | Arreglo |
|---|---|---|
| 152 | Los espacios propios de un jugador (`player:<id>`) ni estaban en su exportación de datos ni se borraban con su cuenta, en los dos hubs | Se exportan (en orden, igual en los dos hubs) y se borran; la suite de conformidad comprueba las dos cosas |
| 153 | `PeerLinks` tomaba una señal de voz de un desconocido por una llamada a la puerta y le abría una conexión de datos | Ignora las señales que son de otra conexión (`ch`) |
| 154 | El hub de Node nunca limpiaba las invitaciones de grupo caducadas, los tickets de emparejamiento terminados ni los mensajes de más de 30 días si nadie los tocaba | Se limpian con el resto del estado que caduca, cada minuto; el hub PHP borra de vez en cuando las invitaciones de grupo caducadas |
| 155 | El cliente no tenía `adminTrust` (la documentación y las pruebas usaban una llamada a mano) | `adminTrust(adminToken, key, trusted)` |
| 157 | La guía del hub seguía diciendo que un jugador inactivo cuesta unas 7 peticiones por minuto (anterior a la pasada 11), y no decía cuánto cuestan un chat abierto o una búsqueda de partida | 2,4 por minuto; la tabla de capacidad añade el chat (+6 por minuto leyendo cada 10 s) y la búsqueda (+20 por minuto mientras se busca) |
| 156 | Las páginas de referencia de los paquetes no mencionaban las piezas añadidas desde la pasada 13 | `mesh` (Chat, expulsión y resincronización de Netplay), `net` (VoiceChat, FloodWatch, Negotiator), `world` (RemoteActions, VoxelWorld, capas 3D), `client` (z, `lerpAngle`), `hub` (servicios sociales y del mundo), `rules` (botín en el suelo, reglas propias), `sync` (`retire`, `resync`…) |

**Comprobado y coherente:** los dos hubs sirven exactamente las mismas rutas, y cada método del cliente llama a una de ellas. La prueba diferencial (las mismas operaciones aleatorias en Node y en PHP, comparadas respuesta a respuesta) cubre ahora mensajes con todos los destinos y textos raros, grupos, emparejamiento, datos compartidos con versiones, reputación y límites: ninguna diferencia en SQLite, MariaDB ni PostgreSQL en 20 escenarios × 60 operaciones; si se cambia un límite en un hub falla, así que de verdad compara. Un hub de Node restaurado desde una instantánea conserva los datos compartidos y los mensajes, y los ids de los mensajes siguen creciendo.

## Vigesimosegunda pasada: intentar romperlo

Ángulo: actuar como un atacante contra cada pieza añadida desde la pasada 18, en las tres bases de datos, y ver qué cede.

| # | Encontrado | Arreglo |
|---|---|---|
| 158 | Datos compartidos: un jugador podía escribir 100.000 valores de 64 KB en sus propios espacios (6,4 GB) y llenar el disco de un hosting pequeño | Los espacios propios de un jugador guardan 1.000 claves y 4 MiB en total, en los dos hubs (el hub PHP guarda el tamaño de cada valor; la cuota se comprueba con la cuenta bloqueada) |
| 159 | PHP: 40 mensajes enviados a la vez por una cuenta contaban todos los mismos «mensajes del último minuto» antes de escribirse ninguno: pasaron 31 en vez de 30 (PostgreSQL) | Se bloquea al remitente antes de contar; prueba de tormenta: pasan exactamente 30 y se rechazan 10 en SQLite, MariaDB y PostgreSQL |
| 160 | `Netplay`: mientras una pantalla se resincronizaba, cualquier par podía darle un estado inventado, no solo el par al que había preguntado | Solo se acepta el estado pedido y del par al que se pidió |
| 161 | `Netplay`: un par que pedía mis entradas o mi estado en bucle me hacía enviar hasta 240 entradas, o todo mi estado, cada vez | Entradas de nuevo como mucho cada 10 fotogramas por par; el estado una vez por par y tick |
| 162 | `VoiceChat`: una avalancha de mensajes de «listo» de un jugador unido nos hacía renegociar la llamada cada vez | Como mucho una oferta nueva por jugador cada 2 s |

## Vigesimotercera pasada: un chat que no pesa

Ángulo: con miles de jugadores, una ventana de chat leyendo el hub cada 10 s era el mayor coste después de la señalización. ¿Sube el chat la latencia del juego, y cuánto se puede bajar su carga?

| # | Encontrado | Arreglo |
|---|---|---|
| 163 | El chat no puede frenar el juego (el juego es P2P, el chat es HTTP aparte), pero cada ventana de chat abierta u olvidada leía el hub cada 10 s: +6 peticiones por jugador y minuto, más de lo que cuesta un jugador inactivo | `ChatInbox` (`@mesh2play/mesh`): cerrado no hace peticiones; abierto consulta cada 3 s mientras se habla y frena hasta 30 s en calma. Los mensajes privados siguen llegando por un aviso `mail` en la consulta de señalización (los dos hubs, solo con `mail=1`, nunca en un borde), que `HubSignaler.onMail` transmite |
| 164 | La primera versión del aviso hacía dos consultas extra en cada consulta PHP, para todos los jugadores | Una consulta, y solo cuando el cliente la pide (`mailHints: true`); la conformidad comprueba que no aparece si no |
| 165 | `ChatInbox`: un aviso que nunca podía alcanzar (la línea más nueva era de un remitente bloqueado, que el hub omite) le hacía volver a leer en cada consulta de señalización, para siempre | Cada aviso nuevo se atiende una sola vez; prueba: 50 consultas con el mismo aviso, 1 petición |
| 166 | `ChatInbox`: con el hub caído, un chat abierto seguía reintentando a su ritmo | Los errores frenan como un canal en calma (hasta 30 s); prueba: hub caído 3 min, como mucho 9 peticiones |

## Vigesimocuarta pasada: peticiones raras y carreras

Ángulo: fuzzing de los dos hubs con cadenas de consulta raras (4.368 por hub), cuerpos raros (805) y tokens raros (17), mostrando cualquier 5xx o respuesta distinta; luego, peticiones de "¿está libre?" a la vez (un email, un nombre de gremio, un fundador).

| # | Encontrado | Arreglo |
|---|---|---|
| 167 | Node: **10 registros a la vez con un mismo email creaban 10 cuentas** (la comprobación iba antes del hash lento de la contraseña y la cuenta se guardaba después) | El email se comprueba otra vez tras el hash; prueba de tormenta: 1 cuenta, 9 `email_taken` |
| 168 | PHP: gremios fundados a la vez con el mismo nombre, o dos por el mismo fundador, respondían 500 (el índice único de la base de datos lo paraba, pero nada lo convertía en respuesta) | Toda violación de índice único que llega arriba es una carrera perdida: 409 `conflict`; pruebas de tormenta en las tres bases de datos |
| 169 | Cadenas de consulta leídas distinto: PHP convertía `after[]=1` en array (400) y `a.b` en `a_b`, y tomaba el último de nombres repetidos; Node el primero y los nombres tal cual | El hub PHP lee la consulta como `URLSearchParams`: nombres tal cual, gana el primero |
| 170 | Cuerpos leídos distinto: Node convertía UTF-8 inválido en U+FFFD y aceptaba medios caracteres (`"\ud800"`), PHP rechazaba ambos; PHP rechazaba una marca de orden de bytes inicial, Node la saltaba | Los dos rechazan UTF-8 inválido y surrogates sueltos, los dos saltan la marca de orden de bytes |
| 171 | Node aceptaba un token de sesión con un punto al final (`payload.sig.`); PHP no | Un token son exactamente dos partes en los dos |

## Vigesimoquinta pasada: personajes, y el texto igual en todas partes

Ángulo: añadir varios personajes por cuenta (tope de 3 por defecto, `maxCharacters`/`max_characters`) y atacar los nombres por todos los lados: mayúsculas, acentos, alfabetos, espacios, carreras.

| # | Encontrado | Arreglo |
|---|---|---|
| 172 | **MariaDB/MySQL comparaba el texto con la colación por defecto del servidor**: "José" y "Jose", o "Σσ" y "σς", eran un mismo nombre de gremio allí y dos en los demás; nombres de sala, colas y canales que solo se diferenciaban en mayúsculas también eran el mismo | Todas las tablas son `utf8mb4_bin` (byte a byte, como SQLite, PostgreSQL y Node); las tablas existentes se convierten una vez al actualizar (esquema 16) |
| 173 | PHP aceptaba el nombre de gremio `"  a"` (su mínimo de 3 bytes se comprobaba antes de recortar); Node lo rechazaba | Una sola regla de nombres en los dos: 3–24 caracteres tras recortar, contados como puntos de código |
| 174 | Node recortaba los nombres de cualquier espacio Unicode y contaba su longitud en unidades UTF-16; PHP solo recorta espacios ASCII y cuenta puntos de código | Node recorta y cuenta como PHP |
| 175 | Node pasaba los emails a minúsculas con `toLowerCase`, que convierte el signo Kelvin "K" en "k"; PHP solo baja la A–Z | Solo se baja la A–Z en los dos |
| 176 | Node guardaba como ausente un guardado enviado sin `data`; PHP como `null` | `null` en los dos |
| 177 | Las pruebas de conformidad y diferencial leían el canal global desde el id 0: cuando la base de datos PHP tenía más de una página de líneas antiguas, comparaban la página equivocada | Leen hasta el final |

## Vigesimosexta pasada: cuando falla lo que rodea al hub

Ángulo: qué pasa al actualizar con muchos procesos, cuando el hub o un proxy delante de él fallan, y cuando un atacante llena poco a poco la memoria o el disco del hub.

| # | Encontrado | Arreglo |
|---|---|---|
| 178 | PHP: al actualizar, todos los procesos (y todos los servidores detrás de un balanceador) ejecutaban la migración a la vez; en MySQL el esquema 16 reescribe todas las tablas | La migración toma un bloqueo de la base de datos (`GET_LOCK` en MySQL, un bloqueo consultivo en PostgreSQL): uno la ejecuta y los demás esperan y no encuentran nada pendiente. Notas de actualización en la documentación |
| 179 | `HubClient`: veinte llamadas que fallaban a la vez con la sesión caducada hacían veinte renovaciones del token | Una sola renovación compartida; una llamada que ve un token nuevo reintenta ya con él |
| 180 | `HubClient`: una contraseña equivocada (401 `invalid_credentials`) también provocaba una renovación del token | Solo `unauthorized` (sesión caducada o revocada) |
| 181 | `HubClient`: la página de error HTML de un proxy (502, 504) lanzaba un `SyntaxError` en vez de un `HubError`, y los juegos que comprueban `instanceof HubError` fallaban | `HubError` `unavailable` (5xx), `unknown` (4xx) o `bad_response` (2xx que no es JSON) |
| 182 | `HubSignaler`: con el hub caído, un jugador que acababa de señalizar seguía consultando cada 300 ms, y todos volvían en el mismo segundo cuando se recuperaba | Los fallos esperan 1, 2, 4… s hasta el ritmo inactivo, con variación aleatoria |
| 183 | Freno de inicio de sesión (los dos hubs): las claves con dos fallos nunca se olvidaban, así que probar dos veces cada email aleatorio lo hacía crecer sin fin (memoria en Node, una tabla en PHP) | Cuando pasa de 100.000 se olvidan todas las claves nunca bloqueadas y los bloqueos que acabaron hace un día; las bloqueadas ahora se quedan |

## Vigesimoséptima pasada: miles en un mismo punto

Ángulo: dar a un punto caliente que no se puede partir por zonas tantos hosts como necesite su multitud (`CrowdShards`), y simular 3.150 jugadores alrededor de un jefe con hosts que llegan y se van, contando cada acción que cruza de un host a otro.

| # | Encontrado | Arreglo |
|---|---|---|
| 184 | `RemoteActions`: el dueño solo recordaba las últimas 256 acciones de cada entidad. Un jefe golpeado por miles de jugadores las olvidaba enseguida, y un reintento tardío (con su confirmación perdida) se aplicaba otra vez: **632 golpes contados dos veces** en la simulación | Recuerda todas las acciones que un remitente aún puede reintentar (el doble de `giveUpTicks`), sean cuantas sean; prueba: 3.000 golpes y luego un reintento del primero, aplicado una sola vez |
| 185 | Un `RemoteActions` creado en mitad de la partida marcaba con tiempo 0 las acciones enviadas antes de su primer `tick()`: en ese primer tick tenían "cientos de ticks" y se abandonaban (**109 perdidas** en la simulación) | Las acciones enviadas antes del primer tick cuentan desde él |
| 186 | La primera versión de `CrowdShards` usaba hashing de rendezvous sobre los hosts: un host de sustitución quitaba jugadores a todos los demás | Huecos: el sustituto ocupa el hueco del que se va, y solo se mueven sus jugadores |
| 187 | La documentación decía que una zona fijada de más de ~150 jugadores necesita un host más potente, y la comparación daba por inalcanzable un mundo único enorme | `CrowdShards` y la simulación medida (3.150 jugadores, host más cargado a 411 KB/s, frente a 8,5 MB/s con un solo host), con el límite también medido (unos 4.000 por punto con subida doméstica) |

## Vigesimoctava pasada: romperla pieza a pieza

Ángulo: dos fuzzers nuevos. `examples/fuzz/library.ts` mete valores hostiles, y mensajes reales con campos cambiados por otros hostiles, en todo lo que lee datos de otros pares (3.000 rondas cada uno: ningún fallo, bloqueo ni valor malo se coló). `examples/fuzz/edges.ts` ejecuta cada pieza con sus ajustes más pequeños, más grandes y más raros. Después se revisaron las reglas buscando nombres que ya tiene todo objeto de JavaScript.

| # | Encontrado | Arreglo |
|---|---|---|
| 188 | `RollbackSession` con `inputDelay` **se congelaba para siempre tras `maxPrediction` fotogramas**: los primeros ticks retrasados nunca se confirmaban (`Netplay` los rellenaba por su cuenta; quien usaba la sesión directamente se quedaba parado) | La sesión registra esos ticks como vacíos para todos; `Netplay` ya no necesita su propio bucle |
| 189 | `AOIGrid.within()`/`near()` recorría todas las celdas del alcance: con celdas de 1 casilla, un alcance de 10 millones de casillas **congelaba el juego**; más allá de ±32.768 celdas las claves daban la vuelta, y una entidad a 65.536 celdas contaba como "cerca" | Si el alcance tiene más celdas que elementos, se recorren los elementos; cada resultado se comprueba con su celda real |
| 190 | `unequipToInventory(inv, eq, 'toString')` metía una función de JavaScript en la bolsa; una estadística llamada `constructor` se convertía en texto; una habilidad llamada `valueOf` parecía ya aprendida | Solo claves propias (`Object.hasOwn`); `"__proto__"` se rechaza como id de objeto o habilidad |
| 191 | `World.restore()` vaciaba el mundo y luego fallaba con una fila mala (componente desconocido, id más allá de `nextId`, estado aleatorio malo), dejándolo a medias | Todo se comprueba antes; `Rng.setState` rechaza valores no enteros y el estado todo a cero (que devuelve 0 para siempre) |
| 192 | `TimeDilation`: un coste NaN dejaba la velocidad en NaN para siempre; `window: 0` daba NaN | Los costes rotos se ignoran, la ventana es al menos 1 y `budgetMs` debe ser positivo |
| 193 | `CrowdShards.update(10⁹, …)` tardaba segundos (contaba los fragmentos de uno en uno) | El número se calcula directamente |
| 194 | `InterpolationBuffer` aceptaba posiciones NaN, y todos los fotogramas siguientes salían NaN | Se ignoran las muestras no finitas |

## Vigesimonovena pasada: muy pocos jugadores

Ángulo: de 1 a 6 jugadores, todos en un sector, de dos en dos y cada uno en el suyo (`examples/few`): el modo de cada sector, quién lo valida, si el juego funciona y qué pasa cuando se van los jueces.

| # | Encontrado | Arreglo |
|---|---|---|
| 195 | El juego iba a velocidad normal en todos los casos y ningún sector lo juzgaban sus propios jugadores. Pero cuando se iban dos de los tres jueces de un tribunal, el sector seguía 5 segundos más en "tribunal, quórum 2" con un solo juez: mientras, no se podía firmar nada | Se baja de modo al instante cuando quedan menos anfitriones que el quórum actual |
| 196 | Con dos jugadores en dos sectores, cada uno era el único juez del otro: dos amigos, o una persona con dos cuentas, podían firmarse valor mutuamente, controlados solo por el 30 % de auditorías | `mixed` con un solo anfitrión deja los resultados provisionales (y la cadena de intentos) hasta que el hub los confirma |

## Trigésima pasada: huecos con los que un juego se toparía en su primera semana

Ángulo: usar el SDK como lo usa un juego, día tras día, y buscar lo que falta en vez de lo que falla.

| # | Encontrado | Arreglo |
|---|---|---|
| 197 | Las sesiones duraban 7 días desde el inicio de sesión y no se podían renovar: a quien jugaba a diario se le cerraba la sesión el día 7, en mitad de la partida | `POST /v1/auth/renew` en los dos hubs (comprobado por la conformidad; `logout-all` sigue terminando las sesiones renovadas). El SDK renueva en cada arranque y una vez al día mientras está abierto; una sesión sin usar 7 días sigue caducando |
| 198 | Un juego que arrancaba sin red se quedaba sin conexión para siempre: nada volvía a intentar la sesión guardada | `game.reconnect()` (también lo llama `game.sync()`); probado con la red caída y luego de vuelta |

## Trigesimoprimera pasada: la vida real rompe cosas

Ángulo: lo que hacen de verdad los jugadores: dos pestañas del mismo juego, un móvil que se duerme en mitad de una partida.

| # | Encontrado | Arreglo |
|---|---|---|
| 199 | **Un jugador honrado con dos pestañas abiertas quedaba marcado como tramposo** (`offline_branch`): cada pestaña tenía su propia copia del registro offline, se sobrescribían, y la segunda sincronización parecía una sesión repetida | El SDK lee el registro del almacenamiento antes de cada escritura y sincronización, y solo una pestaña escribe a la vez (un bloqueo en el almacenamiento que caduca 15 s después de la última acción de la pestaña); la otra recibe un error claro. El hub sigue marcando una repetición real (una copia de seguridad restaurada) |
| 200 | Un jugador cuyo móvil se dormía en una partida expulsaba a todos los demás por su cuenta y seguía jugando solo para siempre, sin enterarse de que la partida había seguido sin él | `Netplay` `onLeftBehind()`: un jugador que ha expulsado a todos los demás y luego oye a uno de ellos sabe que el que se fue fue él; salta una vez y ese `Netplay` se detiene. Capturas en la receta de netplay |

## Trigesimosegunda pasada: jugadores honrados, dispositivos y la economía

Ángulo: lo que hace un jugador honrado y podría parecer trampa; límites de dispositivos y pestañas; y la economía con juego aleatorio, comprobada con invariantes en vez de ejemplos.

| # | Encontrado | Arreglo |
|---|---|---|
| 201 | **Un jugador honrado que borraba los datos del navegador, o jugaba en un segundo dispositivo, quedaba marcado** (`offline_branch`): todo registro offline nuevo empezaba en el mismo "genesis" | Un registro nuevo empieza en su propio punto único; una copia de seguridad restaurada sigue trayendo el suyo y se sigue detectando |
| 202 | **Perder la respuesta a una sincronización marcaba al jugador**: seguía jugando, sincronizaba otra vez y el registro más largo parecía una segunda sesión | La sincronización puede demostrar que continúa la anterior (las entradas desde entonces; el hub recalcula los hashes, en los dos hubs) |
| 203 | **Borrar los datos del navegador seis veces dejaba al jugador fuera** (`too_many_keys` al iniciar sesión) | Una sexta clave de dispositivo retira la más antigua (sigue siendo de la cuenta: recibos antiguos, nadie más puede reclamarla); el SDK vuelve a registrar una clave retirada cuando su dispositivo regresa |
| 204 | Sin límite de cuántos dispositivos o pestañas juega una cuenta a la vez | `maxDevices` / `max_devices` (3 por defecto) y `maxTabsPerDevice` / `max_tabs_per_device` (3 por defecto), comprobados al entrar en una sala y mantenidos por las consultas; `device_limit` / `tab_limit`; `HubSignaler` `onLimit` |
| 205 | El mercado mostraba los 200 anuncios abiertos más antiguos y nada más: pasados 200, **un anuncio nuevo era invisible para todos** (salvo filtrando por tipo) | Páginas en los dos hubs (`?after=` / `next`) |
| 206 | El `$` de los patrones de PHP también aceptaba un salto de línea final (`"sala\n"`), que Node rechazaba | Todos los patrones de PHP terminan con `D` (estrictamente al final) |
| 207 | Node guardaba las cabezas de sesión offline de una cuenta borrada (PHP las borraba) | Se borran con la cuenta |
| 208 | `crypto.randomUUID` (usado para los ids de pestaña) solo existe en páginas HTTPS: un juego servido por HTTP en una red local fallaría | `getRandomValues`, que funciona en todas partes |

Un test de invariantes (`packages/hub/test/economy-invariants.test.ts`) ejecuta ahora 300 concesiones, intercambios, anuncios, compras, cancelaciones y compras en tienda al azar entre tres jugadores, y luego borra a uno en mitad de ofertas abiertas. Tras cada paso: ni se crea ni se pierde oro (contando la custodia, la comisión del mercado y la tienda), cada objeto existe exactamente una vez y cada bloqueo apunta a un intercambio o anuncio abierto. Pasa en Node y en PHP con SQLite, MariaDB y PostgreSQL, y detecta un error de comisión de 2 de oro en 54 pasos. Se revisaron las marcas una por una: ninguna expulsa por sí sola.


## Trigesimotercera pasada: lo que un juego necesita de la tienda y de los géneros

Ángulo: un desarrollador que hace un juego de carreras, un concurso tipo Kahoot o un RPG con monturas y mascotas, y que compara Mesh2Play con Nakama, Colyseus, Photon, PlayFab, SpacetimeDB y Trystero.

| # | Encontrado | Arreglo |
|---|---|---|
| 209 | La tienda y el mercado no tenían categorías: una tienda con armas, pociones y monturas lo mostraba todo en una lista | Las categorías son el principio del tipo (`weapon` coincide con `weapon` y `weapon.*`, nunca con `weaponry`); `category` y `currency` en ambos, `minPrice` / `maxPrice` en el mercado, en los dos hubs. PHP compara con `SUBSTR`, no con `LIKE`, porque ahí `_` es comodín y un carácter válido de tipo |
| 210 | Nada explicaba cómo hacer monturas, mascotas o habilidades, ni cómo ampliar la tienda | [Monturas, mascotas y habilidades](docs/es/recipes/companions.md) y "Hazla tuya" en [Intercambio](docs/es/recipes/trading.md) |
| 211 | Carreras, deportes y concursos no tenían una fila que dijera qué piezas usar | Filas nuevas en [Qué piezas para cada juego](docs/es/guide/game-types.md) |
| 212 | Un desarrollador no veía de un vistazo por qué esta librería y no otra | "En 30 segundos" y una tabla frente a las alternativas habituales, con dónde van por delante, en [Por qué](docs/es/guide/why.md) y el README |
| 213 | Un shooter con anfitrión autoritativo y más de ~8 jugadores no tenía compensación de latencia: un impacto en la pantalla de quien dispara podía fallar en el anfitrión | `History` en `@mesh2play/sync`: el anfitrión comprueba el disparo contra el mundo que vio quien disparó, con el retroceso limitado (`maxRewind`) para que no se pueda reclamar un tick antiguo; una reclamación recortada es un número para un aviso, nunca una marca |
| 214 | Los MMO con salas instanciadas, los shooters y el crafteo no tenían fila en las guías, y la comparación dejaba fuera el cliente-servidor clásico | Filas en [Qué piezas para cada juego](docs/es/guide/game-types.md); una columna de cliente-servidor y "Tu juego, tus mecánicas" en [Por qué](docs/es/guide/why.md) |
| 215 | Las reglas de RPG se quedaban en estadísticas, combate, habilidades y efectos: sin misiones, eventos del mundo, pasivas, consumibles, tipos de daño con resistencias ni zonas PvP | `QuestBook`, `EventCalendar`, `passive` en `SkillBook`, `useItem`, `damageType` + `resist`, `canHarm` (safe / pve / pvp / arena, guerras, duelos, marcas, protección de nivel bajo), todo puro y opcional; receta [Misiones, eventos, objetos y PvP](docs/es/recipes/gameplay.md) |
| 216 | `attack` leía las estadísticas con `att[nombre]`: una estadística con nombre de algo propio de los objetos (`constructor`) leía una función | Solo claves propias |
| 217 | El equipo tenía un hueco por objeto: sin segundo anillo, y un arma a dos manos se podía llevar con escudo | `slots` (otros huecos posibles) y `blocks` (huecos que deja vacíos); `equipFromInventory(…, to)`; todo o nada si la bolsa está llena |
| 218 | Los efectos tenían etiquetas pero no inmunidades, y nada decía qué acciones impide un aturdimiento o un silencio | `apply(…, { immune })` y `prevents` / `prevents(list, 'cast')` |
| 219 | El crafteo quedaba para el juego, y una receta cuyo resultado no cabía podía comerse los materiales | `craft` (todo o nada, herramientas, nivel, probabilidad de éxito) y `craftable` |
| 220 | El staff era un único token de administrador compartido: sin roles, sin mantenimiento, sin forma de avisar a los jugadores, sin silenciar, sin baneo temporal y sin registro de quién hizo qué | Roles con permisos (`staffRoles` / `staff_roles`), el staff usa su propia sesión; un moderador no puede actuar sobre otro miembro del staff; `/admin/status` (mantenimiento con mensaje y lista de acceso, un aviso para todos, la versión más nueva del cliente), `GET /v1/status` público, `st` en sondeos y `/health`; `/admin/mute`, `/admin/kick`, `until` en los baneos, `/admin/log`; los hubs de borde siguen al principal. Los dos hubs, esquema 18, con una comprobación de conformidad en cada base de datos |
| 221 | Una cuenta borrada conservaba sus roles y un baneo temporal podía acabar, dejando usable la cuenta borrada | El borrado quita los roles y termina para siempre cualquier baneo temporal (los dos hubs) |
| 222 | Nada avisaba a un juego en marcha de una versión nueva, y dos versiones con reglas distintas podían compartir partida | `onStatus` de `HubSignaler`, `needsUpdate` y [Gestionar el juego](docs/es/guide/operations.md) (versión en los nombres de sala) |
| 223 | Las piezas de objetos aún se apoyaban en el RPG: equipar necesitaba una bolsa, quien equipa debía tener nivel y clase, un consumible tenía que curar a alguien, y nada comprobaba la configuración que anuncia un par | Campos de `Wearer` opcionales; `equipItem` (sin bolsa) y `checkLoadout` (huecos, bloqueos, huecos obligatorios, propiedad); `useItem` sin objetivo y desde un hueco; `Inventory.compact`. Un juego de karts (piezas con estadísticas elegidas una vez, dos huecos de objeto) es ahora un test y un ejemplo de la documentación hecho con las mismas piezas |
| 224 | Más suposiciones de RPG: las habilidades exigían clase, nivel y recurso, las misiones nivel, los fallos siempre comparaban `acc` con `agi`; las bolsas eran siempre fijas y no tenían sitio para la regla del juego; nada marcaba los objetos de misión o únicos; el hub no tenía límite de objetos por cuenta | Campos de `Learner`/`Caster` opcionales, `canLearn`, `canCast`, `canAccept` en misiones (todo `'requirement'`); `AttackKind.hit`/`dodge`; `InventoryOptions` (`maxSlots` para crecer, `accept` para peso u objetos únicos), `sum`, `list`, `sort`; `tags` en objetos; `maxItems` en el hub (100.000 por defecto, solo compras e intercambios; lo ganado, concedido y pagado nunca se rechaza), los dos hubs. Una tabla de lo que permite adaptar cada pieza abre [Añadir mecánicas nuevas](docs/es/guide/extending.md) |
| 225 | La "casa de subastas" solo vendía a precio fijo; había un único mercado para todos; un recibo podía añadir cualquier moneda y cualquiera se podía mover entre jugadores, así que un tribunal tramposo podía crear moneda premium o comerciarla; monedas separadas no se podían convertir; nada ayudaba a mostrar el dinero | Subastas (pujas retenidas, devolución al ser superada, compra inmediata, gana la puja más alta o vuelve al vendedor, sin cancelar con pujas, pujas dentro del límite de objetos), varios mercados con sus monedas, comisión y subastas, una nota del vendedor; reglas por moneda `earnable` / `tradeable`; `exchange` a tasa fija; `GET /v1/economy` público; `formatMoney` / `parseMoney` (unidades o decimales). Los dos hubs (esquema 19), comprobaciones de conformidad en cada base de datos y una tormenta de 20 pujas simultáneas |
| 226 | La economía nueva aún fijaba sus propios números (paso de puja, duración de subasta, longitud de nota) y no tenía sitio para las reglas del juego; los límites del chat eran constantes | `bidStepBp`, `auctionMinMs`, `auctionMaxMs` y `noteMax` por mercado; `economyPolicy` / `economy_policy`, consultada antes de cada compra, anuncio, puja, intercambio y cambio (tu código es el error); `chatLimits` / `chat_limits`. Los dos hubs, en la suite de conformidad en cada base de datos |
| 227 | Con MariaDB, un recibo enviado por varios jueces a la vez podía responder a uno de ellos con estado `null` (y dejar un aviso de PHP): tras perder la carrera, el hub releía la fila con un `SELECT` normal, que con lectura repetible no ve una fila que otra transacción confirmó después de la primera lectura de esta | Una lectura actual (`FOR UPDATE`) en MariaDB y PostgreSQL; la suite de conformidad comprueba ahora que cada copia paralela recibe el estado real |
| 228 | `npm audit`: 4 avisos moderados, todos del generador de la documentación de la API (`typedoc` → `minimatch` 10, denegación de servicio con patrones manipulados) | No está en ningún paquete publicado ni en los hubs: solo lo usa `npm run docs:api`, sobre nuestros propios archivos. **Arreglado tras la pasada 200:** `typedoc` (que en su última versión sigue con `minimatch` 10) recibe ahora `minimatch` 11 mediante un override de npm y un adaptador de 15 líneas (`scripts/minimatch-for-typedoc`) que le devuelve el `matchOne()` que usa; `npm audit` informa de 0 vulnerabilidades, `npm ci` funciona desde cero y la documentación de la API generada es idéntica byte a byte |
| 229 | Hub Node: cada petición de economía miraba todas las subastas abiertas, y cada mensaje de chat contaba los mensajes del remitente recorriendo todos los buzones del hub | Las subastas solo se miran cuando vence la primera; las horas de envío se guardan por remitente |
| 230 | Documentación desfasada: las filas de administración seguían diciendo solo "token de administrador", y el README de PHP no tenía ninguna de las opciones de las pasadas 33–34 | Las filas nombran el permiso de staff; el README lista `max_items`, `staff_roles`, `currencies`, `exchange`, `markets`, `economy_policy` y `chat_limits` |
| 231 | Obsoleto: el código de error `too_many_keys` seguía declarado y documentado, aunque desde el arreglo de retirada de claves un sexto dispositivo retira la clave más antigua y nada lo devuelve | Quitado de `HubErrorCode` y de la tabla de errores |
| 232 | Con una bolsa con regla propia (un límite de peso), equipar un objeto cuyo intercambio rechazaba la bolsa hacía desaparecer el objeto anterior | Todo o nada: si algo de lo que se quita no cabe, bolsa y equipo quedan como estaban; un intercambio sigue cayendo en el mismo hueco (`put(stack, at)`) |
| 233 | Fuzzing de las rutas nuevas: una puja o un cambio sin `amount` numérico daba 400 en Node y 404 en PHP | PHP comprueba primero el cuerpo, como Node; 1.035 cuerpos raros por hub, 0 diferencias |
| 234 | Staff: con un rol propio que puede dar roles, quien lo tenía podía darse a sí mismo o a otros `admin`; un GM podía poner el servidor en mantenimiento con una lista que dejaba fuera a los administradores | Nadie da un rol con permisos que no tiene, y solo los administradores completos cambian a otro staff; los administradores completos siempre entran. Los dos hubs, comprobación de conformidad en cada base de datos |
| 235 | Hub PHP: cada petición con sesión leía el estado de mantenimiento de la base de datos | Con APCu se lee de memoria, renovado cada 2 s (y al momento tras un cambio en ese servidor) |
| 236 | `formatMoney` con una unidad mínima mayor que 1 ocultaba el resto; la guía del SDK no decía nada del mantenimiento ni de versiones nuevas; la lista de marcas de economía no tenía `economy_overflow` ni `economy_not_earnable` | Rechaza ese formato; documentación al día |
| 237 | `cargo clippy` en el núcleo nativo: dos avisos | Arreglados sin cambiar resultados (el generador aleatorio es idéntico bit a bit) |
| 238 | Ángulos nuevos sin fallo: 20 compras inmediatas de una subasta mientras el vendedor cancela, 20 cambios del mismo dinero, una subasta que sobrevive a un reinicio, paridad de rutas y códigos de error entre hubs, dependencias sobrantes o no declaradas, obsolescencias de PHP y Rust | Se quedan como tests |
| 239 | `knip` sobre todo el repositorio: nada muerto en los paquetes (los miembros de clase sin usar que lista son API pública para los juegos; las dependencias de desarrollo marcadas las cargan los tests de forma dinámica); `DEFAULT_STAFF_ROLES` y `HubStatus` eran útiles pero no se exportaban | Exportados, así un juego amplía los roles por defecto (`{ ...DEFAULT_STAFF_ROLES, lead: [...] }`) |
| 240 | Cada SQL que construye el hub PHP revisado en busca de interpolación | Solo enteros, nombres de columna fijos y listas de marcadores: nada que arreglar |
| 241 | Las ofertas de intercambio y los anuncios no tenían límite por cuenta: las ofertas solo de moneda no bloquean nada, así que una cuenta podía abrir miles (spam, una tabla que crece, un mercado más lento) | `maxOpenTrades` (50) y `maxOpenListings` (500) por cuenta, `limit_reached`, los dos hubs; índices nuevos (esquema 20) |
| 242 | Un error en las tasas de cambio (plata→oro 100:1 y oro→plata 1:101) dejaría a cualquiera crear dinero de la nada dando vueltas | Los dos hubs se niegan a arrancar con tasas en las que alguna vuelta acaba con más de lo que empezó |
| 243 | Sondeos de email (mayúsculas, espacios, acentos, punto final, `+etiqueta`) | Los dos hubs responden igual y rechazan parecidos no ASCII: nada que arreglar |
| 244 | `hub.fetch` (Bun, Deno, workers) leía entero un cuerpo troceado antes de rechazarlo por grande | Lee por partes y para en 512 KiB (el adaptador de Node ya lo hacía) |
| 245 | `NaN` por un fallo del juego: `ExpTable.gain` guardaba experiencia `NaN`, `QuestBook.record` dejaba la misión atascada para siempre y `History.record` con un tick `NaN` nunca podaba | Todos ignoran lo que no es un número |
| 246 | Las subastas mostraban a todos quién iba ganando, aunque el hub puede configurarse para no mostrar nada de otros jugadores | La cuenta del líder solo la ven ese pujador y el vendedor (los demás ven la puja), los dos hubs, en la suite de conformidad |
| 247 | Los intercambios y anuncios cerrados se guardaban para siempre: un hub Node funcionando años guardaba cada venta en memoria y en su instantánea | Se borran 30 días después de cerrarse, los dos hubs |
| 248 | El registro sin conexión se reescribe entero en cada `record()`; una sesión muy larga sin sincronizar podía llegar al límite de almacenamiento del navegador | **Arreglado tras la pasada 200:** el registro se guarda en trozos de 64 entradas, así que un `record()` reescribe un solo trozo por larga que sea la sesión (20.000 registros: 0,15 ms cada uno al final); un almacenamiento que rechaza una escritura activa `game.storageFailed`, avisa una vez, mantiene las entradas en memoria y las vuelve a escribir en el siguiente `record()`; los registros guardados enteros por versiones anteriores se siguen leyendo; tests |

Una comprobación de conformidad ("market and shop: categories, currency and price filters") pasa en Node y en PHP con SQLite, MariaDB y PostgreSQL.

## Trigesimoquinta pasada: parte por parte

Cada paquete leído de nuevo por separado, buscando entradas que no espera.

| # | Parte | Encontrado | Arreglo |
|---|---|---|---|
| 249 | core · `Rng.int` | Un rango de más de 2^32 valores entraba en un bucle infinito; `NaN` o un decimal devolvían algo que no era entero | Solo enteros y como mucho 2^32 valores, como en el núcleo nativo (si no, `RangeError`) |
| 250 | core · `canonicalJson` | Un hueco o `undefined` en un array daba `[,1]` (no es JSON) o lanzaba un error | Pasan a `null`, como hace `JSON.stringify` |
| 251 | core · `FixedLoop` | Un solo tiempo `NaN` paraba el bucle para siempre; una frecuencia de 0 nunca avanzaba | `NaN` se ignora; la frecuencia debe ser positiva |
| 252 | ecs · `World.snapshot` | Una entidad creada pero sin componentes desaparecía al restaurar | Se guarda en la instantánea (`bare`; se omite si no hay, así las demás tienen el mismo hash) |
| 253 | world · `findPath` | Ordenaba solo por lo andado (Dijkstra), así que con el límite de nodos por defecto nunca encontraba un camino de más de unas 35 casillas libres; coordenadas más allá de ±32767 compartían clave | A* (andado + estimación), sin repetir entradas viejas; coordenadas fuera de rango no dan camino. Encuentra un camino de 300 casillas |
| 254 | world · `FixedPhysics` | Un cuerpo rápido atravesaba una pared fina; dos cuerpos grandes podían solaparse sin verse; separar cuerpos podía meter uno en una pared | Se mueve en pasos de media casilla; la celda crece con el cuerpo más grande; un empujón contra una pared no se aplica |
| 255 | sync · `InputRelay`, `RollbackSession` | Un id de jugador como `constructor` se rechazaba y `__proto__` cambiaba el prototipo del objeto | Mapas sin prototipo |
| 256 | net · `TokenBucket` | Un reloj atrasado (NTP) vaciaba el cubo y bloqueaba a un cliente honrado; un coste `NaN` hacía pasar todas las comprobaciones siguientes | El tiempo nunca retrocede para el cubo; un coste que no es un número ≥ 0 se rechaza |
| 257 | hub · hubs de borde | Los hubs de borde no respondían `/status`, así que los jugadores conectados solo a uno nunca se enteraban del mantenimiento ni de una versión nueva | Responden `/status` con el del hub principal (los dos hubs, comprobación de conformidad) |
| 258 | auth · `clearCookie` | Siempre borraba `Path=/`; una cookie de sesión en otra ruta no se borraba al cerrar sesión | Recibe la ruta de la cookie |
| 259 | auth · `AuthService` | `changePassword` daba intentos ilimitados de adivinar la contraseña actual a quien tuviera una sesión robada; aceptaba emails no ASCII (los hubs los rechazan) | Con límite de intentos como el inicio de sesión; solo emails ASCII |
| 260 | trust · `AttemptChain` | Una acción que no se podía hashear (un daño `NaN`, una función) se guardaba dejando atrás la cabeza, así que el registro sin conexión guardado no se podía volver a cargar; se aceptaba un tick `NaN` | Se hashea antes de guardarse; los ticks son enteros ≥ 0 |
| 261 | core · `Rng.int`, trust · `selectTribunal` | El arreglo #249 lanzaba un error con un decimal, lo que rompería un combate con una estadística como 1,5; un grupo de tribunal con pesos decimales o un total de más de 2^32 también habría fallado | Los decimales se redondean hacia abajo (solo `NaN`/`Infinity` y rangos de más de 2^32 lanzan error); los pesos del tribunal son enteros, y un grupo enorme sortea con una fracción del total |
| 262 | hub · clasificaciones | Todos los tableros guardaban la puntuación más alta, así que no se podían clasificar tiempos de vuelta o contrarreloj (gana el menor); el hub Node guardaba nombres de tablero de más de 64 bytes que el hub PHP descartaba | `lowerIsBetter` / `lower_is_better` (nombres o `prefijo*`); nombres de 64 bytes en los dos; comprobación de conformidad en cada base de datos |
| 263 | net · `MessageRouter` | Las faltas nunca caducaban: un cliente honrado conectado horas, con alguna ráfaga o mensaje viejo de vez en cuando, las acumulaba y acababa desconectado | Las faltas cuentan dentro de un minuto |
| 264 | mesh · `MeshNode` | Lo mismo con los vecinos: un relevo que de vez en cuando reenviaba un mensaje inválido de otro acababa baneado | Las faltas caducan a los 10 minutos; una inundación real sigue baneándose al momento |

Leído y sin nada que arreglar: `MerkleTree`, `tallyVotes`, `InterpolationBuffer`, los límites de la red, las cuotas de datos compartidos del hub, `EventBus`, `isqrt`, `TileMap`, `AOIGrid`, `VoxelWorld`, `BondLedger`, `applyModifiers`, `SessionTokens`, `LoginThrottle`, `i18n`, el SQL y los límites de cuerpo de los hubs.

## Pasadas trigesimosexta a cuadragésima: el SDK, el emparejamiento, las transacciones PHP, el núcleo nativo y la documentación

| # | Parte | Encontrado | Arreglo |
|---|---|---|---|
| 265 | sdk · `loot()` sin conexión | Un cofre sin conexión se registraba en el tick `chain.length`, por detrás de los ticks del juego tras un `record()`, así que abrir un cofre sin conexión en mitad de un combate lanzaba "ticks must not go back" | Se registra en el último tick registrado (`AttemptChain.lastTick`) |
| 266 | sdk · clave de dispositivo guardada | Una entrada de clave dañada en el almacenamiento se enviaba tal cual al hub | Solo se usa una clave bien formada; lo demás cuenta como sin clave |
| 267 | native · `Rng::int`, `m2p_rng_int` | `max - min` desbordaba `i64` con límites extremos: un pánico en compilación de depuración y una comprobación de rango errónea en la de producción | Se calcula en `i128`; un pánico claro en Rust y un error por FFI |
| 268 | docs | El README seguía diciendo "más de 130 tests"; la guía de extensión seguía poniendo las subastas como ejemplo de lo que les falta a los hubs | Más de 350; otro ejemplo |

Leído y sin nada que arreglar: la sesión, las claves y la sincronización del SDK; el emparejamiento, los grupos en colas y los bloqueos; las comprobaciones de saldo, límite de objetos y subastas del hub PHP (cada escritura es condicional dentro de su transacción); el códec de deltas de Rust y las demás funciones FFI.

## Pasadas cuadragésimo primera a sexagésima: carreras, límites de confianza, los bordes de cada parte

Veinte pasadas, un ángulo cada una: rutas de los dos hubs, transacciones PHP, límites, el arnés de tests, datos compartidos, inicio de sesión, direcciones de cliente, el instalador, el archivado, las instantáneas, la capa de red, tiempos, borrado, señalización, aritmética del mercado, recibos, el núcleo nativo, el binding de C#, el cliente y la documentación de la API.

| # | Parte | Encontrado | Arreglo |
|---|---|---|---|
| 269 | hub-php · gremios | Unirse no iba en una transacción y salir leía los miembros antes de ella: dos últimos miembros saliendo a la vez dejaban un gremio vacío que guardaba su nombre para siempre, y un jugador que se unía mientras salía el último quedaba en un gremio borrado (su exportación de datos daba 404 desde entonces) | Los dos con un bloqueo sobre el gremio, leyendo dentro de la transacción |
| 270 | hub-php · grupos | Salir leía el grupo sin bloqueo (podía quedar un grupo vacío); una expulsión podía sacar a un jugador del grupo *nuevo* al que acababa de unirse; ceder el liderazgo podía ir a un miembro que acababa de irse | Solo lecturas con bloqueo (un primer arreglo con lecturas normales seguía fallando en MariaDB, cuya instantánea es anterior al bloqueo: lo detectó la nueva prueba de tormenta); la expulsión solo actúa sobre ese grupo; el liderazgo se comprueba con el bloqueo |
| 271 | ambos hubs · gremios | Sin límite de miembros: `/me/export` y `GET /guilds/:id` los listan todos | `guildMaxMembers` / `guild_max_members` (500 por defecto, 0 = sin límite), `limit_reached`; prueba de conformidad |
| 272 | tests · conformidad PHP | `php.test.ts` nunca pasaba `money`, `leadRole` ni `lowerBoards`, y el hub de la CI no tenía monedas, mercados, política, roles de staff ni tablas de vueltas: esas pruebas se saltaban contra PHP. Las suites de invariantes de economía y de bordes no corrían contra PHP en la CI | `M2P_PHP_MONEY`, `M2P_PHP_STAFF`, `M2P_PHP_LOWER`, `M2P_PHP_GUILD_CAP`; `hub-php/tests/test-extras.php` añade las mismas opciones que el hub Node de pruebas; la CI las ejecuta todas |
| 273 | ambos hubs · datos compartidos | Cualquier cuenta con reputación (≥ `judgeMinReputation`) podía sobrescribir el espacio `player:<id>` de otro jugador (su casa, su base), y la cuota se contaba al que escribía | Un espacio `player:` es solo de su dueño y de los servidores de confianza; la cuota es del dueño escriba quien escriba |
| 274 | hub (Node) · dirección del cliente | Fuera de `toNodeHandler` (Bun, Deno, Workers) el hub se creía una cabecera `x-m2p-remote-addr` que cualquiera puede enviar: un límite nuevo por petición. Sin dirección, todos los clientes compartían un límite sin avisar | La dirección va por fuera (`withClientIp`); un aviso cuando no hay; documentación para Bun, Deno y Workers (`trustProxyHeaders`). El comprobador de fragmentos acepta ya globales del entorno |
| 275 | ambos hubs · proxies | Con `x-forwarded-for` de confianza se usaba la *primera* dirección: la que escribe el propio cliente | La última, la que añadió tu proxy |
| 276 | hub-php · instalador | La comprobación del token del formulario pasaba sin cookie y sin campo (`'' === ''`) | Se exige un token de 32 caracteres (probado a mano contra el instalador en marcha) |
| 277 | hub-php · `bin/archive.php` | Se ignoraban los errores de escritura: con el disco lleno el archivo quedaba corto y las filas se borraban igualmente de la base de datos | Se comprueban cada escritura y el cierre, y el archivo se relee y se comparan sus hashes antes de tocar la base de datos (probado con un disco lleno de 20 KB) |
| 278 | hub (Node) · instantáneas | Los datos de un jugador con forma de etiqueta de la instantánea (un guardado `{"$map": …}`) volvían de una restauración convertidos en un Map | Las claves con forma de etiqueta ganan un `$` al guardar y lo pierden al restaurar |
| 279 | net · `FrameReader` | Tras una trama demasiado grande, quien capturaba el error y seguía alimentándolo acumulaba el resto sin límite | El flujo queda rechazado y no se guarda nada más |
| 280 | net · servidor WebSocket | Un cliente que se iba mientras se autenticaba aparecía igualmente como conexión (un jugador fantasma hasta 30 s) | Se descarta si se cerró entretanto |
| 281 | ambos hubs · inicio de sesión | El hash ficticio para emails desconocidos tenía siempre coste 12: en un hub con otro coste, el tiempo delataba qué emails tenían cuenta | El ficticio tiene el coste configurado |
| 282 | ambos hubs · `DELETE /me` | La contraseña que confirma el borrado de la cuenta no tenía freno: una sesión robada podía adivinarla ahí sin límite | El mismo freno que el cambio de contraseña (`locked`); prueba de conformidad |
| 283 | hub (Node) · subastas | La siguiente puja mínima multiplicaba puja × paso en coma flotante: por encima de 2^53 salía a veces una unidad de más, donde los enteros de PHP acertaban | La misma división exacta que ya usan las comisiones |
| 284 | trust · recibos | `quorum: 0` (o negativo) aceptaba recibos sin ninguna firma válida | Siempre al menos una firma válida |
| 285 | native · sectores y handles | Un tamaño de cuadrícula cero o NaN provocaba un pánico dentro de la API C (abortando el juego); los handles nulos colgaban el proceso; `SectorGrid` en TypeScript daba NaN para una posición NaN donde Rust daba 0 | Tamaños comprobados (-1 y un error por FFI, `RangeError` en TypeScript), comprobación de nulos, NaN → 0 en los dos |
| 286 | binding de C# | Asignar `State` con menos de 4 números hacía leer a la parte nativa más allá del array; un objeto liberado pasaba un handle nulo; `DeltaCodec` perdía memoria sin finalizador; `Int` devolvía un valor silencioso con un rango de más de 2^32 | Comprobado en C#, `ObjectDisposedException`, un finalizador; compilado y ejecutado contra la biblioteca nativa |
| 287 | hub · `HubClient` | Sin tiempo límite: un hub que nunca respondía (una red móvil muerta) dejaba la llamada colgada para siempre | `timeoutMs` (30 s; las esperas largas suman su espera), `HubError('timeout')` |
| 288 | documentación de la API | 24 comentarios de documentación estaban sobre el símbolo equivocado: `createHub`, `Mesh2Play`, `RtcPeer`, `HubError`, `Economy` y otros no tenían descripción ni ejemplo en la documentación generada | Movidos, y `npm run docs:check` rechaza ya un comentario de documentación que no pertenece a nada |

Leído y sin nada que arreglar: las listas de rutas de los dos hubs (99 rutas, idénticas), los permisos del staff y quién puede actuar sobre quién, el registro y el inicio con Google, los límites del chat y los bloqueos, el emparejamiento, la señalización y los avisos de inundación, los tickets de conexión, la aritmética del cambio de moneda (el desbordamiento se rechaza en los dos hubs), las pruebas de Merkle, el relé de entradas, el saludo de WebTransport, el controlador frontal de PHP y los `.htaccess`.

## Pasadas sexagésimo primera a octogésima: pagos, tokens, tiempos, el cliente y las librerías

Veinte ángulos más: inicio de sesión con Google, webhooks de Stripe, entrega de pedidos, botín y sincronización sin conexión, partidas y personajes, los dos limitadores de peticiones, las reglas de inventario, dinero y crafteo, la bandeja del chat y el señalizador, WebRTC y voz, la entrada del cliente, la documentación en los dos idiomas, el ECS, las revocaciones de los edges, los ejemplos, la búsqueda de caminos, los tiempos de las subastas, las cabeceras de respuesta, la verificación del App Store y el replicador.

| # | Parte | Encontrado | Arreglo |
|---|---|---|---|
| 289 | ambos hubs · inicio con Google | PHP ignoraba `email_verified: "true"` (como texto, que Node sí aceptaba) y guardaba el email sin comprobarlo; Node lo pasaba a minúsculas con las reglas de JavaScript en lugar de la regla única de los dos hubs | La misma regla en los dos: true o "true", sin espacios, A–Z en minúsculas, válido o ninguno |
| 290 | ambos hubs · reembolsos de Stripe | `charge.refunded` llega también con reembolsos parciales: un reembolso de cortesía de 1 € marcaba el pedido entero como reembolsado | Solo un reembolso completo (`refunded: true`) reembolsa el pedido; uno parcial crea `order_partial_refund`; prueba de conformidad |
| 291 | ambos hubs · límites de peticiones | Un reloj atrasado (NTP) vaciaba el cubo y dejaba fuera a un cliente honrado ese mismo tiempo; en PHP sin APCu, peticiones paralelas desde una dirección leían el mismo cubo y pasaban juntas | El tiempo transcurrido nunca es negativo en ningún hub; PHP lee y escribe el cubo en una transacción con bloqueo (80 peticiones paralelas con un límite de 20: pasan exactamente 20) |
| 292 | rules · `formatMoney` | -0,5 se mostraba "-0.00"; NaN se mostraba "NaN" | Sin signo menos en el cero; NaN e Infinity lanzan un error |
| 293 | net · WebRTC | Un candidato mal formado enviado antes de la oferta paraba el bucle que los aplica, y la respuesta nunca se enviaba: la conexión no se abría. Los candidatos previos a la oferta se guardaban sin límite | Cada candidato por separado; como mucho se guardan 64 |
| 294 | client · `VirtualJoystick` | Cambiar de app o pestaña a mitad de un arrastre puede no entregar nunca el `pointerup`: el personaje seguía andando | Se suelta con `blur`, como ya hacía el teclado |
| 295 | docs · README | Una valla de código suelta convertía en código todo lo que seguía a "Quick start" en GitHub; al README en español le faltaban el ejemplo y la estructura | Arreglado; los dos README tienen las mismas secciones |
| 296 | ambos hubs · revocaciones en edges | Cada consulta pedía las revocaciones desde el último *intento*: tras una caída del hub principal de más de un minuto, los baneos hechos durante ella nunca llegaban al edge (sus tickets seguían valiendo hasta caducar) | Desde la última respuesta recibida, con el reloj del propio hub principal; test con una caída de cinco minutos |
| 297 | rules · crafteo | Una cantidad NaN o negativa en una receta se descartaba sin avisar: `needs: { iron: NaN }` fabricaba gratis | Se comprueba cada cantidad: `invalid` |
| 298 | ambos hubs · subastas | Una puja podía entrar tras el final de una subasta aún no liquidada (en PHP, la limpieza y la puja son consultas distintas) | Se rechaza pasado `ends` (`expired`); la comparación atómica de PHP incluye `ends > now` |
| 299 | ambos hubs · cabeceras | Node no enviaba `X-Content-Type-Options: nosniff` (PHP sí); PHP anunciaba su versión en `X-Powered-By` | Las mismas cabeceras en los dos; `X-Powered-By` eliminada |
| 300 | hub (Node) · webhook de Stripe | Un secreto de webhook vacío o un cuerpo que no es JSON respondían 500 | 401 y 400 |

Leído y sin nada que arreglar: la entrega de pedidos (una sola concesión por pedido con webhooks simultáneos), semillas y reclamaciones de botín, ramas de sesiones sin conexión, partidas y nombres de personajes, inventarios y apilado, los cursores de la bandeja del chat, la espera progresiva y la parada de `HubSignaler`, el volumen por proximidad de la voz, la interpolación, las instantáneas del ECS, los límites de la búsqueda de caminos, los permisos de la instantánea del hub de desarrollo, las comprobaciones de certificados del App Store, los paquetes de réplica (`__proto__` rechazado), la documentación EN/ES (mismos títulos y tablas en cada página) y los enlaces relativos de los documentos raíz.

## Pasadas octogésimo primera a centésima: los rincones de la economía, las señales de moderación, la librería de confianza

Veinte ángulos: la tabla de la API frente a las 99 rutas, los códigos de error, intercambios y bloqueos, los recibos de economía de varios pasos, la tienda, los contenedores, los informes, las marcas de sesiones sin conexión, la visibilidad del libro de cuentas y de las posesiones, los amigos, las entradas de rollback, drand, las fianzas, el sorteo de tribunales, i18n, la rejilla AOI, las migraciones de base de datos, cada tipo de marca de administración, la restauración de instantáneas y el netplay entre jugadores.

| # | Parte | Encontrado | Arreglo |
|---|---|---|---|
| 301 | hub · códigos de error | `economy_overflow` figuraba como error HTTP pero solo es una marca de administración; `internal`, `not_installed`, `php_8.3_required` y el `timeout` del cliente se respondían pero no estaban en el tipo ni en la documentación | Tipo y las dos tablas de errores completos; `npm run docs:check` falla ahora si un hub responde un código que no está tipado y documentado en los dos idiomas |
| 302 | ambos hubs · intercambios | Un jugador bloqueado podía seguir enviándote ofertas (pedirte 1 de oro no le costaba nada: hasta 50 abiertas a la vez) | Bloqueado en cualquier sentido parece una cuenta desconocida (`not_found`); prueba de conformidad |
| 303 | hub (Node) · recibos de economía | Un recibo `transact` o `consume` que nombraba un objeto dos veces fallaba a mitad: se cobraban las monedas y se destruía el primer objeto, y el resto no se aplicaba (PHP acertaba) | Un uid repetido cuenta una vez; prueba de conformidad (todo o nada) |
| 304 | ambos hubs · informes | Cada informe `dissent` creaba una marca de administración, también desde cuentas sin reputación y en cada repetición: unas pocas cuentas nuevas podían llenar la lista y expulsar las marcas reales | Solo una marca para un desacuerdo que cuenta (con reputación) y es nuevo; prueba de conformidad |
| 305 | ambos hubs · sincronización sin conexión | Reenviar la misma sesión divergente creaba una marca `offline_branch` cada vez (la misma inundación de marcas) | Una por rama nueva; prueba de conformidad |
| 306 | trust · `BondLedger` | Los depósitos que pasaban de 2^53 − 1 en total se redondeaban sin avisar | `RangeError` |
| 307 | trust · `selectTribunal` | Un nodo repetido, o dos claves de una misma cuenta, podían ocupar dos asientos: el hub rechaza ese tribunal (una cuenta por asiento), así que nunca llegaba al quórum | Un asiento por nodo y por cuenta |
| 308 | client · i18n | `<html lang>` solo se ponía tras un cambio de idioma, no al empezar | Se pone al empezar |
| 309 | mesh · `Netplay` | Las entradas de los demás jugadores llegaban al `step` del juego sin comprobar: un jugador con fallos u hostil podía meterle cualquier cosa | Opción `isInput`: una entrada que no la cumple se ignora, como si no hubiera llegado; documentada |

Leído y sin nada que arreglar: la tabla de la API (todas las rutas documentadas), la tienda y los objetos únicos, la profundidad y los bloqueos de los contenedores, la visibilidad del libro de cuentas y de las posesiones, los límites de amigos, los límites de entradas de rollback y réplica, la verificación de drand, la rejilla AOI (NaN y radios amplios), el resto de tipos de marca (solo las crean jueces, webhooks o el staff). El test de migración ahora también borra y vuelve a crear columnas, en SQLite, PostgreSQL y MariaDB.

## Pasadas centésimo primera a centésimo vigésima: otros métodos

Leer el código encuentra cada vez menos, así que estas veinte pasadas han usado otras herramientas: la prueba diferencial Node contra PHP con 150 semillas (antes 12) en las tres bases de datos, las tormentas de concurrencia cinco veces en cada base de datos y la suite completa tres veces (buscando carreras intermitentes), un mapa de cobertura y la revisión de cada bloque que ningún test tocaba, TypeScript más estricto (`noUncheckedIndexedAccess`, código sin usar), lint con tipos (promesas sin esperar o mal usadas), el benchmark, la prueba de carga multiproceso contra Node y PHP + MariaDB, el fuzzer de la librería con 50.000 rondas por punto de entrada, `npm audit` y los avisos pedantes de Clippy en el núcleo nativo.

| # | Parte | Encontrado | Arreglo |
|---|---|---|---|
| 310 | tests · diferencial | A partir de unas 12 semillas daba diferencias falsas con una base de datos PHP de larga vida: una parcela única comprada en una ejecución anterior, y anuncios de ejecuciones anteriores llenando la primera página del mercado | Los dos hubs empiezan con la misma tienda y el mercado se lee página a página: 150 semillas × 40 operaciones coinciden en SQLite, PostgreSQL y MariaDB |
| 311 | core · aritmética entera | `applyBp` y `lerpBp` multiplicaban en coma flotante (una unidad de error por encima de 2^53, como #283); `ipow` con exponente negativo devolvía 1; `isqrt(NaN)` devolvía NaN | División exacta por encima de 2^53, también con negativos; `RangeError` para lo que no tiene respuesta entera |
| 312 | mesh · `PeerLinks` | Una conexión que nunca se abría (una llamada sin saludo después) guardaba su hueco para siempre: con una docena nadie más podía conectarse | `openTimeoutMs` (20 s): se libera el hueco; documentado junto a los ataques de aislamiento |
| 313 | TypeScript | Con `noUncheckedIndexedAccess` y las comprobaciones de código sin usar, el código ya estaba limpio salvo un campo sin usar (`RtcPeer` guardaba entero su objeto de opciones) | Las opciones quedan activadas, así que el código nuevo tiene que cumplirlas |
| 314 | prueba de carga | Desde una sola máquina fallaba sin avisar (100 jugadores comparten dirección y el hub rechazaba casi todos los registros) y mostraba 0 jugadores sin decir por qué | Explica el motivo y cómo ejecutarla (`RATE=1000000 BCRYPT_COST=8`); la documentación también, y que cada inicio de sesión cuesta un bcrypt en el único hilo del hub Node |
| 315 | hub (Node) · inicio con Google | La ruta no tenía ningún test, y no podía tenerlo (el verificador siempre descargaba las claves de Google) | Opción `verifyGoogle`; test de usuarios nuevos y que vuelven, sin fusión con una cuenta de email, la regla del email, baneos y mantenimiento |
| 316 | rules · eventos | Un inicio o un final NaN creaba un evento que nunca ocurría, sin avisar | Se rechaza al definirlo |
| 317 | world · `TileMap` | Una posición dentro de una casilla (2,5, 3,7) leía `data[2.5]`: el centro de un suelo contaba como muro | La casilla en la que está la posición |

Ejecutado y sin nada que arreglar: las tormentas (75 ejecuciones), la suite completa (3 × 381 tests), el lint con tipos, el fuzzer de la librería (50.000 rondas, 0 problemas), la prueba de carga (Node: 100/100 jugadores, 115.400/115.400 paquetes, 0 errores; PHP + MariaDB: 100/100, 100.000/100.000, 0 errores), el benchmark, `npm audit` (0 vulnerabilidades en lo que se publica; el aviso de desarrollo es #228) y las conversiones que señala Clippy en el códec de deltas (todas acotadas y fuzzeadas contra TypeScript). La cobertura mostró además que borrar a un vendedor o a un pujador en una subasta no tenía test en ningún hub: ahora es una prueba de conformidad (estaba bien).

## Pasadas centésimo vigésimo primera a centésimo cuadragésima: caídas, fugas, mutaciones

Más métodos: todas las suites de PHP otra vez con todos los avisos y deprecaciones activados (`error_reporting=-1`) y leyendo los registros; búsqueda de promesas rechazadas sin capturar en cada ejecución de tests; una prueba de resistencia del hub Node (12 rondas de 2.000 peticiones variadas, una hora de reloj entre rondas); todas las expresiones regulares revisadas contra el retroceso catastrófico; pruebas de mutación a mano (14 comprobaciones de seguridad quitadas de una en una en Node y 8 en PHP, para ver si algún test lo nota); HTTP crudo y malformado enviado directamente al servidor Node; y cada promesa lanzada sin esperar en las librerías.

| # | Parte | Encontrado | Arreglo |
|---|---|---|---|
| 318 | hub-php · webhook de Stripe | Un cuerpo firmado que no es JSON respondía `received` (Node: 400 desde #300) | 400 en los dos |
| 319 | ambos hubs · nombres | Se podían mezclar latino, griego y cirílico en un nombre de personaje o de gremio: "Аdmin" con una А cirílica pasaba por "Admin" (o por el nombre de un GM) | Sin mezclarlos en un mismo nombre (con CJK, árabe… se siguen combinando); prueba de conformidad; documentado |
| 320 | tests · subastas | Prueba de mutación: quitar la comprobación de "dinero suficiente para pujar" en Node no rompía ningún test (PHP tiene una segunda comprobación en la transacción) | Una prueba de conformidad puja ahora con dinero insuficiente en los dos hubs |
| 321 | hub (Node) · `toNodeHandler` | **Una sola petición tumbaba el hub Node entero**: una cabecera Host con un espacio, una petición `TRACE` o un cuerpo cortado a la mitad lanzaban un error fuera de cualquier manejador, y una promesa rechazada sin capturar termina el proceso | Nada que envíe un cliente puede salir de ahí como error: 400 para lo que no se puede leer, la ruta leída sin la cabecera Host; un test envía cada caso por un socket crudo |
| 322 | ejemplos · `mini-server.ts` | Lo mismo en el ejemplo que la gente copia: un cuerpo que no es JSON tumbaba el servidor | Capturado, y también la lectura del cuerpo |
| 323 | net · clientes WebSocket y WebTransport | `close()` durante la espera antes de reconectar: reconectaba igualmente (y WebTransport podía revivir si se cerraba mientras conectaba) | Se comprueba al saltar el temporizador y tras el saludo |
| 324 | docs · opciones del hub | `verifyGoogle`, `hooks`, `now` y `fetch` faltaban en la tabla de opciones | Documentadas en los dos idiomas; `npm run docs:check` falla ahora si falta cualquier opción de `createHub` |
| 325 | ejemplos, docs · tiempos del servidor Node | Node espera 5 minutos por una petición por defecto: un cliente que envía un byte cada vez ocupaba hasta 512 KiB por conexión todo ese tiempo | Los servidores de desarrollo y edge dan 30 s a una petición (10 s a las cabeceras); documentado |
| 326 | sdk · Web Storage | Un `localStorage` que lanza errores (lleno, desactivado, algunas ventanas privadas) hacía fallar el inicio de sesión aunque el hub lo hubiera aceptado | Las lecturas y escrituras que fallan se omiten: el juego sigue y olvida al recargar |
| 327 | sdk · `AssetLoader` | Una caché que falla al guardar (llena) contaba como descarga fallida: se probaba el siguiente espejo y el archivo fallaba en todos | Los errores de la caché nunca hacen fallar una carga |
| 328 | net, mesh, hub · promesas sin esperar | `Negotiator.offer()` sobre una conexión ya cerrada, un manejador de estado que falla en `HubSignaler` y el `cancel()` de un lector de cuerpo podían ser promesas rechazadas sin capturar (en Node: el proceso se para) | Cada una capturada |

Ejecutado y sin nada que arreglar: los registros de PHP con `error_reporting=-1` tras cada suite y fuzzer en las tres bases de datos (0 avisos, notices o deprecaciones); las ejecuciones de tests (ningún rechazo sin capturar); la prueba de resistencia (memoria plana en 21 MB durante 24.000 peticiones y 12 horas de reloj; se queda como `examples/bench/soak.ts`); las expresiones regulares (la regla del email responde en menos de 0,2 ms con entradas hostiles); 21 de las 22 mutaciones las detectó un test, y la última la segunda comprobación de PHP; el router y la validación de mensajes.

## Pasadas centésimo cuadragésimo primera a centésimo sexagésima: las uniones reales

La ronda anterior enseñó que el peor fallo estaba donde no llegaba ningún test: el servidor real. Esta ronda prueba las uniones reales: la suite de conformidad completa a través de un servidor HTTP real de Node y de un hub edge real por sockets; HTTP malformado enviado en crudo a los dos hubs; la librería `ws` con mensajes enormes; **dos páginas reales de Chrome** (Chrome sin interfaz, que había en esta máquina) que se registran con el SDK, se encuentran a través del hub y hablan por WebRTC, contra el hub Node y el hub PHP, en un origen seguro y en uno HTTP sin cifrar, y en una llamada de voz con micrófonos simulados; recargas de página (sobreviven la sesión, la clave del dispositivo, la semilla del botín y la partida); y el hub PHP desplegado **bajo Apache 2.4 con mod_php y el `.htaccess` incluido**, como en un hosting compartido, con las suites de conformidad y de entradas hostiles pasando a través de él.

| # | Parte | Encontrado | Arreglo |
|---|---|---|---|
| 329 | ambos hubs · HEAD | `HEAD /v1/health` respondía 404: los balanceadores y los monitores de disponibilidad darían el hub por caído | HEAD se responde como GET; prueba de conformidad |
| 330 | net · `WsServerTransport` | La librería `ws` guarda un mensaje entero antes de que veamos su tamaño, hasta su propio `maxPayload`: 100 MiB por defecto. Un servidor creado sin `maxPayload` dejaba que cualquier cliente le hiciera guardar 100 MiB por mensaje | Nuestro límite se pone en el servidor `ws` (lo lee en cada conexión); un test con `ws` real envía 1 MiB y se cierra con 1009 |
| 331 | hub · `HubClient` detrás de Apache | Apache responde a una barra codificada o a un porcentaje mal formado con su propia página HTML 404/400 antes de que PHP actúe; `HubClient` lo llamaba `unknown` | Un 4xx que no es JSON se lee por su código (`not_found`, `bad_request`, `too_large`…); la suite de rutas hostiles admite los rechazos del propio servidor web; documentado |
| 332 | hub-php · archivo del faro | La cadena de hashes del faro (todos los valores futuros del faro) se escribía legible por todos, y el instalador ponía `data_dir` junto a `config.php` en lugar de en `data/`, que nunca se sirve | Se escribe solo para el dueño (0600) y se renombra a su sitio, los archivos antiguos se corrigen; el instalador elige `data/` |
| 333 | hub-php · archivo SQLite | PDO crea la base de datos con la umask del proceso (a menudo legible por todos): otras cuentas de un hosting compartido podían leer los hashes de las contraseñas | `migrate()` la deja solo para el dueño (esquema 21, así que las instalaciones existentes lo reciben al actualizar) |
| 334 | docs · voz | No se decía que los navegadores solo dan el micrófono a páginas HTTPS | Dicho, con lo que se ha probado (todo lo demás funciona con HTTP sin cifrar) |

Ejecutado y sin nada que arreglar: la suite de conformidad por sockets reales (con un hub edge que descarga los baneos por HTTP); 413 para cuerpos de más de 512 KiB con y sin longitud, troceados o no, en los dos hubs; peticiones de comprobación previa (preflight); `Expect: 100-continue`; la página de la demo en Chrome (ningún error en consola); dos páginas de Chrome conectadas e intercambiando mensajes a través del hub Node, del hub PHP + PostgreSQL y desde un origen HTTP sin cifrar (sin `crypto.subtle`); una llamada de voz entre dos páginas de Chrome; tres recargas con la misma cuenta, una sola clave de dispositivo, la misma semilla de botín sellada y la partida; bajo Apache, `config.php`, `data/`, `src/`, `.htaccess` y sus variantes codificadas responden 403, los archivos que escribe el hub no se sirven, pasan la suite de conformidad, las de entradas hostiles y las tormentas, y no se registra ningún aviso de PHP. Nuevo: `npm run e2e:browser` (en la CI) y `examples/browser/e2e/`.

## Pasadas ciento sesenta y uno a ciento ochenta: antes de un juego real

La última ronda antes de un juego real: lo que encuentran jugadores e instaladores y ningún test unitario. Una conexión **solo por relé TURN** (coturn, `privacy: 'relay'`, comprobada en las propias estadísticas de Chrome); **el hub caído en mitad de la partida** y su vuelta; controles táctiles con emulación de móvil; toda la suite en **Node 20** (la versión más antigua que soportamos, en la CI); el hub PHP bajo **Apache con MariaDB**; una clasificación con 50.000 jugadores; y los paquetes **tal como los publicaría npm**, instalados en un proyecto vacío y comprobados como lo haría un juego de navegador y un servidor.

| # | Parte | Encontrado | Arreglo |
|---|---|---|---|
| 335 | net · `WebSocketClient` en Node 20 | Node 20 no tiene `WebSocket` global: el cliente lanzaba un `ReferenceError` sin más, y los tests que lo usan habrían fallado en el trabajo de Node 20 de la CI | Un error claro que dice que se pase `WebSocketImpl` (`ws`); los tests pasan uno; documentado en los dos idiomas |
| 336 | hub (Node) · clasificaciones | Cada lectura ordenaba la clasificación entera: 16 ms del único hilo para 50.000 jugadores, así que unas pocas lecturas por segundo frenaban todas las peticiones | Se guardan los 100 mejores hasta la siguiente puntuación, hallados en una pasada sin ordenar todo: 0,9 ms; un test comprueba el orden, los empates, las clasificaciones donde gana el menor y el refresco tras una puntuación nueva |
| 337 | net · tipos publicados | Los tipos nombraban `node:http` y `Buffer`: un juego de navegador que importara `net`, `mesh` o `sdk` no compilaba sin `@types/node` | La parte de servidor de `ws` se tipa por forma (`UpgradeRequest`, `Uint8Array`); comprobado instalando los paquetes empaquetados en un proyecto vacío. Queda documentado que un proyecto de servidor necesita la lib `DOM` para los tipos de WebRTC |
| 338 | paquetes · tarballs de npm | Los paquetes se publicaban sin el archivo `LICENSE` del MIT (la licencia pide que acompañe a cada copia) y sin `engines` | Cada tarball lleva ahora `LICENSE` (copiado al empaquetar) y `engines: node >=20` |
| 339 | tests · concurrencia | La tormenta de la App Store fallaba contra un hub sin App Store configurada (como la mayoría de instalaciones reales) | Se salta cuando el hub no ofrece ese proveedor |

Ejecutado y sin nada que arreglar: dos páginas de Chrome conectadas solo por TURN (los dos extremos `relay`); el hub parado 8 segundos en mitad de la partida, los jugadores siguieron intercambiando mensajes y, al volver, un recién llegado llegó a los dos; el joystick táctil con emulación de móvil; toda la suite, los ejemplos y la build en Node 20; la suite de conformidad, las suites de entradas hostiles y las tormentas bajo Apache + MariaDB sin ningún aviso de PHP; la clasificación de PHP (una consulta con índice); los 12 paquetes empaquetados instalados en un proyecto vacío (se importan y funcionan). Nuevo: `npm run e2e:browser` también ejecuta la caída del hub, y un relé TURN cuando se define `TURN`.

## Pasadas ciento ochenta y uno a doscientos: otros servidores, otras versiones, otros juegos

Donde una instalación real difiere de la nuestra: **PHP 8.4 y 8.5** (ejecutado mediante PHP compilado a WebAssembly, con `sodium_compat`, en PHP puro, en lugar de la extensión sodium, y toda la suite de conformidad con todas las pruebas opcionales), **Node 24**, un hosting con `open_basedir`, funciones desactivadas y 32 MB de memoria, **el instalador web** bajo Apache en una copia nueva, los permisos de los archivos SQLite, **dos juegos en un mismo origen** (como en itch.io), y lo que el borrado de una cuenta deja en sitios públicos.

| # | Parte | Encontrado | Arreglo |
|---|---|---|---|
| 340 | ambos hubs · borrado de cuenta | Las puntuaciones de una cuenta borrada seguían en las clasificaciones públicas, mientras la documentación decía que su id solo quedaba en recibos y pedidos | Las puntuaciones con el id de la cuenta o con cualquiera de sus claves se borran con ella; prueba de conformidad; documentado en los dos idiomas |
| 341 | hub-php · PHP 8.5 | `curl_close()` está obsoleta en PHP 8.5: un aviso de obsolescencia en cada petición saliente (Stripe, App Store, Google Play, login de Google, edges). La CI solo probaba 8.3 y 8.4, y nunca miraba el log de PHP | Quitada (no hace nada desde la 8.0); `$http_response_header` se lee con su sustituta de la 8.4 cuando existe; la CI prueba también la 8.5 y **falla si el log de PHP tiene cualquier aviso, notice u obsolescencia** |
| 342 | hub-php · instalador web | Aceptaba cualquier ruta de SQLite: un archivo `.php`, o uno dentro de `public/`, lo serviría el servidor web (un `.db` ahí se descargaba con todos los hashes de contraseñas; uno `.php` se ejecutaba). Quien llegara primero al instalador de un hub recién subido podía meter código PHP en él con un nombre visible y ejecutarlo en la cuenta del hosting | Solo un archivo `.db`/`.sqlite` en una carpeta existente fuera de `public/`; la documentación dice que se instale nada más subirlo, y qué hacer si lo hizo otro |
| 343 | hub-php · `-wal`/`-shm` de SQLite | La conexión que ejecuta `migrate()` los abre antes de dejar el archivo solo para el dueño: conservaban la umask (legibles por todos, con las escrituras recientes) mientras hubiera conexiones abiertas | También solo para el dueño (esquema 22, así que las instalaciones existentes lo reciben) |
| 344 | sdk · varios juegos en un origen | Todos los juegos usaban el prefijo `m2p` por defecto: dos juegos en un mismo origen (itch.io sirve todos los juegos HTML desde uno) cerraban la sesión del otro, y uno podía enviar el registro offline del otro a su propio hub, donde la partida de un jugador honrado no pasaría la verificación | El primer juego conserva `m2p`; un juego con otro hub recibe `m2p@<host del hub>` y lo avisa en la consola; `namespace` sigue eligiendo; test y documentación |
| 345 | tests · e2e en navegador, caída del hub | Fallaba de vez en cuando: el sondeo en curso cuando el hub se para se corta (no se rechaza) y contaba como error de la página | Los dos son esperables durante la caída; tres ejecuciones seguidas pasan |

Ejecutado y sin nada que arreglar: la suite de conformidad con todas las pruebas opcionales en PHP 8.4 y 8.5 (Stripe, App Store y Google Play contra los simuladores) y 80 de los 82 tests de la suite (los otros dos son tormentas de concurrencia que agotan el tiempo porque ese servidor de pruebas atiende una petición a la vez); el test de migración en 8.4 y 8.5; toda la suite de TypeScript y los ejemplos en Node 24 sin avisos de obsolescencia (Node 24 añadido a la CI); el hub PHP con `open_basedir`, con `exec`, `putenv`, `set_time_limit` e `ignore_user_abort` desactivadas y con `memory_limit=32M` (conformidad, entradas hostiles, el fuzzer de cuerpos); el instalador web bajo Apache (comprobaciones de requisitos, CSRF, `config.php` y `data/hub.db` solo para el dueño y respondidos con 403); los números no seguros en puntuaciones los rechazan los dos hubs por igual.

## Pasadas doscientos uno a doscientos veinte: los arreglos temporales, los servidores delante, las máquinas pequeñas

Los dos overrides de dependencias, ahora escritos con cuándo pueden irse; el hub PHP detrás de **nginx + PHP-FPM** (como en un VPS o una Raspberry Pi); qué haría un PHP de 32 bits; `toNodeHandler` como adaptador general; y los paquetes empaquetados comprobados como un juego de navegador **sin `@types/node`**, cosa que `npm run check:packages` no hacía.

| # | Parte | Encontrado | Arreglo |
|---|---|---|---|
| 346 | hub · tipos publicados | Los tipos de `@mesh2play/hub` importaban `node:http` (por `toNodeHandler`): un juego de navegador que importara `HubClient`, o el SDK, no compilaba sin `@types/node`. `check:packages` instalaba `@types/node`, así que nunca lo vio | `toNodeHandler` se tipa por forma (`NodeRequestLike`, `NodeResponseLike`; los objetos propios de Node siguen encajando); `check:packages` también comprueba la app de navegador solo con la lib DOM |
| 347 | hub · `toNodeHandler` | Dos cabeceras `Set-Cookie` de un manejador (una ruta propia del juego con una cookie de sesión y otra CSRF) se unían en una sola cabecera rota | Cada una se envía por separado; un test por un socket real |
| 348 | hub-php · PHP de 32 bits | Nada rechazaba un PHP de 32 bits (Raspberry Pi OS de 32 bits, algunos hostings antiguos): ahí los tiempos en milisegundos y los saldos de hasta 2^53 se desbordan a decimales, así que sesiones, dinero y límites fallarían sin ningún error | El hub responde 500 `php_64bit_required` y el instalador muestra el requisito; documentado en los dos idiomas |
| 349 | tests, docs · nginx | El fuzzer de cabeceras contaba como diferencia entre hubs la página 400 propia de nginx para una cabecera de más de 8 KiB | Se lee como el rechazo del servidor de delante (como el de Apache en la suite de rutas); la guía del hub incluye un bloque `server` de nginx + PHP-FPM probado |
| 350 | build · overrides de dependencias | El override `vitepress` → `vite` 6 no tenía el motivo apuntado (el `esbuild` de vite 5 deja que cualquier web lea el servidor de desarrollo, GHSA-67mh-4wv8-2f99), y nada avisaría de cuándo podía irse cada override | `scripts/check-overrides.mjs` (en `npm run docs:check`) lista cada override con su motivo y falla, con los pasos para quitarlo, en cuanto uno deja de hacer falta o aparece uno nuevo sin entrada; el adaptador de `typedoc` tiene un README en los dos idiomas y una cabecera que explica cómo quitarlo; CONTRIBUTING y la guía de contribución lo explican |

Ejecutado y sin nada que arreglar: toda la suite de conformidad con todas las pruebas opcionales, los 82 tests de la suite, los cuatro fuzzers y las tormentas a través de nginx + PHP-FPM, sin avisos de PHP; el hub PHP bajo Apache otra vez tras los cambios; un hub Node con 20.000 cuentas y guardados (una instantánea de 12,6 MB en 163 ms, restaurada en 0,8 s, 190 MB de memoria); ninguna cuenta con hora local en ningún hub (todo en UTC); `npm audit`: 0. No se ha podido aquí: una build ARM64 del núcleo nativo (el target de Rust no se puede descargar en este entorno); el código JavaScript y PHP no tiene nada específico de la arquitectura.

## Pasadas doscientos veintiuno a doscientos cuarenta: nombres de jugadores, otros runtimes, relojes

Nombres escritos en los alfabetos del mundo, comparados entre los dos hubs; el hub de Node bajo **Bun**, **Deno** y **workerd** (Cloudflare Workers, ejecutado en local con Miniflare); y **relojes que van mal**: un hub edge 10 minutos adelantado o atrasado respecto al principal (el edge PHP con `faketime`), un reloj atrasado de golpe, y un jugador que cambia la hora del dispositivo.

| # | Parte | Encontrado | Arreglo |
|---|---|---|---|
| 351 | ambos hubs · nombres | Un nombre solo podía tener letras, dígitos, espacios, `_` y `-`, sin marcas combinadas: **se rechazaban los nombres en hindi, bengalí, tamil y árabe** (निखिल, ঋত্বিক, தமிழ், محمّد), y también "José" escrito con la tilde aparte | Hasta 3 marcas por letra (más es texto "Zalgo" que se dibuja encima de la pantalla), ninguna tras una letra latina, griega o cirílica (un segundo "José" idéntico a la vista); `HubClient` envía los nombres en NFC; prueba de conformidad, la misma regla en PHP |
| 352 | docs · nombres | La receta de personajes decía que los nombres eran únicos "sin distinguir mayúsculas de la A a la Z": los dos hubs no distinguen mayúsculas en ningún alfabeto ("élène" tras "ÉLÈNE"), como se ha comparado aquí entre ellos con nueve pares difíciles | Dicho como es, en los dos idiomas |
| 353 | docs · Cloudflare Workers | La documentación decía `export default { fetch: hub.fetch }`. Cloudflare ejecuta un Worker en muchos aislados y los para cuando quiere: cada uno tendría sus propias cuentas y salas, y las olvidaría | `examples/server/cloudflare-worker.ts`: el hub en un único Durable Object que guarda una instantánea en su almacenamiento (en trozos, en una transacción) 5 s después de un cambio; probado en workerd: la suite de conformidad pasa y una cuenta creada antes de un reinicio inicia sesión después; la documentación explica por qué |
| 354 | ambos hubs · reloj del edge | Un edge con el reloj desviado más de 60 s del hub principal (una máquina pequeña sin NTP) veía rechazadas todas sus peticiones de revocaciones: dejaba de enterarse, sin avisar, de baneos y borrados | El edge firma con la hora del hub principal, que aprende de `/v1/health` tras un rechazo, y registra cuánto se desvía; el hub principal conserva las revocaciones 5 minutos más que la vida de un ticket; probado 10 minutos adelantado y atrasado en los dos hubs |
| 355 | ambos hubs · reloj atrasado | Un edge cuyo reloj iba hacia atrás esperaba a que se pusiera al día antes de volver a consultar; el edge PHP mantenía un estado de mantenimiento que había copiado, y se perdía baneos, durante todo lo que se hubiera movido el reloj | Un intervalo negativo cuenta como "toca"; tests |
| 356 | sdk · reloj del jugador | El bloqueo de una sola pestaña del registro offline se escribe hasta ahora + 15 s: si el jugador atrasaba una hora el reloj del dispositivo, el juego decía durante una hora que otra pestaña estaba jugando | Un bloqueo que termina más de 15 s en el futuro está caducado; test |

Ejecutado y sin nada que arreglar: el hub de Node bajo Bun 1.4 y Deno 2.9 (la suite de conformidad, las suites de entradas hostiles, las tormentas y tres fuzzers) y en workerd; las mayúsculas y minúsculas de los nombres comparadas entre los hubs (sigma final griega, cheroqui, dígrafos dz, İ con punto); `npm audit`: 0. No se ha podido aquí: Firefox y Safari (no se puede descargar ninguna build en este entorno), así que las pruebas de navegador solo se ejecutan en Chrome.

## Pasadas doscientos cuarenta y uno a doscientos sesenta: los últimos ángulos

Los ángulos que quedaban: texto de derecha a izquierda y los caracteres invisibles que necesitan otras escrituras; accesibilidad; **redes malas** (50 % y 80 % de pérdida, un segundo sin ningún paquete cada cinco segundos, picos de latencia de medio segundo) con el netcode de rollback; y **muchos jugadores a la vez**: 200 jugadores con WebRTC y HTTP reales contra el hub PHP con MariaDB y con PostgreSQL, todos desde una misma dirección, como un colegio o una operadora móvil.

| # | Parte | Encontrado | Arreglo |
|---|---|---|---|
| 357 | ambos hubs · chat | El limpiador de texto cambiaba por espacios el unificador y el separador de ancho cero y las marcas izquierda/derecha: **las palabras en persa, los conjuntos de las escrituras índicas y las familias de emoji (👨‍👩‍👧) salían rotos**; una marca de orden de bytes pasaba | Esos cuatro se conservan (no pueden reordenar el texto como los overrides, que se siguen quitando), U+FEFF se quita; prueba de conformidad |
| 358 | client · idiomas de derecha a izquierda | `createI18n` ponía `<html lang>` pero no `<html dir>`: las páginas en árabe, hebreo, persa y urdu seguían de izquierda a derecha | `dir` sigue al idioma; test |
| 359 | client · lectores de pantalla | `translateDom` traducía textos y placeholders pero no `aria-label`, `title` ni `alt`, así que un botón con icono se leía en el idioma original; el dibujo del joystick se anunciaba | `data-i18n-aria-label`, `-title`, `-alt`; el joystick lleva `aria-hidden`; tests y documentación |
| 360 | sync · netcode de rollback | **Mientras una pantalla esperaba a un par lento (un stall), reemplazaba la entrada que ya había enviado para ese tick**: simulaba la nueva mientras el par se quedaba con la primera, y las pantallas se separaban con jitter. La comprobación de desincronización lo ocultaba arreglándolas cada segundo | Vale la primera entrada de cada tick; un test nuevo juega 900 ticks con 50 % y 80 % de pérdida, un túnel de tren y picos de latencia y exige **ninguna desincronización** (falla sin el arreglo) |
| 361 | ambos hubs · límite de peticiones | 120 peticiones por minuto **por dirección** para todo: los jugadores detrás de una misma dirección (una casa, un colegio, la dirección compartida de una operadora móvil) compartían un límite y se les rechazaba | Con sesión iniciada, el límite es por cuenta (se comprueba antes la firma del token), con un techo de 64 veces eso por dirección; las peticiones anónimas (registro, inicio de sesión, health) y los tokens falsos siguen por dirección; igual en los dos hubs, comprobado en SQLite, MariaDB y PostgreSQL |
| 362 | hub-php · PostgreSQL con carga | **Con 200 jugadores el hub con PostgreSQL dejaba de responder** (ni `/health`; 0 de 200 conectados): cada petición bloqueaba la misma fila del límite durante varios viajes de ida y vuelta y esperaba a escribir en disco, y cada señal y cada anuncio borraban las filas caducadas recorriendo la tabla entera | Un UPDATE condicional por cubo (atómico, bloqueado durante una sola sentencia); el estado que no vale nada tras una caída (límites, presencia, asientos, señales) confirma sin esperar al disco en PostgreSQL (`SET LOCAL synchronous_commit`), el dinero nunca; las limpiezas de vez en cuando, con índices (esquema 23), y las lecturas se saltan lo caducado. **200 de 200 jugadores conectados, 100 % de paquetes entregados, 0 errores** |
| 363 | hub-php · long-poll | Con `signal_wait_max` activado, las consultas en espera podían ocupar todos los procesos de PHP | Como mucho `signal_wait_slots` esperan a la vez (2 por defecto; ponlo unos pocos por debajo de tus procesos); las demás responden al momento y el cliente consulta a su ritmo normal |

Ejecutado y sin nada que arreglar: nombres en árabe y hebreo (de derecha a izquierda) y los overrides bidireccionales en el chat (se siguen quitando); el netcode de rollback con 50 % y 80 % de pérdida, un túnel de tren y picos de latencia tras el arreglo; 200 jugadores en el hub PHP con MariaDB (conectados en 8 s, 100 % entregado, 0 errores) y con PostgreSQL tras el arreglo; el hub de Node otra vez bajo Bun, Deno y workerd. No se ha podido aquí: Firefox y Safari, una build ARM del núcleo nativo, redes móviles reales.

## Dónde termina esta revisión

Doscientas sesenta pasadas, 363 hallazgos, 360 arreglados en el código (con la última pasada de abajo: 261, 365 y 362) y 3 revisados sin nada que arreglar; ninguno abierto conocido. Las últimas rondas encontraron sus fallos donde el código se encuentra con el mundo: otras versiones de PHP y Node, otros servidores web, otros runtimes, otras escrituras, relojes que van mal, redes malas, muchos jugadores en una misma dirección. Ahí está también lo que queda, y una revisión aquí no puede alcanzarlo: un despliegue real en un hosting real con jugadores reales en dispositivos y redes reales (Firefox, Safari, móviles), y una **auditoría de seguridad independiente antes de que haya dinero real en juego**.

## La última pasada: todo una vez más

Lo que aún estaba al alcance: todo el código buscando restos (`TODO`, `any`, `@ts-ignore`: ninguno), las licencias de todo lo que instala un juego, la única herramienta sin test (`bin/archive.php`), las páginas que muestran secretos, y toda la matriz una vez más.

| # | Parte | Encontrado | Arreglo |
|---|---|---|---|
| 364 | hub-php · `bin/archive.php` | El archivador, que saca recibos de la base de datos, no tenía ningún test automático, y el archivo que escribe (todos los recibos e ids de jugador del periodo) lo podían leer otras cuentas de la máquina | `hub-php/tests/archive.php`, en la CI con las tres bases de datos: las filas del libro salen, los ids se quedan, el archivo es solo del dueño (ahora) y se lee con la raíz de Merkle que imprime, una segunda ejecución no tiene nada que hacer, y el registro de archivos del hub queda como estaba |
| 365 | hub-php · instalador | La página del instalador, que muestra el token de administrador una vez, se podía mostrar dentro del marco de otra web y quedarse en una caché | `X-Frame-Options: DENY`, una `Content-Security-Policy` con `frame-ancestors 'none'` y `Cache-Control: no-store` en las dos páginas |

Ejecutado y sin nada que arreglar: un archivo de 12.204 recibos reales de las ejecuciones de tests, cuya raíz de Merkle calcula igual el `MerkleTree` de TypeScript; un recibo archivado enviado de nuevo no se acredita dos veces; la conformidad y las suites pasan sobre la base de datos archivada; licencias: solo MIT, BSD-3-Clause (`bcryptjs`) y Apache-2.0, todas compatibles con la licencia MIT; toda la matriz (404 tests de TypeScript, conformidad en las tres bases de datos, las suites, los fuzzers, Chrome tres veces seguidas, Node 20, `npm audit`: 0).

**En esta última pasada no se ha encontrado ningún problema grave. Las revisiones quedan cerradas.**

## Después de publicar: las primeras ejecuciones en GitHub

El repositorio se hizo público y su CI se ejecutó por primera vez en las máquinas de GitHub: Node 20, 22 y 24; PHP 8.3, 8.4 y 8.5, cada uno con SQLite, MariaDB 11 y PostgreSQL 16 de las imágenes oficiales. Su configuración por defecto no es la de la máquina de las pasadas anteriores, y ahí aparecieron estos.

| # | Parte | Hallazgo | Arreglo |
|---|---|---|---|
| 366 | hub-php · idioma de PostgreSQL | **En una base PostgreSQL con un idioma lingüístico (`en_US.UTF-8`, el de la imagen oficial y el de muchos hostings), las listas de datos compartidos salían vacías y nunca se alcanzaba el límite de claves por espacio**: ese idioma ignora la puntuación y las mayúsculas al comparar, así que el rango `k < '<espacio>;'` no encontraba nada. Las pasadas anteriores usaban una base `C.UTF-8`, que compara byte a byte; el #172 arregló el mismo tipo de problema solo en MySQL | Las columnas de texto usan `COLLATE "C"` en PostgreSQL (byte a byte, como MySQL con `utf8mb4_bin`, SQLite y el hub de Node); las instalaciones existentes se convierten al actualizar (esquema 24); reproducido en una base `en_US.UTF-8` (falla antes, pasa después) y comprobada la actualización de una instalación antigua (126 columnas convertidas) |
| 367 | hub-php · MariaDB 11.6+ | Una fila cambiada por una petición en paralelo respondía `500`: MariaDB 11.6 activa por defecto `innodb_snapshot_isolation` y lo indica con el error 1020, que el hub no reintentaba | Se reintenta como un interbloqueo |
| 368 | hub-php · PHP 8.5 con MySQL | `PDO::MYSQL_ATTR_FOUND_ROWS` está obsoleta en PHP 8.5: un aviso en cada petición, en el registro de errores de cada hosting | `Pdo\Mysql::ATTR_FOUND_ROWS` donde existe y el nombre antiguo en PHP 8.3; el CI comprueba que no se registra ningún aviso |
| 369 | CI | La comprobación de cobertura de la documentación se ejecutaba antes de la compilación que lee; una combinación que fallaba cancelaba las demás y ocultaba su resultado; setup-php activaba Xdebug, cuyo aviso al arrancar hacía fallar la revisión del registro; acciones aún en Node 20 | Compilar primero, `fail-fast: false`, `coverage: none`, acciones en Node 24 |

Detectado por el CI antes de cualquier versión: una función auxiliar añadida para el #368 dejó una descripción sin su función (`check-doc-comments`), arreglado esa misma noche. Fuera de alcance aquí, como antes: Firefox, Safari, móviles y un hosting real con jugadores reales.

## Probando los ejemplos a mano

Los ejemplos por concepto se jugaron a mano en un navegador de escritorio, y cada cosa que no se sentía bien se rastreó hasta el ejemplo o la librería. El CI encontró dos más.

| # | Parte | Hallazgo | Arreglo |
|---|---|---|---|
| 370 | sync, mesh · rollback | **Con latencia, el otro jugador corría más allá de donde se paró toda la latencia, y después volvía de golpe.** El rollback predice una entrada que falta repitiendo la última, y `Netplay` no permitía cambiarlo | `Netplay` acepta `predict`, y `predict` recibe `ahead` (ticks desde la última entrada real de ese jugador): inventar unos pocos ticks y después suponer que se para. Medido a 200 ms en Chrome: 44 px de más con lo de siempre, 12 px inventando 0,1 s, 0 suponiendo que se para o dibujando desde el estado asentado; tests para cada uno |
| 371 | client · `InterpolationBuffer` | Si la siguiente posición llegaba tarde o se perdía, la entidad se congelaba hasta que llegara otra: tirones visibles en una red mala | `extrapolateMs`: seguir moviéndola a su última velocidad un tiempo acotado (por defecto 0, así que nada cambia si no se pide). Con un 60% de paquetes perdidos en Chrome: hasta 7 fotogramas congelados seguidos sin él, ninguno con él |
| 372 | ejemplos · respuestas del host | Una respuesta enviada al abrirse una conexión se perdía si el otro lado aún no escuchaba: la mochila de un jugador se quedaba vacía, 2 de cada 3 veces | La pantalla que necesita el estado lo pide, y vuelve a pedirlo cada segundo hasta que llega; el patrón se explica en la página del ejemplo |
| 373 | ejemplos · controles y chat | Las flechas movían un paso por pulsación y se paraban por la repetición del teclado; dos teclas no se combinaban. Un jugador silenciado por otros no se enteraba | Teclas mientras se mantienen, diagonales; tres mensajes filtrados silencian al remitente un minuto en esa pantalla y se lo dicen (silenciar a mano sigue siendo silencioso) |
| 374 | docs | Con un título largo, los botones de la demo bajaban debajo de él; la página del jefe de mundo llamaba bordes de sector a los cuadrados discontinuos (son áreas de interés) y no explicaba por qué un héroe sale en una sola pantalla | Título cortado con «…», botones a la derecha; texto corregido, cada panel dibuja su propia área de interés |
| 375 | auth · test | «Rechaza tokens manipulados» fallaba 1 de cada 256 veces: cambiaba el último carácter base64, cuyos bits bajos son relleno, así que a veces los bytes no cambiaban | El test cambia un carácter real de cada parte del token |

| 376 | net · WebRTC | **Un mensaje enviado justo cuando una conexión pasaba a `open` podía perderse** (visto en el CI, y después 2 veces en unas 45 en local): la cronología que ahora imprime la prueba en navegador mostró los dos lados abriéndose con milisegundos de diferencia, y los primeros mensajes del que abrió antes sin llegar nunca al otro | Los dos lados tienen que estar abiertos: cada uno lo anuncia por su canal fiable y espera a oír al otro antes de `open`; un par de la 0.3.0, que nunca lo anuncia, se da por abierto a los 1,5 s. Tests: enviar en el instante de `open` en los dos sentidos, y un par antiguo; la prueba en navegador pasó 30 veces seguidas después |
| 377 | ejemplos · duelo con rollback | Encontrado probando a mano: el duelo no se sentía fluido al lado de las otras demos. Dibujaba las reglas de 20 Hz tal cual (un salto visible cada 50 ms), cada fotograma rehacía la partida entera para mostrar el estado confirmado (más lento cada minuto), las correcciones saltaban, y empezaba con 200 ms de ida, un enlace intercontinental malo | Se dibuja entre los dos últimos ticks al ritmo de la pantalla, las correcciones se deslizan, la referencia avanza solo con los ticks nuevos; la barra va de 0 a 300 ms, empieza en 40 ms y nombra cada rango (mismo país, continente, otro continente); en español en las páginas en español. Comprobado en Chrome: el luchador se mueve en cada fotograma |
| 378 | tests · caída del hub en navegador | La prueba de caída falló una vez en el CI (Node 20) con todas las comprobaciones bien: la consulta en curso cuando se paró el hub terminó como `ERR_EMPTY_RESPONSE`, que no estaba en la lista de errores esperados (solo rechazada y reiniciada) | Conexión cerrada y respuesta vacía también se esperan mientras el hub está caído; cualquier otro error sigue haciendo fallar la prueba |
| 379 | sync · `InputRelay` | **Tras un tick tardío el relay se quedaba atrás para siempre**: `confirmNext()` avanza el reloj y confirma como mucho un tick por llamada, así que tras esperar `lateTicks` a un tick que faltaba nunca recuperaba, y todas las confirmaciones siguientes llegaban así de tarde (encontrado al añadir un retardo pequeño al duelo: los primeros ticks nunca se envían, y el modo mixto adivinaba más tiempo que el rollback normal) | `confirmDue()` confirma en orden todos los ticks listos una vez por tick del servidor; `confirmNext()` queda obsoleto. Tests: con `confirmDue` los pendientes se confirman de golpe, y con `confirmNext` se queda atrás. En Chrome a 40 ms el modo mixto ya rehace menos ticks que el rollback normal |
| 380 | ejemplos · duelo con rollback | Se veía más cortado que el ejemplo de rollback por conceptos: reglas a 20 ticks por segundo (cada adivinanza fallida costaba pasos de 50 ms), y solo rollback o solo retardo para comparar | Reglas a 60 Hz (`DuelSim(hz)`, la partida sin navegador sigue a 20); un modo mixto con un retardo que sigue a la latencia (como mucho 3 ticks), como los juegos de lucha; los ticks siguen al reloj en vez de a un temporizador |
| 381 | ejemplos · ratón y táctil | Encontrado probando a mano: mover con el ratón no iba bien. En rollback y el duelo un clic apenas hacía nada (había que mantener el botón) y el cuadrado zigzagueaba; el ejemplo de movimiento iba en "L" (los dos ejes a la vez y luego uno) y más rápido en diagonal; un gesto cancelado (`pointercancel`, captura perdida) no se trataba, así que el personaje podía seguir andando | Una ayuda compartida por los ejemplos (`examples/shared/pointer.ts`): clic para ir allí, mantener y arrastrar para dirigir, los gestos cancelados terminan el arrastre; línea recta a la misma velocidad en todas las direcciones donde el movimiento es libre, la más cercana de 8 direcciones (sin zigzag) donde la entrada es una dirección. Comprobado en Chrome: un clic lleva al jugador hasta el punto en el ejemplo de rollback y en el duelo |
| 382 | ejemplos · duelo con rollback | El jugador no podía escapar del bot (misma velocidad), y el rojo se dibujaba adivinado, con correcciones | `DuelSim(hz, fast)`: el azul un 25% más rápido, como parte de las reglas en todas las pantallas; el rival se dibuja por defecto solo desde el estado confirmado, manteniendo su última posición real mientras hay una corrección pendiente; al relay se le dice que los primeros ticks con retardo están vacíos en vez de esperarlos. Nueva comprobación en Chrome de la página del duelo: el azul anda 3 casillas por segundo, el rojo nunca salta más de 3 px por fotograma con la vista real en ningún netcode, en los dos idiomas |
| 383 | ejemplos · clic para ir | Encontrado probando a mano: en el ejemplo de rollback el cuadrado temblaba alrededor del punto pulsado y no se paraba centrado en él. La dirección se calculaba desde donde estaba el cuadrado, pero con rollback una entrada cuenta 2 ticks después (retardo de entrada), así que ya había 2 pasos más en camino: se pasaba, volvía, y así; además se paraba hasta a un paso entero (4 px). El duelo tenía el mismo problema en su modo mixto. La comprobación del duelo no lo detectaba porque su medida contaba la barra de vida como parte del círculo, y por eso permitía 12 px | `StepPlanner` en la ayuda compartida de los ejemplos: planea desde donde lo dejarán las entradas ya enviadas y se para a menos de medio paso. Medido en Chrome con 6 clics: a menos de 2 px y quieto al llegar. Comprobaciones más estrictas: Ana a menos de 5 px y quieta, el azul a menos de 4 px medido sin su barra de vida |
| 384 | sdk · `claimLoot` entre dispositivos | Encontrado al hacer el ejemplo de botín justo: una tirada recogida en el móvil de Ana se seguía mostrando en su ordenador, y recogerla allí fallaba con `conflict` para siempre; el ordenador guardaba la semilla antigua en memoria y no volvía a preguntar al hub hasta recargar | `claimLoot` olvida la tirada guardada si hay `conflict` y vuelve a lanzar el error, así que el juego no da nada y el siguiente `loot()` recibe la tirada actual. Test: dos dispositivos, una cuenta (falla sin el arreglo) |
| 385 | sdk · bloqueo del registro offline | Encontrado al hacer el ejemplo sin conexión: cerrar el juego y abrirlo otra vez antes de 15 s, sin conexión, se rechazaba como "otra pestaña": la instancia cerrada seguía bloqueando el registro | Se libera en `pagehide` (cerrar o recargar la página) y con el nuevo `game.close()`; un cierre por fallo sigue esperando los 15 s. Test: la segunda instancia se rechaza mientras la primera está abierta, y registra al momento tras `close()` |
| 386 | hub · hora compartida | Encontrado al hacer el ejemplo de eventos de mundo: cada dispositivo leía los eventos con su propio reloj, que los jugadores ponen mal (para saltarse una espera), así que dos pantallas mostraban eventos distintos y nada en la librería daba un reloj común | `HubClock`: la hora del hub desde `/health` (los dos hubs), la más rápida de unas cuantas respuestas, que avanza con el reloj monótono para que cambiar la fecha no haga nada. Tests con un hub falso y uno real; la comprobación del ejemplo pone un dispositivo 12 s mal y los dos siguen coincidiendo |
| 387 | docs · idioma de las demos | Encontrado probando a mano: en las páginas en inglés las demos salían en español con un navegador en español. La página pasaba `?lang=es` en las páginas en español pero nada en las inglesas, y las demos seguían entonces el idioma del navegador. También de esa revisión: la nota bajo las demos de un jugador hablaba de "los dos jugadores", la demo sin conexión no explicaba sus pasos ni la trampa, y los mensajes de Proof-of-Play parecían de una persona hablando | `Demo` siempre pasa `?lang=en` o `?lang=es`; el kit escribe la nota según el número de jugadores; la demo sin conexión es una lista guiada (qué hacer, qué debería pasar, marcado al hacerlo) con el estado en línea/sin conexión en la cabecera del panel; la carrera de Proof-of-Play dura 10 s y sus mensajes son avisos del sistema. Las comprobaciones siguen los textos nuevos y comprueban que la guía marca los siete pasos |
| 388 | net · `proximityVolume` y el ejemplo de voz | Encontrado probando a mano: la voz no sonaba real con la distancia. La bajada era una línea recta en amplitud, que el oído percibe como fuerte casi todo el camino y una caída brusca al final; no había dirección; el círculo exterior era casi del tamaño del mapa; la ganancia saltaba en cada fotograma; y el medidor mostraba amplitud, no volumen percibido | `proximityVolume` baja por defecto como el sonido real (`'inverse'`: unos -6 dB cada vez que se dobla la distancia, silencio en `far`), se mantiene `'linear'`; el ejemplo panoramiza por lado, usa círculos ajustados al mapa, se desliza con `setTargetAtTime` y muestra dB. Tests: los valores de la curva y que nunca sube con la distancia; la comprobación en Chrome oye a Ben por la derecha, silencio lejos, por la izquierda de cerca, y silencio al silenciarlo |
| 389 | ejemplos · voz con micrófono | Encontrado probando a mano, con auriculares: la voz del micrófono se cortaba cada poco. Medido en Chrome durante 20 s: 0 paquetes perdidos, ninguna caída del nivel fotograma a fotograma, unos pocos milisegundos rellenados, un búfer de 40–50 ms: la llamada está limpia, así que los cortes vienen de los filtros del micrófono del navegador (la supresión de ruido cortando sonidos suaves, la ganancia automática subiendo y bajando), que el ejemplo dejaba siempre activados. Además: el elemento silenciado que Chrome necesita no se guardaba (podía recogerse) | El ejemplo pide el micrófono con los tres filtros como interruptores, puede parar y activar la voz para comparar, avisa de que un ordenador comparte el micrófono, guarda el elemento, y coloca la voz con HRTF. La receta explica cómo medir (`chrome://webrtc-internals`) y cómo dejar que los jugadores quiten los filtros. La comprobación en Chrome también activa el micrófono (uno falso) sin supresión de ruido, tras parar |
| 390 | hub-php · limpieza en SQLite | Encontrado en el CI (PHP 8.4, SQLite), de vez en cuando: dos compradores del mismo anuncio recibían `not_found` y `ok`, no `sold_out` y `ok`; reproducido en local 2 veces en 27 ejecuciones, en dos comprobaciones distintas del mercado. Una petición de cada 200 limpia los intercambios y anuncios cerrados hace 30 días, y la consulta de los anuncios comparaba `(CASE WHEN ends > 0 THEN ends ELSE created END) < ?`. PDO envía el corte como texto; SQLite solo convierte texto en número frente a una columna, y ordena el texto después de cualquier número, así que la condición era siempre cierta y se borraban de golpe todos los anuncios cerrados. MySQL y PostgreSQL no se veían afectados | La consulta compara las propias columnas (`(ends > 0 AND ends < ?) OR (ends = 0 AND created < ?)`), en `Economy::purgeClosed()`. Nueva prueba `hub-php/tests/purge.php`, en el CI con SQLite, MySQL y PostgreSQL: un anuncio vendido hace un segundo y una subasta terminada ayer se quedan, los antiguos se van, los abiertos nunca. Ninguna otra consulta compara una expresión con un parámetro. 15 ejecuciones de la batería de conformidad en SQLite, todas bien |
| 391 | tests · ejecución de la release | La primera ejecución del workflow de release (v0.4.0) falló antes de publicar nada: la prueba de WebTransport agotó el tiempo. Instala `npm@latest`, que era npm 12, y en esa ejecución no estaba el complemento nativo del servidor HTTP/3 (`webtransport.node`, que descarga un script de instalación); el módulo se importaba igual, así que la prueba se ejecutaba y esperaba a un servidor que nunca arranca | La prueba se salta cuando falta el archivo del complemento (comprobado con él y sin él: 24 bien, y 23 bien y 1 saltada en 5 s). La release instala `npm@11` (la publicación de confianza necesita 11.5.1 o posterior), como las comprobaciones de cada push |
| 392 | hub · jugadores por sala | Encontrado revisando cuántos jugadores caben en una sala: ningún hub limitaba los jugadores presentes en una sala de señalización. Cualquiera con cuentas (o invitados) podía llenar una sala más allá de lo que aguanta su juego, o inundarla de presencias, y cada recién llegado recibía entonces la lista entera para conectarse. Los juegos solo podían comprobar el tamaño en su lado, y un cliente modificado se lo salta | Los dos hubs rechazan a un jugador que aún no está en la sala cuando ya tiene `maxRoomPeers` (64 por defecto) o el límite de su prefijo en `roomLimits` (`max_room_peers`, `room_limits`), con `409 room_full`, al anunciarse y en una consulta que lo volvería a meter; a los que ya están dentro nunca. En PHP, donde las peticiones van en paralelo, el recién llegado se escribe primero y se cuenta después, y sale otra vez si la sala se pasó, así que nunca tiene más. `quickRoom` nunca da más plazas; `HubSignaler` se para y llama a `onLimit('room_full')`. Prueba de conformidad en los dos hubs, 20 jugadores entrando a la vez en una sala de 2 en los dos, y tests del límite por defecto, los prefijos y un sitio que caduca |
| 393 | docs · jugadores en redes distintas | Encontrado preparando la demo pública: las recetas [Salas con amigos](/es/recipes/rooms) y [Online como en local](/es/recipes/netplay) conectaban a los jugadores sin servidor STUN, y Carrera de plataformas también. Siguiéndolas, los jugadores solo conectaban en la misma red; por internet la mayoría no podía. El hub tampoco podía repartir STUN/TURN, así que cada juego tenía que escribir los servidores en el código, y una contraseña de TURN quedaba en la página para quien quisiera copiarla | Los dos hubs sirven `GET /v1/ice` (con sesión): `iceServers` (`ice_servers`), con STUN públicos gratuitos por defecto (el instalador PHP los escribe en `config.php`), y `turn`, un TURN añadido como plan B con una contraseña por jugador que caduca (el `use-auth-secret` de coturn; el secreto nunca sale del hub). Un error en cualquiera de los dos para el hub al arrancar. `HubClient.iceServers()`; lo usan las recetas, el inicio rápido, los ejemplos de la red de jugadores y Carrera de plataformas; una sección nueva de la guía del hub explica STUN, TURN y los relevos. Prueba de conformidad en los dos hubs (STUN como está configurado, contraseña de TURN por cuenta comprobada contra el secreto, caducidad) y tests de los valores por defecto, una lista vacía y ajustes erróneos |
| 394 | juego · los bots y sus objetos | Encontrado por el usuario jugando a Carrera de plataformas: los bots Fácil y Normal usaban su primer objeto y nunca otro. Faltaban unas llaves en `RaceSim` y la espera de la cola de objetos se reiniciaba en cada tick (`r.itemSince = s.tick` se ejecutaba siempre, no solo al usar un objeto), así que un bot que espera antes de usar un objeto esperaba para siempre, no lo usaba y, con sus dos huecos llenos, no cogía más cajas | Las llaves vuelven a estar: la espera empieza al usar un objeto. Test: en todos los circuitos, los bots de todos los niveles usan objetos y cogen monedas |
| 395 | juego · el mando en los menús | Encontrado por el usuario con un mando: entrar en una sala (eligiendo el corredor con A) o salir de los resultados dejaba al jugador listo al momento. Cada pantalla leía los botones del mando desde cero, así que la A aún pulsada que la había abierto contaba como una pulsación nueva de su primer botón, Listo en la sala de espera. Pasaba lo mismo al cerrarse una pantalla que estaba encima de otra | Un botón que ya está pulsado cuando se abre una pantalla, o mientras otra está encima, no es una pulsación ahí; solo lo es una nueva (`navigable`). Prueba en el navegador: con la A pulsada mientras se abren la pantalla del corredor y luego la sala de espera, ni se elige ni se queda listo (fallaba antes del cambio) |
| 396 | juego · una lista con mando | Encontrado por el usuario con un mando: la A en la lista del nivel de los bots, en la sala de espera, no hacía nada, así que con mando no se podía elegir el nivel de un bot. Un navegador no abre una lista (`<select>`) para un mando: solo con ratón, dedo o teclado | En los menús, la A en una lista pasa a su siguiente opción (tras la última, la primera), como un cambio a mano (`stepSelect` en `navigable`); la cruceta sigue saliendo de ella. Prueba en el navegador: la A en la lista de nivel la avanza un nivel y no pulsa nada más |
| 397 | hub-php · señales perdidas | Encontrado por el usuario al publicar la demo en un hub PHP con MariaDB: en la misma sala, a menudo los jugadores nunca se veían; `chrome://webrtc-internals` mostraba la conexión fallando sin ningún candidato del otro lado. Un handshake de WebRTC envía sus candidatos ICE a la vez, y en MySQL/MariaDB y PostgreSQL dos señales al mismo jugador podían confirmarse fuera del orden de sus ids: un poll entre medias veía la posterior, movía su cursor más allá de la anterior, y esa señal no se entregaba nunca. Reproducido en local con PostgreSQL: 2 de 300 señales perdidas, y con la comprobación nueva fallaron 3 de 3 ejecuciones. SQLite (un solo escritor a la vez) y el hub de Node no se veían afectados | Enviar una señal bloquea la fila de presencia del destinatario (`FOR UPDATE`) hasta confirmarla, así que las señales a un jugador se confirman en el orden de sus ids (`signalSend`). Comprobación de conformidad nueva en los dos hubs: 40 señales enviadas a la vez mientras el otro lado consulta, tres veces, todas entregadas; pasa con PostgreSQL y SQLite con el cambio |
| 398 | mesh · señales entregadas dos veces | Encontrado por el usuario probando la demo publicada entre un ordenador y un móvil: nunca conectaban. El log del hub mostraba a cada jugador consultando diez o más veces por segundo, y `chrome://webrtc-internals` en el móvil mostraba la respuesta del ordenador llegando una docena de veces (rechazadas todas menos la primera) y sus candidatos repetidos. `HubSignaler.start()` arrancaba un bucle de consultas nuevo en cada llamada, y los juegos lo llaman cada 15 s para refrescar la presencia y reparar enlaces (como Carrera de plataformas): al cabo de un minuto, varios bucles leían los mismos mensajes y entregaban cada uno varias veces, así que la oferta se respondía una y otra vez y la conexión se rompía. En un hub sin espera larga, además, las consultas se multiplicaban | `start()` vuelve a anunciarse pero nunca arranca un segundo bucle; `pollNow` entrega cada mensaje una sola vez (por su id) y nunca hace retroceder el cursor; `RtcPeer` ignora una descripción que ya tiene, y una respuesta cuando no tiene ninguna oferta esperando. Tests: tres llamadas a `start()` programan un solo bucle y un mensaje leído dos veces se entrega una; una oferta o una respuesta recibidas dos veces se aplican una (los dos fallaban antes del cambio). Los dos hubs dejan además que el navegador guarde 10 minutos la comprobación CORS previa (`Access-Control-Max-Age: 600`), así una página en otra dirección ya no duplica cada petición |
| 399 | mesh · respuesta que se queda esperando | Encontrado por el usuario probando la demo publicada entre un ordenador y un móvil después del #398: la oferta del móvil salía, el ordenador respondía 20 s después y el enlace ya se había rendido. El log del hub mostraba a los dos jugadores sin consultar durante 25 s justo al entrar en la sala. En un hub sin espera larga (PHP por defecto) un `HubSignaler` inactivo consulta cada 25 s; enviar una señal le hacía consultar deprisa solo a partir de la *siguiente* consulta, así que la que ya esperaba seguía dormida. Y el jugador que ya estaba en la sala, sin haber enviado nada, leía la oferta del recién llegado en su siguiente consulta lenta. El saludo tardaba más que los 20 s del enlace y los jugadores no se encontraban | Enviar (o recibir) una señal adelanta la consulta lenta que espera a `fastPoll`, sin abrir otro bucle. El signaler de la sala de Carrera de plataformas saluda (`greeter: true`, una consulta cada 2 s sin actividad), así la oferta de un recién llegado se lee en 2 s. Test: un signaler inactivo que envía una oferta tiene un solo temporizador, a 300 ms (antes del cambio, a 25 s) |
| 400 | mesh · los dos jugadores se quedan atrás | Encontrado por el usuario corriendo un ordenador contra un móvil a través de un relay TURN: tras un corte, cada pantalla veía salir al otro; luego el móvil decía que se había perdido su conexión mientras el ordenador seguía corriendo solo, y la sala mostraba a cada uno en otro sitio. Con dos jugadores, cada uno expulsa al otro por su cuenta (es el único que vota), y cuando volvía la conexión cada uno, al oír a un jugador expulsado sin nadie más en la partida, deducía que la partida había seguido sin él: los dos se paraban (la documentación incluso lo decía). Carrera de plataformas además expulsaba a un corredor tras 3 s sin noticias, poco para móviles y conexiones por relay | En una partida de dos sigue el jugador con el id más bajo (el anfitrión en Carrera de plataformas) y solo el otro recibe `onLeftBehind`. Carrera de plataformas expulsa a un corredor tras 5 s (`dropAfter: 300`). Test: dos jugadores incomunicados unos 7 s se expulsan el uno al otro, y solo se para el de id más alto mientras el otro sigue (antes del cambio, se paraban los dos) |
| 401 | mesh · jugadores que no pueden conectarse parecen salas distintas | Encontrado por el usuario probando la demo publicada entre un móvil y un ordenador con un router de casa que no les deja conectarse: los dos estaban en la misma sala en el hub, pero cada pantalla solo se mostraba a sí misma, como si cada uno tuviera una sala propia, y nada decía por qué. Los mensajes de una sala (quién está, quién está listo, los votos) solo iban por enlaces directos, así que sin enlace directo no se compartía nada | `Weave` (Weave Relays): los mensajes de la sala llegan a cada jugador por la vía que funcione, también el hub, sellados de extremo a extremo, y una pareja sin enlace directo juega a través de otro jugador de la sala o de un puente de otra parte del juego. Carrera de plataformas muestra al jugador con el que no puede correr como **No se puede conectar** y dice por qué. Tests: una pareja que no puede conectarse recibe los mensajes de la sala por el hub, y a través de un tercer jugador o de un puente de la red juega en directo; ni el tercero ni el puente pueden leerlos ni falsificarlos |
| 402 | hub · salas públicas en hubs edge | Encontrado revisando los hubs para Weave Relays: con hubs edge, la presencia de las salas públicas vivía en los edges, pero los edges no respondían a `publicRooms` ni a `quickRoom` (solo el hub principal, cuya lista quedaba vacía), y `pickEdge` repartía las salas de una cola entre todos los edges por sus nombres al azar. Las partidas rápidas, las listas de salas públicas y los puentes de la red de Weave Relays no funcionaban con edges. El modo edge de PHP tampoco estaba en la CI | Los edges responden a `publicRooms` y `quickRoom` en los dos hubs, y `pickEdge` pone todas las salas de una cola en el edge de la cola (`pickEdge('pub:<cola>', edges)`). La suite de conformidad lista una sala pública y entra en ella a través de un edge (fallaba antes del cambio), y la CI ahora la pasa también contra un edge PHP. Test: 200 salas de una cola caen en un mismo edge, y colas distintas se siguen repartiendo |
| 403 | hub-php · un TURN incorrecto paraba el hub | Encontrado por el usuario al publicar la demo: `turn_provider` con valores de ejemplo en `config.php` hacía fallar todas las peticiones (500), también inicios de sesión y guardados, con una traza por petición en el registro de errores. PHP comprueba la configuración en cada petición, así que una comprobación pensada para fallar al arrancar tumbaba el hub entero | Un `ice_servers`, `turn` o `turn_provider` incorrecto se deja fuera (un `ice_servers` incorrecto vuelve a los servidores STUN gratuitos) y se apunta una vez en el registro de errores; el hub sigue. Test (`hub-php/tests/bad-ice.php`): un hub con un TURN de ejemplo responde, registra, reparte STUN sin ese TURN y apunta por qué (antes del cambio: 500) |
| 404 | hub · límite de peticiones bajo para jugadores en salas | Encontrado por el usuario en la demo (429 mientras jugaba) y confirmado contando las peticiones de Carrera de plataformas: un jugador con sesión en una sala consulta cada 2 s, los saludos consultan más deprisa, y un ordenador que hace de puente suma su propia sala, así que 120 peticiones por minuto por cuenta se alcanzaban jugando normal | Con sesión iniciada, cada cuenta tiene el triple de `rate_per_minute` (360 por minuto por defecto); las peticiones sin sesión mantienen el límite tal cual, porque cada inicio de sesión cuesta un hash de contraseña. Igual en los dos hubs. Test: cuatro jugadores con sesión detrás de una dirección hacen 15 peticiones cada uno con un límite de 5, y la 16.ª se rechaza |
