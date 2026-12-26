# Networking & UDP

Browsers do not allow raw UDP sockets. They do offer two standard ways to get UDP-like delivery, and Mesh2Play supports both, with WebSocket as a universal fallback.

| Transport | Under the hood | Unreliable lane | Use it for |
|---|---|---|---|
| **WebTransport** | HTTP/3 over QUIC (UDP) | ✅ datagrams | client ↔ server, lowest latency |
| **WebRTC** | SCTP over DTLS over UDP | ✅ `ordered:false, maxRetransmits:0` | peer ↔ peer (Mesh mode nodes, P2P matches) |
| **WebSocket** | TCP | ❌ (always reliable) | fallback that works on every network |
| **Memory** | in-process | ✅ (with simulated loss) | tests, bots, benchmarks |

## Reliable vs unreliable

Every `send` accepts a lane:

```ts
conn.send({ t: 'buy', item: 'potion' });                 // reliable: arrives, in order
conn.send({ t: 'pos', x, y }, { reliable: false });     // unreliable: may drop, never waits
```

Over TCP a single lost packet freezes everything behind it (head-of-line blocking). On the unreliable lane a lost position is simply replaced by the next one. Rule of thumb: **state that is resent anyway → unreliable; actions and value → reliable.** Transports without an unreliable lane deliver it reliably, so your code never changes.

## Automatic best transport

```ts
import { connectBest } from '@mesh2play/weave';
import { msgpackCodec } from '@mesh2play/weave/msgpack';

const net = await connectBest({
  codec: msgpackCodec(),
  webTransport: { url: 'https://game.example.com:4433/game', ticket: getTicket },
  webSocket: { url: `wss://${location.host}/ws` },
  timeoutMs: 3000,
});
net.kind; // 'webtransport' or 'websocket'
```

Some corporate, school or hotel networks block UDP; the client then falls back to WebSocket on its own.

## Authentication for UDP transports: tickets

WebTransport and WebRTC do not carry your session cookie. The client first asks for a **ticket** over HTTPS (where the cookie *is* sent) and presents it as the first message:

```ts
// HTTPS endpoint (cookie-authenticated)
const tickets = new TicketIssuer(process.env.TICKET_SECRET!);
app.post('/api/ticket', requireSession, async (req, res) => res.json({ ticket: await tickets.issue(req.account.id) }));

// WebTransport server
const transport = new WebTransportServerTransport({
  sessions: h3.sessionStream('/game'),
  codec: msgpackCodec(),
  authenticate: async (ticket) => {
    const id = await tickets.redeem(ticket);   // HMAC-signed, expires in 30 s, single use
    return id ? { accountId: id } : null;
  },
});
```

## WebTransport server on Node

Node has no built-in WebTransport yet. Mesh2Play's transport accepts sessions from any library that exposes standard session objects; on Node, `@fails-components/webtransport` works and is what Mesh2Play's tests use:

```ts
import { Http3Server } from '@fails-components/webtransport';
const h3 = new Http3Server({ port: 4433, host: '0.0.0.0', secret, cert, privKey });
h3.startServer();
```

You need a TLS certificate for your domain (Let's Encrypt works). For local development, a self-signed ECDSA certificate valid ≤ 14 days plus `serverCertificateHashes` on the client.

## WebRTC peers

```ts
// Server: a signalling hub that only forwards offers/answers/candidates and stamps the real sender.
const relay = new SignalingRelay((from, to) => sameRoom(from, to));
transport.onConnection((c) => relay.register(c.meta.peerId, c));
router.on('rtc', RtcSignalSchema, (c, m) => relay.relay(c.meta.peerId, m));

// Peers
const peer = new RtcPeer({ signaler: wsClient, remote: 'node-42', initiator: me < 'node-42', iceServers });
peer.send({ t: 'vote', ... });                       // reliable channel
peer.send({ t: 'pos', x, y }, { reliable: false }); // "fast" channel, UDP-like
```

`iceServers` are the STUN servers that let players on different networks find each other (needed over the internet) and, optionally, a TURN relay for the networks that allow no direct connection. With a hub, take them from `hub.iceServers()`, which serves what the hub is configured with (free public STUN by default): see [Connecting players over the internet](/guide/hub#connecting-players-over-the-internet-stun-and-turn).

::: warning Privacy
Direct WebRTC reveals each peer's IP address to the other. Under GDPR treat it as personal data: to hide IPs, add a TURN relay in `iceServers` **and** set `privacy: 'relay'` (`new RtcPeer({ …, privacy: 'relay' })`, or `rtc: { iceServers, privacy: 'relay' }` in `PeerLinks`), or ask for informed consent. A TURN server alone is not enough: the browser still sends its local and public addresses as candidates. `privacy: 'relay'` forces relay-only connections, signals only relay candidates (with their related address blanked), and ignores the other side's direct candidates.
:::

## Validation and rate limits

Whatever the transport, plug the connection into a `MessageRouter`: Zod validation, per-connection token bucket, strikes and automatic kick. See [`@mesh2play/weave`](/packages/weave).
