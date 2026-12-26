---
description: "Anclas, opcionales: un servidor pequeño que siempre está en la malla de los jugadores. Qué aporta, qué cuesta, cuándo no usarla y cómo ponerla en marcha."
---
# Anclas (opcionales)

Un **ancla** es un jugador que siempre está: un programa pequeño en un servidor tuyo que mantiene un enlace con cada jugador del juego. No juega a nada. Presenta a los jugadores entre sí, lleva los mensajes de los que no pueden enlazarse y puede vigilar lo que dan las cosas compartidas del juego.

**Un juego no la necesita.** Los jugadores se enlazan entre ellos, se llevan los mensajes unos a otros y mantienen las cosas en marcha por sí solos, y el hub puede seguir en un hosting compartido. Añade un ancla por lo que aporta y quítala cualquier día: nadie tiene que actualizar el juego, y si se cae el juego sigue como si nunca hubiera estado.

## Qué aporta

| | Sin ancla | Con ancla |
|---|---|---|
| Dos jugadores cuyas redes bloquean UDP (algunas oficinas, colegios, hoteles, algún operador móvil) | Ven la sala, pero no juegan en vivo salvo que algún jugador esté enlazado con los dos | Juegan en vivo, a través del ancla |
| El primer enlace que abre un jugador | Señalizado por el hub: 1 a 2 s en PHP, unos cientos de ms en Node | A través del ancla, en unas pocas idas y vueltas; mientras se abre, los dos ya juegan a través de ella |
| Una pareja que no puede enlazarse y no tiene a nadie en medio | Se busca quien la lleve a los 6 s | El ancla, al momento |
| Lo que da de valor un comité | Hasta `committeeValuePerHour`, o `witnessedValuePerHour` si el hub encuentra un jugador que lo vigile | Sin límite y sin espera, lo que vigiló el ancla: es tu propia máquina |
| Noticias, ajustes y quién está vetado | Pasan de jugador a jugador en segundos | Lo mismo, a un salto de todos |

## Qué cuesta

- **Un servidor.** Basta el más pequeño (unos 5 € al mes, o el plan gratuito de una nube que ejecute contenedores), con Node 20 o posterior y HTTPS delante. Es una cosa más que mantener en marcha y actualizar.
- **Su ancho de banda,** solo por las parejas que lleva: una que juega a 30 mensajes por segundo en cada sentido ocupa unos 0,15 Mbit/s. Quien se enlaza directamente con los demás no le cuesta casi nada.
- **Trabajo.** Medido en un núcleo: 1.000 jugadores enlazados y quietos, un 3 %; 200 parejas jugando a través de ella sin parar (12.000 mensajes por segundo), dos tercios. Los jugadores que ya no caben van al ancla siguiente, o se apañan sin ella.
- **Ve quién habla con quién** y desde qué dirección, igual que el hub. No puede leer qué: los mensajes que pasan por ella van sellados de extremo a extremo, como con cualquiera que lleve mensajes.
- **Habla TCP** (WebSocket), así que llega a todas partes, pero un paquete perdido retrasa al siguiente. Por eso un enlace directo siempre va primero, y se prefiere a un jugador que pueda llevar a la pareja cuando está igual de cerca.

## Cuándo no la necesitas

- Salas de amigos, unos cientos de jugadores, o un juego en el que da igual tardar un segundo en enlazarse.
- Ninguno de tus jugadores está en una red que bloquee UDP. `world.net()` dice en qué red está cada uno, y la página del staff cómo está conectado: mira antes de pagar.
- Lo que dan tus cosas vale poco: basta con `committeeValuePerHour`.

Un [hub edge](/es/guide/hub#con-joinworld-opcional-y-cuando-merece-la-pena) es otra cosa: quita al hub principal las *peticiones* (quién está, las primeras señales). Un ancla mantiene *enlaces*. A un juego que ha superado las peticiones de un hub PHP le hace falta un edge; a uno cuyos jugadores no llegan unos a otros, un ancla. Pueden estar en la misma máquina. Frente a un [servidor TURN](/es/guide/hub#conectar-jugadores-por-internet-stun-y-turn): TURN solo reenvía las parejas que se lo piden, también por UDP; un ancla además presenta, vigila y pasa cosas, y no necesita una contraseña por jugador.

## Ponla en marcha

1. Crea su clave. El secreto se queda con el ancla; la clave va al hub.

   ```bash
   npx @mesh2play/anchor key
   ```

2. Ponla en la lista del hub, con la dirección que usarán los jugadores:

   ```php
   // config.php
   'anchors' => [['url' => 'https://ancla.mijuego.com', 'key' => '64fe91…', 'region' => 'eu']],
   ```

   ```ts
   createHub({ secret, anchors: [{ url: 'https://ancla.mijuego.com', key: '64fe91…', region: 'eu' }] });
   ```

3. Arráncala, con HTTPS delante (Caddy, nginx o el de tu nube): una página en `https://` solo abre enlaces `wss://`.

   ```bash
   ANCHOR_SECRET=… npx @mesh2play/anchor --hub https://hub.mijuego.com --game race --proxy
   ```

   ```
   # Caddyfile
   ancla.mijuego.com {
     reverse_proxy 127.0.0.1:8788
   }
   ```

`--game` es el `id` que el juego da a `joinWorld`. `--proxy` toma las direcciones de los jugadores de `X-Forwarded-For`: úsalo detrás de un proxy, y nunca sin él. `GET /health` dice cómo está: `200` cuando ya ha entrado en el hub.

Los jugadores la encuentran en la respuesta del hub al entrar, se enlazan con ella por sí solos, y `world.net().anchor` dice con cuál. Para no usar ninguna en algún juego, `joinWorld({ anchors: false })`.

## Varias

Pon tantas como quieras, una o más por región: cada jugador las mide al entrar y se queda con la más cercana. Cuando una se va, sus jugadores pasan a la siguiente en uno o dos segundos. Dos jugadores enlazados con anclas distintas que necesiten una en medio se encuentran en cualquiera de las dos. Para cambiar la versión de una, párala con `SIGTERM`: antes suelta a sus jugadores.

## Para que vigile lo que dan las cosas

Una cosa compartida que [da algo de valor](/es/guide/how-it-works#lo-que-da) merece que la vigilen desde fuera de su comité: el hub sortea quién lo hace, y un ancla siempre va primero. Dale las cosas compartidas del juego, en el mismo archivo que usa el juego, y su versión:

```ts
import { createAnchor } from '@mesh2play/anchor';
import { things } from './things'; // cofre, boss… como los recibe `joinWorld`

const anchor = await createAnchor({
  hub: 'https://hub.mijuego.com',
  game: { id: 'arena', version: '1.4.0' }, // a quien juega con otra versión no lo vigila
  secret: process.env.ANCHOR_SECRET!,
  things,
});
process.on('SIGTERM', () => void anchor.close().then(() => process.exit(0)));
```

Ejecuta cada tick con las reglas del juego, desde que la cosa era nueva, y firma lo que da. El hub acepta lo que firmó sin límite, sin retención y sin auditoría, porque la máquina es tuya: **guarda su secreto como guardas el del hub.** Quien lo tenga puede dar fe del botín. Para retirar una clave, quítala de `anchors`.
