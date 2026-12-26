# Servidor real mínimo

`examples/server/mini-server.ts` es un servidor HTTP + WebSocket real que puedes arrancar y al que te puedes conectar:

Necesita Node 20 o posterior y una copia del repositorio con `npm ci && npm run build` ejecutado una vez.

```bash
SESSION_SECRET=$(openssl rand -hex 32) npx tsx examples/server/mini-server.ts
npx tsx examples/server/smoke.ts     # en otra terminal
```

La prueba de humo se registra, se conecta con la cookie de sesión, camina hacia el oeste y comprueba que su posición vuelve en los paquetes delta:

```
Position updates: 5; x went from 63 to 59
```

Qué contiene, paso a paso, está explicado en [Con un servidor tuyo](/es/guide/first-game):

1. Mapa generado, mundo ECS y rejilla AOI.
2. Un sistema de movimiento cuyo ritmo decide el servidor.
3. `AuthService` con registro y login por HTTP y cookie `HttpOnly`.
4. `WsServerTransport` que autentica el WebSocket con esa cookie.
5. `MessageRouter` con una intención validada.
6. `FixedLoop` a 20 Hz y deltas de `Replicator` a 10 Hz.

Para añadir UDP, pon un `WebTransportServerTransport` al lado, emite tickets en una ruta HTTPS y usa `connectBest` en el cliente ([Red](/es/guide/networking)).
