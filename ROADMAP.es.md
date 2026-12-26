[English](ROADMAP.md) · **Español**

# Hoja de ruta

Lo que viene después de la 0.5, qué puede fallar en cada parte y lo que se decidió por el camino, para que nada de lo acordado se olvide. Lo que hay hoy está en [Cómo funciona](docs/es/guide/how-it-works.md); lo que cambió en cada versión, en el [CHANGELOG](CHANGELOG.md).

## 0.6: una red de hubs, documentos y partidas asíncronas

Funciones nuevas, sin cambiar nada de la 0.5.

| Parte | Qué puede fallar, y cómo se evita |
|---|---|
| `doc` | Se combina sin conflictos (CRDT), también sin conexión: contador, conjunto, mapa, lista, texto, y un adaptador para una librería probada; papeles firmados por el hub; copias en el hub |
| `secret` | Compromiso y luego revelado; nadie lo lee ni lo cambia antes de tiempo |
| Partidas asíncronas y documentos guardados en el hub (los dos hubs) | Para `turns` y `doc` |
| Crafteos y mejoras que hace el hub por sí solo, con un catálogo de recetas (`hub.craft`) | Hoy lo que quita objetos a un jugador necesita la firma de una máquina del dueño del juego; todo o nada, una vez, igual en los dos hubs |
| Telemetría, y su parte del panel | Voluntaria, sin datos personales |
| Web Push; webhooks de veredictos, baneos y apelaciones | |
| Correo del staff a un jugador (un buzón en el hub) | Lo lee solo esa cuenta; lo que trae se reclama una vez |
| Anclas cerca de la raíz de los árboles de una multitud, y enlaces con ellas por WebTransport (UDP) | Solo en uno de los dos árboles, para que si una se va el otro siga entero; un mentiroso no puede ponerla bajo una raíz falsa |

La red de hubs:

| Parte | Qué puede fallar, y cómo se evita |
|---|---|
| Datos repartidos con hashing de encuentro entre los hubs | Añadir un hub solo mueve su parte |
| Latido a través de la malla | |
| Intercambios entre hubs | Ninguno crea ni pierde valor, aunque un hub caiga a medias |
| Rankings unidos, panel federado, OpenMetrics | El panel muestra los totales de la red |
| Un jefe por partes que dependen unas de otras | Cada parte su comité (las partes independientes ya pueden serlo); lo que una parte hace a otra lo acuerdan las dos en el mismo tick, así ninguna actúa sobre el estado viejo de la otra |
| Una multitud que vuelve a comprobar ticks | Los jugadores que siguen una cosa comprueban una muestra de sus ticks, así un líder y su comité juntos no pueden mentir a la multitud |
| Comités sin líder (opcional) | Cada miembro ordena las acciones igual (por tiempo, dentro del límite de rebobinado), así ningún miembro espera al tick de otro |

### Hacia millones

El juego no pasa por el hub, así que llegar a millones depende de repartir los datos y de quitarle al hub el trabajo que crece con cada jugador conectado.

| Cambio | Cómo |
|---|---|
| El latido va por la malla | Revisiones, vetos y presencia se difunden entre vecinos; solo una muestra consulta al hub. Con un millón de jugadores consultando cada 25 s son 40.000 consultas por segundo; si consulta el 1 %, unas 400 |
| Datos repartidos por rendezvous hashing | Cuentas, salas, gremios y nombres únicos van cada uno a un hub que cualquiera calcula con la lista de hubs; añadir un hub solo mueve su parte |
| Comercio entre hubs | Se bloquea en el hub del que paga, se abona en el del que recibe y se confirma con recibos firmados |
| Rankings globales | Cada hub calcula su top; al fusionar los tops sale el top global exacto |
| Lo ya global | Publicaciones y baneos (documentos firmados que los jugadores se pasan), azar público (drand), la firma del hub comprobada sin preguntarle |

Reglas desde ya, para no cerrar la puerta: toda identidad y plaza va firmada con la clave pública del hub; ningún id dice en qué hub vive; la presencia y las revisiones viajan por la malla desde el principio. Un único mercado global con millones comprando el mismo objeto necesita repartirse por objeto o un servicio propio.

## Más adelante

- Núcleo nativo: build en WebAssembly, GDExtension para Godot, plugin de Unreal y paquete de Unity con binarios precompilados, versiones nativas del ECS, las reglas y el runtime de la red ([plan](native/README.md)).
- Almacenamiento en base de datos para el hub de Node (PostgreSQL, SQLite, Cloudflare D1/Durable Objects); hoy persiste con instantáneas, y los juegos grandes usan el hub PHP.
- Descarga automática de los reembolsos de Google Play (API de compras anuladas) y comprobación OCSP de Apple.
- Adaptadores para Phaser y PixiJS.
- Auditoría de seguridad independiente del protocolo Proof-of-Play.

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

## Decidido, y por qué

- **Los paquetes se quedan como están.** Un juego instala `mesh2play`, y lo nuevo va dentro del paquete al que pertenece. Solo hay uno nuevo para algo opcional que la mayoría de los juegos no querría llevar, como `game` y `anchor`.
- **El TURN es opcional, nunca necesario**, y también los hubs del borde, las anclas y los testigos: un juego funciona solo con el hub principal, en cualquier hosting PHP.
- **Nadie pierde nada porque lo diga alguien**: solo quita algo un veredicto, con una prueba que se puede repetir.
- **Sin celdas de juego en servidores del borde**: resuelven la conexión, pero piden un servidor aparte del hosting y devuelven el juego a él.
- **Sin anfitrión para los demás, ni anfitriones por sectores**: los comités, las zonas y los presupuestos hacen ese trabajo sin esperar a nadie.
- **Sin un hub central para los totales**: con varios hubs, un panel que los une.
- **Sin EigenTrust**: la reputación sale de las máquinas del propio juego hacia fuera.
