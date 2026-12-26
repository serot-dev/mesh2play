# @mesh2play/anchor

Un ancla, **opcional**: un servidor tuyo que siempre está en la malla de los jugadores. Los presenta entre sí, lleva los mensajes de los que no pueden enlazarse y vigila lo que dan las cosas compartidas. Qué aporta, qué cuesta y cuándo no usarla: [Anclas](/es/guide/anchors). Para Node 20 o posterior; el juego no lo importa.

```bash
npx @mesh2play/anchor key                                       # crea su secreto y su clave
ANCHOR_SECRET=… npx @mesh2play/anchor --hub https://hub.mijuego.com --game race --proxy
```

`npx @mesh2play/anchor --help` da la lista de opciones: `--world`, `--port` (o `PORT`), `--proxy`, `--links`, `--mbps`.

## createAnchor

```ts
import { anchorKey, createAnchor } from '@mesh2play/anchor';

const anchor = await createAnchor({ hub: 'https://hub.mijuego.com', game: { id: 'race' }, secret: process.env.ANCHOR_SECRET! });
anchor.key;                    // para `anchors` del hub; la misma que anchorKey(secret)
anchor.stats();                // { links, carrying, watching, hub }
await anchor.close();          // suelta a sus jugadores, que se enlazan con la siguiente
```

Se resuelve en cuanto escucha, y entra en el hub por su cuenta, una y otra vez hasta que puede: un hub caído, o que aún no tiene su clave en la lista, no la detiene.

| Opción | |
|---|---|
| `hub`, `game`, `world` | Como en `joinWorld`. La `version` del juego solo importa con `things` |
| `secret` | Un texto que solo conoce esta ancla, de 32 caracteres como mínimo: su clave sale de él, así que no hay nada que guardar en disco |
| `port`, o `server` | Dónde escucha (8788 por defecto), o un servidor HTTP tuyo: responde a `/link` (los enlaces de los jugadores), `/ping` y `/health` |
| `things`, `watch` | Las cosas compartidas del juego, para [vigilar lo que dan](/es/guide/anchors#para-que-vigile-lo-que-dan-las-cosas); cuántas a la vez como mucho (200 por defecto) |
| `maxLinks`, `maxPerAddress` | Jugadores a la vez (2.000 por defecto), y desde una misma dirección (64 por defecto) |
| `bytesPerSecond`, `bytesPerPair` | Lo que lleva para otros en un segundo: en total (12.000.000 por defecto, unos 100 Mbit/s) y para una pareja (64.000 por defecto) |
| `trustProxy` | Detrás de un proxy o del balanceador de una nube: las direcciones de los jugadores llegan en `X-Forwarded-For` |
| `log` | Dónde cuenta lo que pasa (la consola por defecto) |

## Lo que hay debajo

`AnchorDoor` y `AnchorLink`, en [`@mesh2play/weave`](/es/packages/weave#anclas), son los dos extremos del enlace: un WebSocket en el que cada lado demuestra su clave firmando lo que el otro se ha inventado. El hub deja entrar a un ancla por su clave (`HubClient.anchor`, `Mesh2Play.signInAsAnchor`), sin crear ninguna cuenta.

[API completa (en inglés) →](/api/)
