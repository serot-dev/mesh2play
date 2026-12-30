---
description: "Conecta a gente en redes distintas con Mesh2Play: STUN gratis, puesto de serie, y TURN para las pocas redes que lo necesitan."
---
# STUN y TURN

**Tendrás** a casi todo el mundo enlazado sin hacer nada: STUN ya viene puesto. TURN es opcional, para las redes que no dejan pasar otra cosa.

<Drawing name="turn" />

## Qué hace cada uno, y cómo ponerlo

Los jugadores se conectan entre ellos directamente (WebRTC): el hub los presenta y, a partir de ahí, la partida va de jugador a jugador. Cada jugador está detrás del router de su casa o de su red móvil, que no conoce a los demás, así que intervienen dos piezas más. Las dos son estándar de WebRTC y ninguna ejecuta el juego.

| Pieza | Qué hace | ¿Hace falta? | Coste |
|---|---|---|---|
| **STUN** | Le dice a cada navegador su dirección pública («así es como te veo»), para que dos jugadores de redes distintas se encuentren. No ve nada de la partida. | **Sí**, para jugar por internet. Sin él los jugadores solo se conectan en la misma red (una wifi de casa), y ni siquiera ahí con algunos routers. | Gratis: servidores STUN públicos |
| **TURN** | Reenvía el tráfico de las redes que no permiten ninguna conexión directa (algunas operadoras móviles, empresas, universidades y algunos routers de casa). | Opcional: un plan B para esos jugadores, o para ocultar la dirección de todos. Con [Weave](/es/guide/connection) va el último: antes los llevan otros jugadores | El ancho de banda del relé: tu propio coturn o un servicio (hay planes gratuitos, con límites) |

**El hub se los entrega al juego.** Cada jugador con sesión recibe la lista de `GET /v1/ice`, así que se configuran en un solo sitio, donde se configura el hub, y el juego no cambia:

```ts
const { iceServers } = await game.hub!.iceServers();
const links = new PeerLinks({ signaler, me, rtc: { iceServers } });
```

- `iceServers` (`ice_servers` en PHP) es la lista de servidores STUN. **Por defecto trae servidores públicos gratuitos** (los de Cloudflare y Google, `DEFAULT_ICE_SERVERS`; el instalador PHP los escribe en `config.php`): suficientes para la mayoría de jugadores. Cámbialos por los tuyos, añade más o vacía la lista.
- `turn` añade tu TURN como **plan B**, nunca en lugar del STUN: el navegador prueba primero la conexión directa y solo reenvía si no puede conectar. El hub da a cada jugador con sesión su propia contraseña, válida `ttl` segundos (12 h por defecto), hecha con un secreto que nunca sale del hub (el `use-auth-secret` de coturn): nadie puede copiarla de la página y usar tu TURN gratis.

```php
// config.php
'ice_servers' => [['urls' => ['stun:stun.cloudflare.com:3478']], ['urls' => ['stun:stun.l.google.com:19302']]],
'turn' => ['urls' => ['turn:turn.mijuego.com:3478', 'turns:turn.mijuego.com:5349'], 'secret' => 'un-secreto-largo-y-aleatorio', 'ttl' => 43200],
```

**Tu propio TURN con coturn** (un VPS pequeño; necesita UDP, así que no vale un hosting web compartido): instala `coturn` y en `/etc/turnserver.conf` pon `use-auth-secret`, `static-auth-secret=` con el mismo secreto que el hub, `realm=turn.mijuego.com`, `listening-port=3478` y, para `turns:`, `tls-listening-port=5349` con un certificado (`cert=`, `pkey=`). Abre esos puertos y el rango de relés (`min-port`/`max-port`) en el cortafuegos.

**TURN de un proveedor, sin servidor propio** (`turnProvider`; `turn_provider` en PHP). Servicios como Cloudflare Realtime TURN reparten contraseñas de poca duración por una API. El hub las pide, para cada jugador con sesión, y las entrega en `GET /v1/ice` con lo demás: **los jugadores no hacen ni ven nada**, y el juego no cambia. La clave del proveedor nunca sale del hub, y las contraseñas de cada jugador dejan de valer al caducar, así que nadie puede copiarlas de una página y gastarte la cuota. El hub pregunta al proveedor una vez por jugador y media vida de las contraseñas (las guarda en memoria en Node y en `data_dir` en PHP, legibles solo por el hub), y si el proveedor falla, los jugadores siguen recibiendo el STUN y el hub vuelve a intentarlo 30 s después.

1. En el panel de Cloudflare: **Realtime → TURN Server → Create**. Guarda el **id de la clave** y el **token de la API** que te muestra (el token, solo una vez).
2. Dáselos al hub:

```ts
import { cloudflareTurn, createHub } from '@mesh2play/hub/server';

const hub = createHub({
  secret: process.env.HUB_SECRET!,
  turnProvider: cloudflareTurn({ keyId: process.env.CF_TURN_KEY_ID!, apiToken: process.env.CF_TURN_API_TOKEN!, ttl: 14400 }),
});
```

```php
// config.php
'turn_provider' => ['provider' => 'cloudflare', 'key_id' => 'tu-id-de-clave', 'api_token' => 'tu-token', 'ttl' => 14400],
```

`ttl` es lo que duran las contraseñas de cada jugador, en segundos (4 h por defecto; de 10 min a 48 h). El TURN de Cloudflare escucha en los puertos 3478, 5349, 80 y 443 (`turns:` en 443 y 5349), así que también atraviesa redes que solo dejan navegar por la web. Cuando se escribió esto, sus primeros 1.000 GB al mes eran gratis; una carrera solo envía las pulsaciones de los jugadores (unos pocos bytes por mensaje), así que dan para muchísimas carreras. Revisa las condiciones actuales antes de contar con ellas.

**Elige un TURN cerca de los jugadores.** Por TURN cada mensaje va al servidor y vuelve: dos amigos uno al lado del otro, retransmitidos por otro continente, juegan con ese viaje de ida y vuelta. El TURN de Cloudflare responde desde el más cercano de sus sitios (anycast); con un TURN de una sola región, elige la de tus jugadores.

**Tres formas de añadir TURN, de la más sencilla a la más segura:** un usuario y una contraseña fijos en `iceServers` (cualquier proveedor; todos los jugadores los ven, así que cualquiera podría gastarte la cuota); tu propio coturn con `turn` (contraseñas que caducan, hechas por el hub); la API de un proveedor con `turnProvider` (contraseñas que caducan, hechas por el proveedor; sin servidor propio). Otro proveedor con API es un adaptador pequeño: en Node, cualquier objeto con `name`, `ttl` y `credentials(account)` es un `TurnProvider` (pasa lo que responda su API por `turnOnly`, que se queda solo con los servidores TURN con usuario y contraseña, comprobados); en PHP, un caso más en `TurnProvider.php`.

**Relevos sin TURN.** Con [Weave](/es/guide/connection) (en salas, en el mundo abierto y en partidas grandes), un jugador que no puede conectar bien con otro pasa por otro jugador enlazado con ambos (de la sala o un vecino de la malla del juego) o por el hub, así que TURN es el último recurso ([Conexión](/es/guide/connection)).

**Direcciones.** La dirección de un jugador la ven el servidor STUN y los jugadores con los que se conecta (su sala, los jugadores que tiene cerca), como en cualquier conexión directa; [Seguridad](/es/guide/security#las-ip-de-los-jugadores-sin-coste) explica cómo ocultarla con TURN y `privacy: 'relay'`.

## Pruébalo

Un móvil con datos y un ordenador en casa, en la misma sala. `world.net()` dice cómo está enlazada cada pareja; el panel, en *Conectados*, también.

## Si algo falla, y qué sigue

- No se enlazan: [Nadie ve a nadie](/es/guide/troubleshooting#nadie-ve-a-nadie).
- Sigue con [el panel y el día a día](/es/guide/operations).
