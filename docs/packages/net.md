# @mesh2play/net

Swappable transports with reliable and unreliable lanes, codecs, validated routing, rate limits and connection tickets. See [Networking & UDP](/guide/networking) for the big picture.

```bash
npm i @mesh2play/net ws   # ws only on the server
```

## Common interfaces

- **`Connection`** (server side): `send(msg, { reliable? })`, `onMessage`, `onClose`, `close`, `meta`, `kind`.
- **`ClientChannel`** (client side): `send(msg, { reliable? })`, `onMessage`, `onStatus`, `close`, `status`, `kind`.

Your game code is the same for every transport.

## Codecs

```ts
jsonCodec;        // readable, for debugging
msgpackCodec();   // binary, recommended in production
```

## WebSocket

```ts
// server
const wss = new WebSocketServer({ server: httpServer, path: '/ws', maxPayload: 4096 });
const transport = new WsServerTransport(wss, {
  codec: msgpackCodec(), allowedOrigins: ['https://mygame.com'], maxMessageBytes: 4096, heartbeatMs: 15000,
  authenticate: async (req) => (await auth.authenticate(readCookie(req.headers.cookie, 'sid'))) ?? null,
});
// client
const ws = new WebSocketClient(`wss://${location.host}/ws`, { codec: msgpackCodec() });
```

Rejects bad origins (4003) and unauthenticated clients (4001), drops oversized messages, closes dead connections, and the client reconnects with backoff (not after 4001/4003). The server's `ws` limit (`maxPayload`) is set to `maxMessageBytes`, so `ws` never buffers more. The types of `net` (and of `mesh` and `sdk`, which re-use them) name the browser's WebRTC types (`RTCPeerConnection`, `MediaStream`): a server project that imports them needs `"lib": ["ES2022", "DOM"]` or `skipLibCheck`. The server side of `ws` is typed by shape, so a browser build needs no `@types/node`. In Node before 22 (no global `WebSocket`), pass the client one: `new WebSocketClient(url, { WebSocketImpl: WebSocket })` with `import { WebSocket } from 'ws'`.

## WebTransport (HTTP/3, UDP)

```ts
// server (Node: @fails-components/webtransport)
const transport = new WebTransportServerTransport({ sessions: h3.sessionStream('/game'), codec, authenticate: (t) => tickets.redeem(t) });
// client
const wt = new WebTransportClient('https://game.example.com:4433/game', { codec, ticket: getTicket });
wt.send({ t: 'pos', x, y }, { reliable: false });   // datagram
```

Reliable messages use a length-prefixed stream; unreliable ones use datagrams (≤ 1100 bytes, larger ones go reliable automatically).

## WebRTC (P2P)

```ts
const relay = new SignalingRelay((from, to) => allowed(from, to));       // server
const peer = new RtcPeer({ signaler, remote: 'node-7', initiator, iceServers }); // peers
```

Two data channels: `reliable` (ordered) and `fast` (unordered, no retransmits). The relay stamps the real sender, so peers cannot spoof each other.

A message bigger than 16 KiB goes in numbered pieces on the reliable channel and is put together on the other side (browsers take 64 to 256 KiB in one message), up to 8 MiB; a bigger one is not sent. `send` never throws: a message the channel will not take (closing, its buffer full) is dropped, as on a link that went.

The status turns `open` only when **both** sides are: each says so on its reliable channel as soon as it opens and waits to hear the other, so a message sent the moment `open` fires is never lost because the other side was still opening. A peer of 0.3.0, which does not say so, is taken as open after 1.5 s.

## connectBest

```ts
const net = await connectBest({ codec, webTransport: { url, ticket }, webSocket: { url }, timeoutMs: 3000 });
```

Either way it reconnects by itself after a drop. While disconnected, reliable messages wait (up to 100) and unreliable ones are dropped: an old position sent late is only wrong.

## Memory transport

```ts
const server = new MemoryTransport<Meta>({ latencyMs: 40, unreliableLoss: 0.05 });
server.onConnection((c) => router.attach(c));
const bot = server.connect({ accountId: 'bot-1' });
```

For tests, bots and benchmarks, with simulated latency and packet loss on the unreliable lane.

## MessageRouter

```ts
const router = new MessageRouter<Meta>({
  burst: 30, perSecond: 20, maxStrikes: 20,
  now: () => Date.now(),            // or the game clock for faster-than-real-time sims
  onReject: (conn, reason, detail) => log.warn({ who: conn.meta, reason }),
});
router.on('chat', ChatSchema, (conn, msg) => chat.say(conn.meta, msg.text), 3); // costs 3 tokens
transport.onConnection((conn) => router.attach(conn));
```

Rejections: `malformed`, `unknown_type`, `invalid`, `rate_limited` (add a strike) and `handler_error` (no strike — it is your bug).

## TicketIssuer

```ts
const tickets = new TicketIssuer(process.env.TICKET_SECRET!, 30_000);
const t = await tickets.issue(accountId);     // over HTTPS, cookie-authenticated
await tickets.redeem(t);                      // → accountId once; null if forged, expired or reused
```

## Framing and limits

`frame(bytes)` / `FrameReader` implement `[u32 length][payload]` framing with a maximum frame size, used by stream transports.

[Full API →](/api/)

## Signalling with no server

`ManualSignaler` exchanges the WebRTC handshake as short codes (copy/paste, QR, chat). See [Games without a server](/recipes/serverless).

```ts
const sig = new ManualSignaler('host');
const peer = new RtcPeer({ signaler: sig, remote: 'guest', initiator: true });
await sig.settled(); show(sig.export()); sig.import(replyCode);
```

## VoiceChat

Voice player to player over WebRTC audio, with the game's signaling: only players who joined each other talk, `mute()` for push-to-talk, `privacy: 'relay'` to hide addresses, `proximityVolume(distance)` to fade with distance. See [Voice](/recipes/voice).

## FloodWatch

Tells a host its line is being flooded (most peers losing half their packets for two seconds) so it hands over to its standby before it falls. See [Security](/guide/security#players-ip-addresses-at-no-cost).

`Negotiator` is the signalling half of a WebRTC connection (offer, answer, candidates, IP privacy), shared by `RtcPeer` and `VoiceChat`; `sameNetwork` says whether both sides were seen at one public address (behind one router; never with `privacy: 'relay'`); signals carry an optional `ch` so several connections to the same peer stay apart. An `RtcPeer` not open after 3 s, and again after 8 s, sends again what may have been lost on the way (`resend`: its offer or answer and its candidates; `knock`: "I am here" to the side that offers), and the same offer arriving twice gets its answer again.

## Other helpers

| Export | What it is for |
|---|---|
| `BaseConnection`, `Listeners` | Building blocks for writing your own transport (listener lists with unsubscribe). |
| `encodeBytes(codec, msg)` | Encodes with any codec and always returns bytes, for binary transports. |
| `DEFAULT_MAX_FRAME`, `DEFAULT_MAX_DATAGRAM` | Default size limits of a stream frame and of a datagram (see [Framing and limits](#framing-and-limits)). |
