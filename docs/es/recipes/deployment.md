# Despliegue y escalado

Empieza pequeño; cada paso mantiene el mismo código de juego y la misma API. Los números salen de [los benchmarks](/es/guide/scaling).

## Paso 1: una cuenta de hosting compartido (hasta ~5.000 jugadores)

- Sube `hub-php/` a `api.mijuego.com`, ejecuta el instalador y usa MySQL.
- Aloja los ficheros estáticos del juego en la misma cuenta o en cualquier hosting estático.
- Pon Cloudflare (plan gratuito) delante y configura `trusted_ip_headers => ['CF-Connecting-IP']`.
- El STUN para los jugadores ya viene en `config.php` (servidores públicos gratuitos). Un TURN necesita UDP, así que va en un VPS pequeño cuando lo quieras ([STUN y TURN](/es/guide/hub#conectar-jugadores-por-internet-stun-y-turn)).

## Paso 2: un VPS (hasta ~50.000)

- PHP-FPM con 8–16 workers, MariaDB o PostgreSQL en la misma máquina o gestionada.
- Instala APCu (límite de peticiones en memoria).
- Sirve los assets desde un CDN con `buildManifest` (ficheros inmutables, direccionados por contenido).

## Paso 3: hubs edge por región (cientos de miles)

Saca del hub principal los sondeos de señalización:

```bash
# en cada máquina edge (cualquier VPS barato, sin base de datos)
HUB_SECRET=<el mismo secret que config.php> HOME_URL=https://api.mijuego.com PORT=8081 ORIGINS=https://mijuego.com npx tsx examples/server/edge-hub.ts
# o el hub PHP con 'edge_only' => true, 'home_url' => 'https://api.mijuego.com' y SQLite
```

```ts
const edgesByRegion = { eu: ['https://edge-eu1.mijuego.com', 'https://edge-eu2.mijuego.com'], na: ['https://edge-na1.mijuego.com'] };
const edge = await game.edge(pickEdge(room, edgesByRegion[world.region]));
const signaler = new HubSignaler({ hub: edge, room, peer });
```

## Paso 4: un millón de jugadores

- 3–4 servidores de hub principal (PHP) tras un balanceador; no guardan estado.
- MySQL/PostgreSQL gestionado con réplicas, o SQL distribuido (TiDB, Vitess/PlanetScale, CockroachDB).
- ~16 procesos edge repartidos por regiones.
- Tus jueces envían los recibos por lotes (`ReceiptBatcher`): ~17.000 recibos/s caben en unos pocos servidores de hub.

## Lista antes del lanzamiento

- El mismo `secret` en el hub principal y en los edges; fuera del repositorio.
- `allowed_origins` con el dominio de tu juego.
- Servidores STUN en el hub (`ice_servers`, ya puestos por defecto) y, para jugadores en redes que no permiten conexión directa, un TURN (`turn`). Prueba con dos jugadores en redes distintas: un móvil con datos y un ordenador en casa.
- Copias de seguridad de la base de datos; el `secret` hace falta para verificar tokens y semillas antiguas.
- Una prueba de carga escalonada con dispositivos reales.
