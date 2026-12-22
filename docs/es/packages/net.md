# @mesh2play/net

Transportes intercambiables con carriles fiable y no fiable, codecs, rutas validadas, límites de ritmo y tickets de conexión. Ver [Red y UDP](/es/guide/networking) para la visión general.

```bash
npm i @mesh2play/net ws   # ws solo en el servidor
```

## Interfaces comunes

- **`Connection`** (lado servidor): `send(msg, { reliable? })`, `onMessage`, `onClose`, `close`, `meta`, `kind`.
- **`ClientChannel`** (lado cliente): `send(msg, { reliable? })`, `onMessage`, `onStatus`, `close`, `status`, `kind`.

El código de tu juego es el mismo con cualquier transporte.

## Codecs

```ts
jsonCodec;        // legible, para depurar
msgpackCodec();   // binario, recomendado en producción
```

## WebSocket

```ts
// servidor
const wss = new WebSocketServer({ server: httpServer, path: '/ws', maxPayload: 4096 });
const transport = new WsServerTransport(wss, {
  codec: msgpackCodec(), allowedOrigins: ['https://mijuego.com'], maxMessageBytes: 4096, heartbeatMs: 15000,
  authenticate: async (req) => (await auth.authenticate(readCookie(req.headers.cookie, 'sid'))) ?? null,
});
// cliente
const ws = new WebSocketClient(`wss://${location.host}/ws`, { codec: msgpackCodec() });
```

Rechaza orígenes no permitidos (4003) y clientes sin autenticar (4001), descarta mensajes demasiado grandes, cierra conexiones muertas, y el cliente reconecta con espera creciente (salvo tras 4001/4003). El límite de `ws` en el servidor (`maxPayload`) se ajusta a `maxMessageBytes`, así que `ws` nunca acumula más. Los tipos de `net` (y de `mesh` y `sdk`, que los reutilizan) nombran los tipos WebRTC del navegador (`RTCPeerConnection`, `MediaStream`): un proyecto de servidor que los importe necesita `"lib": ["ES2022", "DOM"]` o `skipLibCheck`. La parte de servidor de `ws` se tipa por forma, así que una build de navegador no necesita `@types/node`. En Node anterior a 22 (sin `WebSocket` global), pásale uno al cliente: `new WebSocketClient(url, { WebSocketImpl: WebSocket })` con `import { WebSocket } from 'ws'`.

## WebTransport (HTTP/3, UDP)

```ts
// servidor (Node: @fails-components/webtransport)
const transport = new WebTransportServerTransport({ sessions: h3.sessionStream('/game'), codec, authenticate: (t) => tickets.redeem(t) });
// cliente
const wt = new WebTransportClient('https://juego.ejemplo.com:4433/game', { codec, ticket: getTicket });
wt.send({ t: 'pos', x, y }, { reliable: false });   // datagrama
```

Los mensajes fiables van por un stream con tramas de longitud; los no fiables, por datagramas (≤ 1100 bytes; los más grandes pasan solos al canal fiable).

## WebRTC (P2P)

```ts
const relay = new SignalingRelay((from, to) => permitido(from, to));        // servidor
const peer = new RtcPeer({ signaler, remote: 'node-7', initiator, iceServers }); // pares
```

Dos canales de datos: `reliable` (ordenado) y `fast` (sin orden ni reenvíos). El relé marca el remitente real, así que nadie puede hacerse pasar por otro.

Un mensaje de más de 16 KiB va en trozos numerados por el canal fiable y se junta en el otro lado (los navegadores aceptan de 64 a 256 KiB en un mensaje), hasta 8 MiB; uno más grande no se envía. `send` nunca lanza: un mensaje que el canal no acepta (cerrándose, con el búfer lleno) se descarta, como en un enlace que se ha ido.

El estado pasa a `open` solo cuando **los dos** lados lo están: cada uno lo anuncia por su canal fiable en cuanto se abre y espera a oír al otro, así que un mensaje enviado justo cuando salta `open` nunca se pierde porque el otro lado aún se estuviera abriendo. Un par de la 0.3.0, que no lo anuncia, se da por abierto a los 1,5 s.

## connectBest

```ts
const net = await connectBest({ codec, webTransport: { url, ticket }, webSocket: { url }, timeoutMs: 3000 });
```

Sea cual sea, reconecta sola tras un corte. Mientras está desconectada, los mensajes fiables esperan (hasta 100) y los no fiables se descartan: una posición vieja enviada tarde solo está mal.

## Transporte en memoria

```ts
const server = new MemoryTransport<Meta>({ latencyMs: 40, unreliableLoss: 0.05 });
server.onConnection((c) => router.attach(c));
const bot = server.connect({ accountId: 'bot-1' });
```

Para tests, bots y pruebas de carga, con latencia y pérdida de paquetes simuladas en el carril no fiable.

## MessageRouter

```ts
const router = new MessageRouter<Meta>({
  burst: 30, perSecond: 20, maxStrikes: 20,
  now: () => Date.now(),            // o el reloj del juego para simulaciones más rápidas que el tiempo real
  onReject: (conn, reason, detail) => log.warn({ who: conn.meta, reason }),
});
router.on('chat', ChatSchema, (conn, msg) => chat.say(conn.meta, msg.text), 3); // cuesta 3 fichas
transport.onConnection((conn) => router.attach(conn));
```

Rechazos: `malformed`, `unknown_type`, `invalid`, `rate_limited` (suman falta) y `handler_error` (no suma: es un fallo de tu código).

## TicketIssuer

```ts
const tickets = new TicketIssuer(process.env.TICKET_SECRET!, 30_000);
const t = await tickets.issue(accountId);     // por HTTPS, autenticado con la cookie
await tickets.redeem(t);                      // → accountId una vez; null si es falso, caducado o reutilizado
```

## Tramas y límites

`frame(bytes)` / `FrameReader` implementan tramas `[u32 longitud][datos]` con tamaño máximo, usadas por los transportes de stream.

[Referencia completa (inglés) →](/api/)

## Señalización sin servidor

`ManualSignaler` intercambia el apretón de manos WebRTC como códigos cortos (copiar y pegar, QR, chat). Mira [Juegos sin servidor](/es/recipes/serverless).

```ts
const sig = new ManualSignaler('host');
const peer = new RtcPeer({ signaler: sig, remote: 'guest', initiator: true });
await sig.settled(); mostrar(sig.export()); sig.import(codigoRespuesta);
```

## VoiceChat

Voz de jugador a jugador con audio WebRTC y la señalización del juego: solo hablan los jugadores que se han unido entre sí, `mute()` para pulsar y hablar, `privacy: 'relay'` para ocultar direcciones, `proximityVolume(distancia)` para bajar el volumen con la distancia. Mira [Voz](/es/recipes/voice).

## FloodWatch

Avisa a un host de que su línea está siendo inundada (la mayoría de los pares pierden la mitad de sus paquetes durante dos segundos) para que ceda el puesto a su suplente antes de caer. Mira [Seguridad](/es/guide/security#las-ip-de-los-jugadores-sin-coste).

`Negotiator` es la mitad de señalización de una conexión WebRTC (oferta, respuesta, candidatos, privacidad de IP), compartida por `RtcPeer` y `VoiceChat`; `sameNetwork` dice si los dos lados se vieron en una misma dirección pública (tras un mismo router; nunca con `privacy: 'relay'`); las señales llevan un `ch` opcional para que varias conexiones con el mismo par no se mezclen. Un `RtcPeer` que no se ha abierto a los 3 s, y otra vez a los 8 s, vuelve a enviar lo que puede haberse perdido por el camino (`resend`: su oferta o respuesta y sus candidatos; `knock`: «estoy aquí» al lado que ofrece), y la misma oferta recibida dos veces vuelve a recibir su respuesta.

## Otras utilidades

| Export | Para qué sirve |
|---|---|
| `BaseConnection`, `Listeners` | Piezas para escribir tu propio transporte (listas de oyentes con baja). |
| `encodeBytes(codec, msg)` | Codifica con cualquier códec y siempre devuelve bytes, para transportes binarios. |
| `DEFAULT_MAX_FRAME`, `DEFAULT_MAX_DATAGRAM` | Límites por defecto de una trama y de un datagrama (mira [Tramas y límites](#tramas-y-limites)). |
