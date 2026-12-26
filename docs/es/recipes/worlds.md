# Mundos y selector de servidor

En Mesh2Play un **mundo** es solo un prefijo para las salas de señalización: `joinWorld({ world })` da a sus jugadores su propia malla y su propio mundo abierto (las salas del hub `m:<mundo>:<juego>` y `w:<mundo>:<juego>`). Cuentas, amigos, gremios, clasificaciones y el libro de cuentas son globales; lo único que depende del mundo es *quién se encuentra con quién*. Jugadores de mundos distintos no se ven en la partida, pero pueden ser amigos, hablar a través del hub y compartir gremio.

## Configurar los mundos

Hub PHP (`config.php`):

```php
'worlds' => [
  ['id' => 'global', 'name' => 'Global', 'region' => 'global'],
  ['id' => 'eu1', 'name' => 'Europa 1', 'region' => 'eu', 'capacity' => 5000],
  ['id' => 'na1', 'name' => 'América 1', 'region' => 'na', 'capacity' => 5000],
],
```

Hub TypeScript: `createHub({ secret, worlds: [...] })`.

`capacity` es lo que el selector enseña como lleno. Lo que el hub deja entrar es `roomLimits`: 1.000 jugadores por mundo si no dices otra cosa (`'room_limits' => ['m:' => 5000, 'w:' => 5000]` para estos).

## Un mundo para todos

Sin `world`: todos los jugadores del juego comparten una malla y un mundo abierto, vivan donde vivan. Cada uno se enlaza con los jugadores que tiene cerca en el juego y en el [Netmap](/es/guide/mesh-network), así que el ping es tan bajo como permita la ubicación de los jugadores.

```ts
const world = await joinWorld({ hub, game: { id: 'mi-juego', version: '1' }, things });
```

## Un mundo por región

Como los servidores clásicos de un MMO: menos ping, y economías separadas o compartidas, como prefieras (el libro de cuentas es global salvo que filtres por mundo con `data.world` en tus recibos).

```ts
const world = await joinWorld({ hub, game: { id: 'mi-juego', version: '1' }, things, world: 'eu1' }); // m:eu1:mi-juego
```

## Selector de servidor

```ts
const worlds = await game.worlds(edgeUrls);       // [{ id, name, region, online, capacity, full }]
pintarLista(worlds.map((w) => `${w.name} (${w.region}) — ${w.online} conectados${w.full ? ' · LLENO' : ''}`));
const elegido = await esperarEleccion(worlds);
localStorage.setItem('world', elegido.id);
```

`online` cuenta los jugadores de las salas del mundo (`<mundo>:…`, y las de `joinWorld`, `m:<mundo>:…` y `w:<mundo>:…`), cada uno una vez; con hubs edge, pasa sus URLs y el SDK suma sus recuentos. El id de un mundo: letras, dígitos, `_`, `.` o `-`, 24 como mucho.

## Cambiar de mundo

Un personaje pertenece a una cuenta, no a un mundo: cambiar es salir y volver a entrar con otro `world`. Si tu diseño necesita personajes distintos por mundo, guárdalos en el guardado bajo `characters[worldId]` y anota `data.world` en los recibos.
