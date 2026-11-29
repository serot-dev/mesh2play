# Dónde funciona

Mesh2Play es TypeScript puro, sin depender de ningún framework.

## Entornos

| Entorno | Estado |
|---|---|
| Navegadores (Chrome, Edge, Firefox, Safari; escritorio y móvil) | ✅ Todos los paquetes de cliente |
| Node.js 20+ | ✅ Todo, incluidos servidores WebSocket / WebTransport / WebRTC |
| Bun, Deno | ✅ Paquetes en TS puro; los transportes dependen de las APIs del entorno |
| Edge (Cloudflare Workers…) | ✅ `core`, `ecs`, `rules`, `sync`, `trust`, `auth` (usa Web Crypto y `jose`) |
| Web Workers | ✅ Ideal para auditores y simulación con rollback fuera del hilo principal |

## Frameworks

Úsala **sin framework** o con cualquiera: Angular, React, Vue, Svelte, Solid… Mantén la simulación fuera del árbol de componentes y suscribe la interfaz a ella.

```ts
// Angular / React / Vue: la misma idea
const net = await connectBest({ ... });
net.onMessage((m) => store.apply(m));     // tu almacén de estado (signals, Redux, Pinia…)
```

## Apps móviles

- **PWA**: instala el juego web en la pantalla de inicio.
- **Capacitor / Cordova / WebView** (Android Studio, Xcode): publica la misma build web como app de tienda.
- **React Native**: los paquetes de TS puro funcionan; usa un módulo de WebSocket o WebRTC para el transporte.

## Motores (Unity, Unreal, Godot)

Los motores no ejecutan TypeScript, así que hoy hay dos caminos:

1. **El motor como cliente de un servidor Mesh2Play.** Se conecta por WebSocket/WebTransport con MessagePack: el protocolo son datos simples. Un SDK pequeño en el motor (C#, C++, GDScript) solo tiene que codificar/decodificar mensajes y enviar intenciones.
2. **Núcleo nativo (Rust, disponible).** `native/core` ofrece el RNG determinista, JSON canónico, hashes, firmas Ed25519, recibos, loot sellado y cadenas de intentos, con una ABI de C y bindings de C#, probado bit a bit contra los paquetes TypeScript. Mira [Motores nativos](/es/recipes/engines). Las versiones nativas del ECS, las reglas y el runtime de la red están planificadas (mira `native/README.md`).

## Más allá de los juegos

`core`, `ecs`, `sync`, `net`, `trust` y `auth` no son específicos de juegos:

- **Apps colaborativas**: pizarras, editores, herramientas de diseño ([ejemplo](/es/examples/whiteboard)).
- **Eventos y aulas en directo**: estado compartido para miles de espectadores con replicación por deltas.
- **Simulaciones y gemelos digitales**: ejecuciones deterministas, repetibles y auditables.
- **Computación voluntaria verificable**: reparte trabajo entre dispositivos no fiables y compruébalo con Proof-of-Play.
- **Torneos y eSports**: repeticiones verificables y antitrampas por re-simulación.
- **Registros a prueba de manipulación**: cadenas de checkpoints y pruebas Merkle para auditoría.

Para una web normal de formularios, Mesh2Play es excesiva: usa un framework web corriente.
