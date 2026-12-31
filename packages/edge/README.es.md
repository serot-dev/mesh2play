[English](README.md) · **Español**

# @mesh2play/edge

Un edge hub, **opcional**: un servidor tuyo que siempre está en la malla de los jugadores. Los presenta entre sí, lleva los mensajes de los que no pueden enlazarse, pregunta al hub por todos a la vez y vigila lo que dan las cosas compartidas. Para Node 20 o posterior; el juego no lo importa.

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
| `things`, `watch` | Las cosas compartidas del juego, para vigilar lo que dan; cuántas a la vez como mucho (200 por defecto) |
| `maxLinks`, `maxPerAddress` | Jugadores a la vez (2.000 por defecto), y desde una misma dirección (64 por defecto) |
| `bytesPerSecond`, `bytesPerPair` | Lo que lleva para otros en un segundo: en total (12.000.000 por defecto, unos 100 Mbit/s) y para una pareja (64.000 por defecto) |
| `trustProxy` | Detrás de un proxy o del balanceador de una nube: las direcciones de los jugadores llegan en `X-Forwarded-For` |
| `log` | Dónde cuenta lo que pasa (la consola por defecto) |

## Lo que hay debajo

`EdgeDoor` y `EdgeLink`, en [`@mesh2play/weave`](https://serot-dev.github.io/mesh2play/es/packages/weave#edge-hubs), son los dos extremos del enlace: un WebSocket en el que cada lado demuestra su clave firmando lo que el otro se ha inventado. El hub deja entrar a un edge hub por su clave (`HubClient.signInAsEdge`, `Mesh2Play.signInAsEdge`), sin crear ninguna cuenta.

## Qué aporta

| | Sin edge hub | Con edge hub |
|---|---|---|
| Dos jugadores cuyas redes bloquean UDP (algunas oficinas, colegios, hoteles, algún operador móvil) | Ven la sala, pero no juegan en vivo salvo que algún jugador esté enlazado con los dos | Juegan en vivo, a través del edge hub |
| El primer enlace que abre un jugador | Señalizado por el hub: 1 a 2 s en PHP, unos cientos de ms en Node | A través del edge hub, en unas pocas idas y vueltas; mientras se abre, los dos ya juegan a través de él |
| Una pareja que no puede enlazarse y no tiene a nadie en medio | Se busca quien la lleve a los 6 s | El edge hub, al momento |
| Lo que da de valor un comité | Hasta `committeeValuePerHour`, o `witnessedValuePerHour` si el hub encuentra un jugador que lo vigile | Sin límite y sin espera, lo que vigiló el edge hub: es tu propia máquina |
| Lo que cada jugador pregunta al hub ancla para encontrar a los demás (quién hay, las primeras señales) | Una petición de cada uno cada pocos segundos | Unas pocas por segundo entre todos: 22 en lugar de 718 con 2.000 jugadores ([medido](https://serot-dev.github.io/mesh2play/es/guide/scaling#edge-hubs)) |
| Noticias, ajustes y quién está vetado | Pasan de jugador a jugador en segundos | Lo mismo, a un salto de todos |

## Qué cuesta

- **Un servidor.** Basta el más pequeño (unos 5 € al mes, o el plan gratuito de una nube que ejecute contenedores), con Node 20 o posterior y HTTPS delante. Es una cosa más que mantener en marcha y actualizar.
- **Su ancho de banda,** solo por las parejas que lleva: una que juega a 30 mensajes por segundo en cada sentido ocupa unos 0,15 Mbit/s. Quien se enlaza directamente con los demás no le cuesta casi nada.
- **Trabajo.** Medido en un núcleo con 2.000 jugadores: enlazados y quietos, un 3 %; preguntar al hub por ellos, un 15 %; 200 parejas jugando a través de él sin parar (12.000 mensajes por segundo), un 30 %. Los jugadores que ya no caben van al edge hub siguiente, o se apañan sin él.
- **Ve quién habla con quién** y desde qué dirección, igual que el hub. No puede leer qué: los mensajes que pasan por él van sellados de extremo a extremo, como con cualquiera que lleve mensajes.
- **Habla TCP** (WebSocket), así que llega a todas partes, pero un paquete perdido retrasa al siguiente. Por eso un enlace directo siempre va primero, y se prefiere a un jugador que pueda llevar a la pareja cuando está igual de cerca.

## Cuándo no lo necesitas

- Salas de amigos, unos cientos de jugadores, o un juego en el que da igual tardar un segundo en enlazarse.
- Ninguno de tus jugadores está en una red que bloquee UDP. `world.net()` dice en qué red está cada uno, y la página del staff cómo está conectado: mira antes de pagar.
- Lo que dan tus cosas vale poco: basta con `committeeValuePerHour`.

Frente a un [servidor TURN](https://serot-dev.github.io/mesh2play/es/guide/turn#que-hace-cada-uno-y-como-ponerlo): TURN solo reenvía las parejas que se lo piden, también por UDP; un edge hub además presenta, vigila y pasa cosas, y no necesita una contraseña por jugador.

## Ponlo en marcha

1. Crea su clave. El secreto se queda con el edge hub; la clave va al hub.

   ```bash
   npx @mesh2play/edge key
   ```

2. Ponlo en la lista del hub, con la dirección que usarán los jugadores:

   ```php
   // config.php
   'edges' => [['url' => 'https://edge.mijuego.com', 'key' => '64fe91…', 'region' => 'eu']],
   ```

   ```ts
   createHub({ secret, edges: [{ url: 'https://edge.mijuego.com', key: '64fe91…', region: 'eu' }] });
   ```

3. Arráncalo, con HTTPS delante (Caddy, nginx o el de tu nube): una página en `https://` solo abre enlaces `wss://`.

   ```bash
   EDGE_SECRET=… npx @mesh2play/edge --hub https://hub.mijuego.com --app race --proxy
   ```

   ```
   # Caddyfile
   edge.mijuego.com {
     reverse_proxy 127.0.0.1:8788
   }
   ```

`--app` es el `id` que la app da a `joinWorld`. `--proxy` toma las direcciones de los jugadores de `X-Forwarded-For`: úsalo detrás de un proxy, y nunca sin él. `GET /health` dice cómo está: `200` cuando ya ha entrado en el hub. El [panel](https://serot-dev.github.io/mesh2play/es/guide/operations#la-pagina-del-staff) del hub también lo dice, en «Conectados», con cuántos juegan a través de él, y avisa si hay dos a la vez con la misma clave.

Los jugadores lo encuentran en la respuesta del hub al entrar, se enlazan con él por sí solos, preguntan al hub a través de él, y `world.net().edge` dice con cuál. La lista la da siempre el hub: para no usar ninguno, quítalo de `edges`.

## Varios

Pon tantos como quieras, uno o más por región: cada jugador los mide al entrar y se queda con el más cercano. Cuando uno se va, sus jugadores pasan al siguiente en uno o dos segundos. Los jugadores de una misma sala pueden estar en distintos: el hub ancla sabe quién hay en ella. Dos que necesiten uno en medio se encuentran en cualquiera de los suyos. Si se caen todos, los jugadores preguntan ellos mismos al hub ancla. Para cambiar la versión de uno, páralo con `SIGTERM`: antes suelta a sus jugadores.

## Para que vigile lo que dan las cosas

Una cosa compartida que [da algo de valor](https://serot-dev.github.io/mesh2play/es/guide/things#lo-que-da) merece que la vigilen desde fuera de su comité: el hub sortea quién lo hace, y un edge hub siempre va primero. Dale las cosas compartidas del juego, en el mismo archivo que usa el juego, y su versión:

```ts
import { createEdge } from '@mesh2play/edge';
import { things } from './things'; // cofre, boss… como los recibe `joinWorld`

const edge = await createEdge({
  hub: 'https://hub.mijuego.com',
  app: { id: 'arena', version: '1.4.0' }, // a quien juega con otra versión no lo vigila
  secret: process.env.EDGE_SECRET!,
  things,
});
process.on('SIGTERM', () => void edge.close().then(() => process.exit(0)));
```

Ejecuta cada tick con las reglas del juego, desde que la cosa era nueva, y firma lo que da. El hub acepta lo que firmó sin límite, sin retención y sin auditoría, porque la máquina es tuya: **guarda su secreto como guardas el del hub.** Quien lo tenga puede dar fe del botín. Nada más: no entra como un jugador, ni lee sus señales, ni las cambia, ni saca a nadie de una sala. Para retirar una clave, quítala de `edges`.

---

Mesh2Play 0.5.0 · desarrollado por Serot.Dev · Licencia MIT
