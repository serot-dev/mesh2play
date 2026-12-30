# Un mundo compartido persistente

Lo que el mundo guarda entre sesiones y comparte entre jugadores: los bloques de un mapa de vóxeles, los edificios de una ciudad, las propiedades de una ciudad de mundo abierto, el estado de un asedio. El hub lo guarda como **datos compartidos**: valores pequeños (≤ 64 KB) por `space` y `key`, cada uno con su versión.

## Quién puede escribir

| Espacio | Quién escribe | Ejemplo |
|---|---|---|
| `player:<id de tu cuenta>` (y `player:<id>:…`) | ese jugador, y los servidores en los que confías (`/admin/trust`); nunca otro jugador, por mucha reputación que tenga | tu parcela, tu base, la distribución de tu casa |
| cualquier otro | cuentas con reputación: tus propios servidores, jueces | la ciudad, el mundo exterior, el estado de una mazmorra |

Cualquiera con sesión puede leer. Cada escritura lleva la versión que sustituye, así que dos escritores nunca se pisan: con `409 conflict`, vuelve a leer y reintenta. Los espacios propios de un jugador guardan como mucho 1.000 claves y 4 MiB en total (`409 limit_reached` por encima), escriba quien escriba en ellos; los demás espacios guardan hasta 100.000 claves de 64 KB cada una y solo los escriben cuentas con reputación, así que elige `judgeMinReputation` teniéndolo en cuenta y banea a quien abuse.

```ts
const cur = await game.hub!.sharedGet('town:oakvale', 'gate');            // { version: 0, data: null } si es nuevo
await game.hub!.sharedPut('town:oakvale', 'gate', cur.version, { open: true });

let after = '';                                                           // carga un espacio entero, 100 claves cada vez
for (;;) {
  const page = await game.hub!.sharedList('town:oakvale', after);
  for (const e of page.entries) aplicar(e.key, (await game.hub!.sharedGet('town:oakvale', e.key)).data);
  if (page.entries.length < 100) break;
  after = page.cursor;
}
```

Las claves se ordenan byte a byte en los dos hubs (`A` antes que `a`), así que el mismo listado sale igual en todas partes.

## Bloques: VoxelWorld

Para un mundo de bloques, `VoxelWorld` (del [kit de juego](/es/examples/game-kit)) guarda los bloques en trozos (chunks) de 16³, te dice qué trozos han cambiado y empaqueta un trozo en unos cientos de bytes para los datos compartidos:

```ts
import { VoxelWorld, chunksAround } from './game-kit';

const world = new VoxelWorld();
world.set(10, 64, -3, PIEDRA);                        // los bloques son números 0–65535 (0 = aire)
for (const key of world.takeDirty()) {                // solo lo que ha cambiado
  const cur = await game.hub!.sharedGet('world:overworld', key);
  await game.hub!.sharedPut('world:overworld', key, cur.version, world.encode(key));
}
for (const key of chunksAround(me.x, me.y, me.z, 4)) { /* carga primero los trozos más cercanos */ }
```

`decode()` rechaza un trozo que no llene exactamente 4096 bloques válidos. Mientras los jugadores están juntos, lleva los cambios de cada zona como una [cosa compartida](/es/guide/how-it-works#_4-cosas-compartidas-un-comite) (sus reglas comprueban quién puede colocar qué); los datos compartidos son lo que queda cuando todos se han ido.

`examples/voxels` construye un pueblo pequeño: una jugadora construye una casa en su parcela, tu servidor coloca la muralla del pueblo, y un jugador que llega después carga las dos cosas y ve exactamente lo mismo. Al jugador sin reputación se le rechaza cuando intenta escribir en el pueblo o en la parcela de ella:

<Shot src="/frames/voxels-build.png" alt="Vista desde arriba de cada pantalla: la casa (tejado en rojo) en la parcela de ana y la muralla del pueblo (gris). Lo que ben carga después es idéntico">

**Qué ves:** un pequeño pueblo de vóxeles visto desde arriba, en tres pantallas.

**Leyenda:** bloques rojos, el tejado de la casa que ana construyó en su parcela; bloques grises, la muralla del pueblo que puso el servidor.

**Fíjate en:** el tercer panel, lo que carga ben cuando llega más tarde, es idéntico a lo construido: los datos compartidos guardaron el pueblo cuando todos se fueron.

</Shot>

## Juegos 3D

La zona de interés (`AOIGrid`, y las áreas del mundo abierto) es 2D: para un juego 3D, usa el plano del suelo (x, z). Eso encaja en casi cualquier mundo abierto; para un mundo con muchas plantas o vuelo, da a cada capa su propia sala.
