# Red y UDP

Los navegadores no permiten sockets UDP sueltos. Sí ofrecen dos vías estándar que entregan como UDP, y Mesh2Play soporta ambas, con WebSocket como respaldo universal.

| Transporte | Por debajo | Carril no fiable | Úsalo para |
|---|---|---|---|
| **WebTransport** | HTTP/3 sobre QUIC (UDP) | ✅ datagramas | cliente ↔ servidor, la menor latencia |
| **WebRTC** | SCTP sobre DTLS sobre UDP | ✅ `ordered:false, maxRetransmits:0` | par ↔ par (nodos de modo Mesh, partidas P2P) |
| **WebSocket** | TCP | ❌ (siempre fiable) | respaldo que funciona en cualquier red |
| **Memoria** | en el proceso | ✅ (con pérdida simulada) | tests, bots, pruebas de carga |

## Fiable y no fiable

Cada `send` acepta un carril:

```ts
conn.send({ t: 'buy', item: 'potion' });                // fiable: llega y en orden
conn.send({ t: 'pos', x, y }, { reliable: false });    // no fiable: puede perderse, nunca espera
```

En TCP un solo paquete perdido congela todo lo que viene detrás (*head-of-line blocking*). En el carril no fiable, una posición perdida simplemente se sustituye por la siguiente. Regla práctica: **estado que se reenvía igualmente → no fiable; acciones y valor → fiable.** Los transportes sin carril no fiable lo entregan de forma fiable, así que tu código no cambia.

## El mejor transporte, automáticamente

```ts
import { connectBest } from '@mesh2play/weave';
import { msgpackCodec } from '@mesh2play/weave/msgpack';

const net = await connectBest({
  codec: msgpackCodec(),
  webTransport: { url: 'https://juego.ejemplo.com:4433/game', ticket: getTicket },
  webSocket: { url: `wss://${location.host}/ws` },
  timeoutMs: 3000,
});
net.kind; // 'webtransport' o 'websocket'
```

Algunas redes de empresa, colegio u hotel bloquean UDP; el cliente vuelve a WebSocket por su cuenta.

## Autenticación en transportes UDP: tickets

WebTransport y WebRTC no llevan tu cookie de sesión. El cliente primero pide un **ticket** por HTTPS (donde la cookie *sí* viaja) y lo presenta como primer mensaje:

```ts
// Ruta HTTPS (autenticada con la cookie)
const tickets = new TicketIssuer(process.env.TICKET_SECRET!);
app.post('/api/ticket', requireSession, async (req, res) => res.json({ ticket: await tickets.issue(req.account.id) }));

// Servidor WebTransport
const transport = new WebTransportServerTransport({
  sessions: h3.sessionStream('/game'),
  codec: msgpackCodec(),
  authenticate: async (ticket) => {
    const id = await tickets.redeem(ticket);   // firmado con HMAC, caduca en 30 s, un solo uso
    return id ? { accountId: id } : null;
  },
});
```

## Servidor WebTransport en Node

Node aún no trae WebTransport. El transporte de Mesh2Play acepta sesiones de cualquier librería que exponga objetos de sesión estándar; en Node funciona `@fails-components/webtransport`, que es lo que usan los tests de Mesh2Play:

```ts
import { Http3Server } from '@fails-components/webtransport';
const h3 = new Http3Server({ port: 4433, host: '0.0.0.0', secret, cert, privKey });
h3.startServer();
```

Necesitas un certificado TLS para tu dominio (Let's Encrypt sirve). En desarrollo, un certificado ECDSA autofirmado válido ≤ 14 días más `serverCertificateHashes` en el cliente.

## Pares WebRTC

```ts
// Servidor: un hub de señalización que solo reenvía ofertas/respuestas/candidatos y marca el remitente real.
const relay = new SignalingRelay((from, to) => sameRoom(from, to));
transport.onConnection((c) => relay.register(c.meta.peerId, c));
router.on('rtc', RtcSignalSchema, (c, m) => relay.relay(c.meta.peerId, m));

// Pares
const peer = new RtcPeer({ signaler: wsClient, remote: 'node-42', initiator: me < 'node-42', iceServers });
peer.send({ t: 'vote', ... });                       // canal fiable
peer.send({ t: 'pos', x, y }, { reliable: false }); // canal «fast», tipo UDP
```

`iceServers` son los servidores STUN que permiten a jugadores de redes distintas encontrarse (necesarios por internet) y, si quieres, un relé TURN para las redes que no permiten conexión directa. Con hub, tómalos de `hub.iceServers()`, que da lo que tenga configurado el hub (STUN públicos gratuitos por defecto): ver [Conectar jugadores por internet](/es/guide/hub#conectar-jugadores-por-internet-stun-y-turn).

::: warning Privacidad
WebRTC directo muestra a cada par la IP del otro. Según el RGPD es un dato personal: para ocultar las IPs, añade un relé TURN en `iceServers` **y** pon `privacy: 'relay'` (`new RtcPeer({ …, privacy: 'relay' })`, o `rtc: { iceServers, privacy: 'relay' }` en `PeerLinks`), o pide consentimiento informado. Un servidor TURN solo no basta: el navegador sigue enviando sus direcciones local y pública como candidatos. `privacy: 'relay'` fuerza conexiones solo por relé, envía solo candidatos de relé (con su dirección relacionada en blanco) e ignora los candidatos directos del otro lado.
:::

## Validación y límites

Sea cual sea el transporte, conecta la conexión a un `MessageRouter`: validación con Zod, cubo de fichas por conexión, faltas y expulsión automática. Ver [`@mesh2play/weave`](/es/packages/weave).
