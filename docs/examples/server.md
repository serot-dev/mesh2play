# Minimal real server

`examples/server/mini-server.ts` is a real HTTP + WebSocket server you can run and connect to:

Needs Node 20 or newer and a copy of the repository with `npm ci && npm run build` run once.

```bash
SESSION_SECRET=$(openssl rand -hex 32) npx tsx examples/server/mini-server.ts
npx tsx examples/server/smoke.ts     # in another terminal
```

The smoke test signs up, connects with the session cookie, walks west and checks that its position comes back through delta packets:

```
Position updates: 5; x went from 63 to 59
```

What it contains, step by step, is explained in [With a server of your own](/guide/first-game):

1. Generated map, ECS world, AOI grid.
2. A movement system whose pace is decided by the server.
3. `AuthService` with sign-up and login over HTTP and an `HttpOnly` cookie.
4. `WsServerTransport` that authenticates the WebSocket with that cookie.
5. `MessageRouter` with one validated intent.
6. `FixedLoop` at 20 Hz and `Replicator` deltas at 10 Hz.

To add UDP, put a `WebTransportServerTransport` next to it, issue tickets on an HTTPS route and use `connectBest` on the client ([Networking](/guide/networking)).
