# @mesh2play/edge

Un edge hub, **opcional**: un servidor tuyo que siempre está en la malla de los jugadores. Los presenta entre sí, lleva los mensajes de los que no pueden enlazarse y vigila lo que dan las cosas compartidas. Qué aporta, qué cuesta y cuándo no usarlo: [Edge hubs](/es/guide/edge-hubs). Para Node 20 o posterior; el juego no lo importa.

```bash
npx @mesh2play/edge key                                       # crea su secreto y su clave
EDGE_SECRET=… npx @mesh2play/edge --hub https://hub.mijuego.com --app race --proxy
```

`npx @mesh2play/edge --help` da la lista de opciones: `--world`, `--port` (o `PORT`), `--proxy`, `--links`, `--mbps`.

## createEdge

```ts
import { edgeKey, createEdge } from '@mesh2play/edge';

const edge = await createEdge({ hub: 'https://hub.mijuego.com', app: { id: 'race' }, secret: process.env.EDGE_SECRET! });
edge.key;                    // para `edges` del hub; la misma que edgeKey(secret)
edge.stats();                // { links, carrying, watching, hub }
await edge.close();          // suelta a sus jugadores, que se enlazan con el siguiente
```

Se resuelve en cuanto escucha, y entra en el hub por su cuenta, una y otra vez hasta que puede: un hub caído, o que aún no tiene su clave en la lista, no lo detiene.

| Opción | |
|---|---|
| `hub`, `app`, `world` | Como en `joinWorld`. La `version` de la app solo importa con `things` |
| `secret` | Un texto que solo conoce este edge hub, de 32 caracteres como mínimo: su clave sale de él, así que no hay nada que guardar en disco |
| `port`, o `server` | Dónde escucha (8788 por defecto), o un servidor HTTP tuyo: responde a `/link` (los enlaces de los jugadores), `/ping` y `/health` |
| `things`, `watch` | Las cosas compartidas del juego, para [vigilar lo que dan](/es/guide/edge-hubs#para-que-vigile-lo-que-dan-las-cosas); cuántas a la vez como mucho (200 por defecto) |
| `maxLinks`, `maxPerAddress` | Jugadores a la vez (2.000 por defecto), y desde una misma dirección (64 por defecto) |
| `bytesPerSecond`, `bytesPerPair` | Lo que lleva para otros en un segundo: en total (12.000.000 por defecto, unos 100 Mbit/s) y para una pareja (64.000 por defecto) |
| `trustProxy` | Detrás de un proxy o del balanceador de una nube: las direcciones de los jugadores llegan en `X-Forwarded-For` |
| `log` | Dónde cuenta lo que pasa (la consola por defecto) |

## Lo que hay debajo

`EdgeDoor` y `EdgeLink`, en [`@mesh2play/weave`](/es/packages/weave#edge-hubs), son los dos extremos del enlace: un WebSocket en el que cada lado demuestra su clave firmando lo que el otro se ha inventado. El hub deja entrar a un edge hub por su clave (`HubClient.signInAsEdge`, `Mesh2Play.signInAsEdge`), sin crear ninguna cuenta.

[API completa (en inglés) →](/api/)
