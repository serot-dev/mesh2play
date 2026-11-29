# Mundos y selector de servidor

En Mesh2Play un **mundo** es solo un prefijo para las salas de señalización. Cuentas, amigos, gremios, clasificaciones y el libro de cuentas son globales; lo único que depende del mundo es *quién se encuentra con quién*. Jugadores de mundos distintos no se ven en la partida, pero pueden ser amigos, hablar a través del hub y compartir gremio.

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

## Un mundo para todos

Usa un único mundo y nombra las salas `global:<sector>`. Todos los que estén en un sector se encuentran, vivan donde vivan. Los tribunales siguen prefiriendo nodos cercanos (`latencyWeight`), así que el ping es tan bajo como permita la ubicación de los jugadores.

```ts
const room = `global:sector-${sectorId}`;
```

## Un mundo por región

Como los servidores clásicos de un MMO: menos ping, y economías separadas o compartidas, como prefieras (el libro de cuentas es global salvo que filtres por mundo con `data.world` en tus recibos).

```ts
const room = `${worldId}:sector-${sectorId}`;   // eu1:sector-12
```

## Selector de servidor

```ts
const worlds = await game.worlds(edgeUrls);       // [{ id, name, region, online, capacity, full }]
pintarLista(worlds.map((w) => `${w.name} (${w.region}) — ${w.online} conectados${w.full ? ' · LLENO' : ''}`));
const elegido = await esperarEleccion(worlds);
localStorage.setItem('world', elegido.id);
```

`online` cuenta los jugadores anunciados en las salas del mundo; con hubs edge, pasa sus URLs y el SDK suma sus recuentos.

## Cambiar de mundo

Un personaje pertenece a una cuenta, no a un mundo: cambiar es solo usar otro prefijo. Si tu diseño necesita personajes distintos por mundo, guárdalos en el guardado bajo `characters[worldId]` y anota `data.world` en los recibos.
