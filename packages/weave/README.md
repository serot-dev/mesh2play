# @mesh2play/weave

The network of the players of Mesh2Play: direct links and ways through other players, who is near in an open world, trees that many follow, signalling through the hub, chat, voice, and a simulated network for tests. Underneath, transports with a reliable and an unreliable lane: WebRTC, WebSocket, WebTransport (HTTP/3, UDP) and memory.

`joinWorld`, in [`mesh2play`](https://www.npmjs.com/package/mesh2play), puts all of it together: use this package directly for a network of your own.

```bash
npm i @mesh2play/weave      # and ws, on a server of your own
```

```ts
import { HubSignaler, PeerLinks, SimNet, connectBest } from '@mesh2play/weave';
import { msgpackCodec } from '@mesh2play/weave/msgpack';

// Players linked with each other, signalled through the hub.
const signaler = new HubSignaler({ hub, room: 'table-12', peer: me });
const links = new PeerLinks({ signaler, me, rtc: { iceServers } });
links.onMessage((from, msg) => receive(from, msg));
links.connectAll(await signaler.start());
links.broadcast({ x, y }, { reliable: false });

// A server of your own: UDP when possible, WebSocket otherwise.
const net = await connectBest({ codec: msgpackCodec(), webTransport: { url, ticket }, webSocket: { url: wsUrl } });

// Tests: players that crash, networks that split, the same way every time for a seed.
const sim = new SimNet({ seed: 7, loss: 0.02 });
```

Docs: [English](https://serot-dev.github.io/mesh2play/packages/weave) · [Español](https://serot-dev.github.io/mesh2play/es/packages/weave) · [GitHub](https://github.com/serot-dev/mesh2play) · MIT

---

Mesh2Play 0.4.0 · developed by Serot.Dev · MIT License
