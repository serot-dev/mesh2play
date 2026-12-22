[English](roadmap.md) · **Español**

# Hoja de ruta: todo lo que falta para la 0.5, y lo que espera a la 0.6

La lista que sigue el trabajo, al día con cada entrega, para que no se olvide nada de lo acordado. [El contrato de diseño](architecture.es.md) dice qué es cada pieza; esta página dice qué está hecho, qué falta y qué puede fallar en cada parte. Lo que la 0.5 quita o sustituye de la 0.4 está al final y se convierte en la guía de migración.

Estado: **hecho**, **en parte** (se dice lo que falta), **por hacer**.

## Reglas que cumple cada pieza

Valen para cada papel que puede tener un jugador (raíz, repetidor u hoja de un árbol; líder o miembro de un comité; quien lleva mensajes de otros; el propio hub), y cada pieza se prueba contra ellas en la red simulada antes de entregarla.

| Regla | Qué significa | Cómo se comprueba |
|---|---|---|
| Un jugador lento no ralentiza a nadie | Cada espera tiene un plazo. Un jugador que contesta tarde en un papel se trata como ido en ese papel y se sustituye; los demás nunca lo esperan. Una cola hacia un jugador nunca retiene los mensajes hacia otro | `SimNet.slow` en cada papel: la latencia de los demás queda como sin él |
| Un jugador que se va no detiene a nadie | Cada papel tiene un sucesor que toma el relevo en un arriendo (unos 2 s), desde el último estado confirmado | `crash`, `vanish` y `split` en cada papel, con varias semillas |
| Nada dos veces | Un líder por turno, una raíz por tanda, un dueño por cosa; cada acción, golpe y mensaje lleva un id y cuenta una vez; el hub da las plazas de una en una | Recuentos exactos después de cada fallo |
| Nada perdido | Lo confirmado está en dos sitios; lo que no, lo vuelve a enviar quien aún lo tiene | Totales exactos después de caídas y particiones |
| Nada falso | Lo que importa lo firma quien puede decirlo y se comprueba antes de contar; a un mentiroso se le encuentra y se le suelta | `SimNet.tamper`: un mentiroso en cada papel |
| Todo acotado | Cada mapa, cola y mensaje tiene un límite; lo que llega de la red se comprueba antes de usarlo | Fuzzing y límites de tamaño en los tests |
| Igual cada vez | Los tests simulados llevan semilla: un fallo encontrado una vez se vuelve a encontrar | `ARENA_SEED`, semillas de `SimNet` |
| Entregado entero | Los dos hubs idénticos (conformidad), documentación en inglés y en español, CHANGELOG, un test que fallaba antes de cada arreglo de código publicado y su fila en AUDIT, la CI completa | Cada entrega |

## 0.5

### 1 · Conexión y malla (Weave)

| Parte | Estado | Qué puede fallar, y cómo se evita |
|---|---|---|
| La red de cada jugador, TURN al final, portadores probados (3a); la malla del juego por latencia, las salas encima (3b); el mundo abierto, las multitudes, lo que puede ver cada uno, señales por la malla (3c-1 a 3c-4) | hecho | |
| Árboles para lo que siguen muchos (3c-5): totales exactos y firmados, valores, cada mensaje en orden, dos árboles, hojas que llevan un árbol que se queda sin repetidores | hecho | Un árbol cuya raíz se va: que lo lleve un comité, ver «Relevo de la raíz»; `world.topic` con una raíz fija sigue parándose con su raíz |
| Jugadores que se han ido, detectados en unos dos segundos (sonda SWIM) | hecho | Una pestaña ocupada que contesta tarde se da por ida: sus conexiones vuelven cuando contesta otra vez |
| Una oferta o respuesta WebRTC perdida por el camino, enviada otra vez | hecho | |
| Un líder o una raíz lentos se sustituyen | hecho | El líder de un comité cuyos ticks se quedan más de medio arriendo por detrás durante un arriendo se sustituye, y un árbol que lleva un comité sigue al nuevo (800 ms tarde: seguido en 2,8 a 4,2 s); a los miembros nunca se les espera |
| Relevo de la raíz (la raíz de un árbol la lleva un comité: `world.shared` con `crowd`) | hecho | La raíz es el líder del comité, demostrado con un mandato firmado por la mayoría del comité anterior; los totales viven en el estado del comité; los árboles se quedan y solo cambia la cima; cada jugador vuelve a enviar su total, así que ninguno cuenta dos veces ni se pierde. Un recién llegado toma el primer mandato correcto que le enseñan: uno rodeado solo de mentirosos puede recibir uno falso (ve un estado falso y sus golpes esperan; nada falso llega a los demás). Un jugador que se perdió más de 8 cambios y lleva 10 s sin oír a su raíz toma una cadena entera que se sostiene, como haría un recién llegado |
| Mensajes grandes en trozos | hecho | Cualquier mensaje WebRTC de más de 16 KiB (el estado entero de un comité, miles de totales) va en trozos numerados por el carril fiable, hasta 8 MiB; los incompletos están acotados y se descartan a los 15 s; `send` nunca lanza (AUDIT #442). El estado de un comité se comprueba con su hash una vez juntado |
| **Anclas** (`@mesh2play/anchor`, un proceso Node opcional en un servidor barato) | por hacer | Señalización (lo que hace un edge), relé en lugar de TURN, un miembro con hueco cerca de la raíz de los árboles, un miembro preferido de los comités, conexiones entre anclas de regiones distintas. Opcional, explicando lo que cuesta y lo que da, como con los edges. Una conexión WebSocket o WebTransport se une a WebRTC en `PeerLinks`. Un ancla que se va es un jugador que se va |
| Presupuesto de subida | por hacer | Lo que puede enviar cada aparato por segundo (un móvil menos); va primero lo que importa y está cerca; nada espera para siempre |
| Regiones | por hacer | Los jugadores lejanos en el mundo nunca se conectan; las anclas de cada región conectan las regiones |
| El paquete `@mesh2play/weave` | por hacer | `net` y `mesh` pasan a ser uno; ver la tabla del final |
| Escenarios simulados grandes | por hacer | Miles en un sitio, muchas regiones, particiones, anclas que se caen, mentirosos, jugadores lentos: latencia, datos perdidos o falsos, jugadores congelados. Los pequeños en la CI, los grandes a mano con sus números en la documentación |

### 2 · Estado (Verified P2P)

| Parte | Estado | Qué puede fallar, y cómo se evita |
|---|---|---|
| `own`, `presence`, Ecos, búfer adaptativo, disparos comprobados contra lo que vio quien disparó (2) | hecho | |
| Comités para las cosas compartidas (3d-1): `world.shared` | hecho | De tres, si se van dos en el mismo momento la cosa espera (lo seguro, nunca dos líderes); un líder que miente en un tick se nota pero aún no se sustituye (Proof-of-Play) |
| Orden justo de las acciones | en parte | Hoy por tick y luego por jugador; falta: por cuándo pasaron (reloj híbrido) dentro del límite de rebobinado, para que estar en el comité no dé ventaja |
| El control sigue al contacto (la pelota) | por hacer | El líder pasa al jugador que la toca, con un turno nuevo, nunca dos a la vez |
| Pocos candidatos | en parte | Un primer comité espera a tener tantos como pide (`waitMs`), luego juega con los que haya y dice que es `provisional`; por hacer: lo que da de valor queda provisional hasta una auditoría externa (con Proof-of-Play) |
| Dormir y despertar | por hacer | Lo que nadie ve deja de hacer ticks; al despertar se pone al día con la fórmula del juego para el tiempo pasado. Despertar dos veces no puede crear dos |
| `turns` | por hacer | Jugadas en orden de reloj lógico, comprobadas con las reglas; en directo, o asíncronas guardadas en el hub (los dos hubs) |
| `doc` | por hacer | Se combina sin conflictos (CRDT), también sin conexión: contador, conjunto, mapa, lista, texto, y un adaptador para una librería probada; papeles firmados por el hub; copias en el hub |
| `secret` | por hacer | Compromiso y luego revelado; nadie lo lee ni lo cambia antes de tiempo |
| Lockstep para la partida (`match: { lockstep }`) | por hacer | Rollback para juegos de lucha sobre `RollbackSession`; solo órdenes para estrategia en tiempo real |
| Cosas ambientales | por hacer | Sin dueño: cada pantalla las calcula con la semilla y el tiempo |

### 3 · Confianza (Proof-of-Play, fase 4)

| Parte | Estado | Qué puede fallar, y cómo se evita |
|---|---|---|
| Firmas, cadenas de hashes, árboles de Merkle, recibos, auditorías, tribunales, reputación (de la 0.4) | hecho | Pasan a `@mesh2play/proof` |
| Acciones provisionales con tres resultados (`confirmed`, `conflict`, `undone`) | por hacer | Una acción con consecuencias se ve al momento y solo se guarda confirmada |
| Testigos y auditores externos, muestreo | en parte | Auditores de fuera de un comité reciben cada tick y comprueban su hash (`auditors`, `audit`, `mismatches`; los jueces del raid); por hacer: muestreo, y a qué lleva una discrepancia. Confabulación: una auditoría externa decide lo que ganan los confabulados |
| Deshacer en cadena en el hub | por hacer | Se deshace todo lo que causó una trampa |
| Un líder de comité que miente | por hacer | Los miembros que obtienen otro hash lo demuestran con las entradas firmadas; se sustituye al líder y se le denuncia. Los totales que cuenta un tick van sin firmas (harían cada tick diez veces más grande): el líder las guarda un tiempo y los miembros le piden una muestra; una que no pueda enseñar demuestra que mintió |
| Estados firmados por el comité | por hacer | Hoy un jugador de fuera de un comité toma el estado de quien dice dirigirlo |
| Reputación, apelaciones, veredictos y denuncias en el panel, listas de baneo firmadas en la malla | por hacer | |

### 4 · El hub y llevar el juego (fase 5)

| Parte | Estado | Qué puede fallar, y cómo se evita |
|---|---|---|
| Cuentas, invitados, salas con plazas, guardados, economía, STUN/TURN, quién está conectado, panel (de la 0.4 y la 0.5) | hecho | |
| Publicaciones: noticias, eventos, configuración y avisos firmados por el hub, con un id, una versión y un calendario | por hacer | Cada pantalla las activa a la vez con el reloj compartido, sin tareas programadas en el servidor |
| Telemetría | por hacer | Voluntaria, sin datos personales |
| Web Push | por hacer | |
| El panel completo | por hacer | Veredictos, denuncias, publicaciones, telemetría |
| Rankings de suma en los dos hubs | por hacer | Con sus tests de conformidad y de ataques |
| Partidas asíncronas y documentos guardados en el hub | por hacer | Para `turns` y `doc` |

### 5 · Paquetes, código viejo y documentación

| Parte | Estado |
|---|---|
| Siete paquetes en lugar de catorce (tabla del final) | por hacer |
| Quitar el código viejo (el modelo de anfitrión de la 0.4: sectores, `CrowdShards`, `WorldLinks`, `TribunalSession` y el resto de la tabla del final), cuando las piezas nuevas lo superen en los mismos tests | por hacer |
| Ejemplos reescritos sobre las piezas nuevas (boss del mundo, multitud, raid, fuzzing, benchmarks) | en parte: el raid (un comité con jueces que lo auditan) y el boss de la arena (un comité y sus árboles, con su líder cayéndose) |
| Guía de migración de la 0.4 a la 0.5, en inglés y en español | por hacer |
| Documentación completa; ninguna exportación sin documentar, ningún código sin usar | por hacer |

### 6 · Platform Race

| Parte | Estado |
|---|---|
| Fases 1 a 4 (motor, salas, objetos, bots, música, tienda, contrarreloj) | hecho |
| Fase 5: invitaciones e invitados en los dos hubs, el hub publicado con STUN/TURN | hecho |
| Fase 5: entrar con Google en el juego | por hacer |
| Fase 5: un resultado de carrera firmado por el grupo, monedas a oro con un máximo; las monedas de la tienda desde resultados firmados | por hacer |
| Fase 5: rankings de mejor tiempo y de victorias | por hacer |
| Fase 5: el nombre de corredor ligado a la cuenta; la misma cuenta en dos aparatos | por hacer |
| Fase 6: el juego como zip descargable; nombres genéricos en la receta del kart | por hacer |
| La licencia de la música (`projects/platformer/public/music/*.mp3`) | por responder |

### 7 · Publicación

La 0.5.0 cuando todas las filas de arriba estén hechas, con la CI completa, una prueba en aparatos reales (dos móviles, dos ordenadores) y la versión subida en todas partes.

## 0.6: una red de hubs

| Parte | Qué puede fallar, y cómo se evita |
|---|---|
| Datos repartidos con hashing de encuentro entre los hubs | Añadir un hub solo mueve su parte |
| Latido a través de la malla | |
| Intercambios entre hubs | Ninguno crea ni pierde valor, aunque un hub caiga a medias |
| Rankings unidos, panel federado, OpenMetrics | El panel muestra los totales de la red |

## Lo que cambia la 0.5 respecto a la 0.4

Aquí está cada nombre público de la 0.4: se queda, se mueve, cambia de nombre o se quita con lo que lo sustituye. Esto se convierte en la guía de migración.

| Paquete de la 0.4 | En la 0.5 |
|---|---|
| `@mesh2play/core` | `@mesh2play/core` (con lo que tiene `net` de codecs y relojes) |
| `@mesh2play/net` | `@mesh2play/weave` |
| `@mesh2play/mesh` | `@mesh2play/weave`, salvo el modelo de anfitrión de abajo |
| `@mesh2play/sync` | `@mesh2play/verified` (rollback y lockstep) |
| `@mesh2play/trust` | `@mesh2play/proof` |
| `@mesh2play/hub`, `@mesh2play/auth` | `@mesh2play/hub` |
| `@mesh2play/sdk`, `@mesh2play/client` | `mesh2play` |
| `@mesh2play/rules`, `@mesh2play/world`, `@mesh2play/ecs` | `@mesh2play/game` (opcional) |

Se quitan de `@mesh2play/mesh`, con lo que los sustituye:

| 0.4 | Lo sustituye |
|---|---|
| `TribunalSession`, `FailoverEvent` (un anfitrión y su suplente) | `world.shared`: un comité, un líder por turno |
| `ElasticSectors`, `ElasticSector`, `ElasticLayout`, `Area` | `Areas` (quién está cerca, Voronoi) y comités por cosa |
| `CrowdShards`, `CrowdLayout` | Árboles (`world.topic`) y comités |
| `TimeDilation` | Nadie va más lento: un jugador lento pierde su papel en su lugar |
| `MeshNode`, `MeshWire`, `MeshTransport`, `MeshStats`, `isMeshWire` (la red superpuesta por rumores) | `Weave`, `GameMesh`, árboles |
| `SimNetwork`, `buildSimMesh`, `SimMesh` | `SimNet` |
| `ModeController`, `chooseMode`, `MeshMode`, `ModeInput`, `ModePolicy` | Por decidir cuando `mesh2play` absorba `sdk`: lo que aún los usa es el modo sin conexión |
| `ReceiptBatcher`, `PendingBatch` | Por decidir: pasa a `@mesh2play/proof` si el hub sigue agrupando recibos |
| `WorldLinks` (añadido después de la 0.4, nunca publicado) | `joinWorld` |
