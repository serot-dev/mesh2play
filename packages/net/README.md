# @mesh2play/net

Networking for Mesh2Play: WebSocket, WebTransport (HTTP/3, UDP) and WebRTC transports with reliable and unreliable lanes, Zod-validated routing, rate limits and connection tickets.

```bash
npm i @mesh2play/net
```

```ts
import { WsServerTransport, MessageRouter, msgpackCodec, connectBest } from '@mesh2play/net';

const transport = new WsServerTransport(wss, { codec: msgpackCodec(), authenticate: (req) => session(req) });
const router = new MessageRouter().on('input', InputSchema, (conn, msg) => game.input(conn.meta, msg));
transport.onConnection((c) => router.attach(c));

// client: UDP when possible, WebSocket otherwise
const net = await connectBest({ webTransport: { url, ticket }, webSocket: { url: wsUrl } });
net.send({ t: 'pos', x, y }, { reliable: false });
```

Docs: [English](https://serot-dev.github.io/mesh2play/packages/net) · [Español](https://serot-dev.github.io/mesh2play/es/packages/net) · [GitHub](https://github.com/serot-dev/mesh2play) · MIT

## Signalling with no server

`ManualSignaler` exchanges the WebRTC handshake as short codes players pass by copy/paste, QR or chat.

---

Mesh2Play 0.3.0 · developed by Serot.Dev · MIT License
