---
description: "Dónde se ejecuta cada pieza de Mesh2Play: el hub en un hosting PHP, un servidor Node o Cloudflare Workers; el juego en cualquier motor web, apps de móvil y escritorio, y qué pueden usar hoy Unity, Godot y Unreal."
---

# Dónde se ejecuta cada pieza

Un juego con Mesh2Play tiene dos piezas: **el cliente del juego**, que se ejecuta en el dispositivo de cada jugador y juega directamente con los demás, y **el hub**, un servicio pequeño que guarda las cuentas, la economía y las partidas. Esta página explica dónde puede ejecutarse cada una, para que elijas antes de empezar.

<svg width="100%" viewBox="0 0 680 430" role="img" aria-labelledby="wr-title wr-desc" style="max-width:680px;display:block;margin:1.5rem auto">
  <title id="wr-title">Dónde se ejecuta cada pieza de Mesh2Play</title>
  <desc id="wr-desc">Arriba, los clientes del juego: navegadores (cualquier motor web), apps de móvil y escritorio, y Unity, Godot o Unreal con el núcleo nativo. Juegan juntos directamente, de igual a igual. Abajo, un hub a elegir entre hosting PHP, un servidor Node o Cloudflare Workers, o ningún hub.</desc>
  <defs><marker id="wr-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M2 1L8 5L2 9" fill="none" stroke="var(--vp-c-text-2)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>
  <rect x="20" y="20" width="640" height="200" rx="18" fill="var(--vp-c-brand-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1"/>
  <text x="340" y="46" text-anchor="middle" dominant-baseline="central" font-size="16" font-weight="600" fill="var(--vp-c-brand-1)">El cliente del juego · en el dispositivo de cada jugador</text>
  <rect x="40" y="70" width="190" height="110" rx="10" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1"/>
  <text x="135" y="94" text-anchor="middle" dominant-baseline="central" font-size="14.5" font-weight="600" fill="var(--vp-c-text-1)">Navegador</text>
  <text x="135" y="118" text-anchor="middle" dominant-baseline="central" font-size="12" fill="var(--vp-c-text-2)">TypeScript / JavaScript</text>
  <text x="135" y="138" text-anchor="middle" dominant-baseline="central" font-size="12" fill="var(--vp-c-text-2)">Phaser, Three.js, Babylon…</text>
  <text x="135" y="160" text-anchor="middle" dominant-baseline="central" font-size="12" font-weight="600" fill="var(--vp-c-brand-1)">todo</text>
  <rect x="245" y="70" width="190" height="110" rx="10" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1"/>
  <text x="340" y="94" text-anchor="middle" dominant-baseline="central" font-size="14.5" font-weight="600" fill="var(--vp-c-text-1)">Apps de móvil y escritorio</text>
  <text x="340" y="118" text-anchor="middle" dominant-baseline="central" font-size="12" fill="var(--vp-c-text-2)">PWA, Capacitor, WebView</text>
  <text x="340" y="138" text-anchor="middle" dominant-baseline="central" font-size="12" fill="var(--vp-c-text-2)">Electron</text>
  <text x="340" y="160" text-anchor="middle" dominant-baseline="central" font-size="12" font-weight="600" fill="var(--vp-c-brand-1)">todo (la misma web)</text>
  <rect x="450" y="70" width="190" height="110" rx="10" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1" stroke-dasharray="5 4"/>
  <text x="545" y="94" text-anchor="middle" dominant-baseline="central" font-size="14.5" font-weight="600" fill="var(--vp-c-text-1)">Unity · Godot · Unreal</text>
  <text x="545" y="118" text-anchor="middle" dominant-baseline="central" font-size="12" fill="var(--vp-c-text-2)">C#, C++ con el núcleo nativo</text>
  <text x="545" y="138" text-anchor="middle" dominant-baseline="central" font-size="12" fill="var(--vp-c-text-2)">hub, firmas, azar, paquetes</text>
  <text x="545" y="160" text-anchor="middle" dominant-baseline="central" font-size="12" font-weight="600" fill="var(--vp-c-text-2)">parcial: aún sin red P2P</text>
  <text x="340" y="202" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Los jugadores juegan juntos directamente (P2P verificado): sin servidor de juego</text>
  <line x1="250" y1="222" x2="250" y2="262" stroke="var(--vp-c-text-2)" stroke-width="1.5" marker-end="url(#wr-arrow)"/>
  <text x="240" y="242" text-anchor="end" dominant-baseline="central" font-size="12" fill="var(--vp-c-text-2)">cuentas, recibos, partidas</text>
  <line x1="430" y1="262" x2="430" y2="222" stroke="var(--vp-c-text-2)" stroke-width="1.5" marker-end="url(#wr-arrow)"/>
  <text x="440" y="242" text-anchor="start" dominant-baseline="central" font-size="12" fill="var(--vp-c-text-2)">con quién conectar, baneos</text>
  <rect x="20" y="266" width="640" height="144" rx="18" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)" stroke-width="1"/>
  <text x="340" y="290" text-anchor="middle" dominant-baseline="central" font-size="16" font-weight="600" fill="var(--vp-c-text-1)">El hub · elige uno (o ninguno)</text>
  <rect x="40" y="310" width="140" height="80" rx="10" fill="var(--vp-c-bg)" stroke="var(--vp-c-divider)"/>
  <text x="110" y="336" text-anchor="middle" dominant-baseline="central" font-size="14" font-weight="600" fill="var(--vp-c-text-1)">Hub PHP</text>
  <text x="110" y="358" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">hosting web barato</text>
  <text x="110" y="376" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">cPanel, Plesk</text>
  <rect x="195" y="310" width="140" height="80" rx="10" fill="var(--vp-c-bg)" stroke="var(--vp-c-divider)"/>
  <text x="265" y="336" text-anchor="middle" dominant-baseline="central" font-size="14" font-weight="600" fill="var(--vp-c-text-1)">Hub Node</text>
  <text x="265" y="358" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">VPS, Raspberry Pi</text>
  <text x="265" y="376" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">Node, Bun, Deno</text>
  <rect x="350" y="310" width="140" height="80" rx="10" fill="var(--vp-c-bg)" stroke="var(--vp-c-divider)"/>
  <text x="420" y="336" text-anchor="middle" dominant-baseline="central" font-size="14" font-weight="600" fill="var(--vp-c-text-1)">Cloudflare</text>
  <text x="420" y="358" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">Workers</text>
  <text x="420" y="376" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">plan gratuito</text>
  <rect x="505" y="310" width="135" height="80" rx="10" fill="var(--vp-c-bg)" stroke="var(--vp-c-divider)" stroke-dasharray="5 4"/>
  <text x="572" y="336" text-anchor="middle" dominant-baseline="central" font-size="14" font-weight="600" fill="var(--vp-c-text-1)">Sin hub</text>
  <text x="572" y="358" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">offline, o dos</text>
  <text x="572" y="376" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">jugadores por enlace</text>
</svg>

## El hub: dónde alojarlo

Los dos hubs hablan la misma API y pasan la misma suite de conformidad, así que el juego no cambia si pasas de uno a otro.

| Opción | Para qué es buena | Qué necesitas | Coste |
|---|---|---|---|
| [Hub PHP](/es/guide/hub) | La mayoría de juegos: el hosting más barato que hay, sin servidor que mantener | Cualquier hosting web con PHP 8.3+ (cPanel, Plesk, DirectAdmin) y MySQL/MariaDB, PostgreSQL o SQLite | Unos pocos euros al mes |
| [Hub Node](/es/guide/hub#opciones-en-los-dos-hubs) | Tu propio servidor, desarrollo local, pruebas | Un VPS, una Raspberry Pi o tu ordenador con Node 20+, Bun o Deno | Un VPS pequeño, o nada en casa |
| [Cloudflare Workers](/es/packages/hub#hub-de-referencia) | Demos y juegos pequeños sin nada que mantener | Una cuenta de Cloudflare; el hub va en un Durable Object (`examples/server/cloudflare-worker.ts`) | Plan gratuito con límites diarios; de pago por encima |
| [Sin hub](/es/recipes/serverless) | Juegos sin conexión, o dos jugadores unidos por un enlace | Nada | Gratis |

Elijas el hub que elijas, la partida va de jugador a jugador; para encontrarse entre redes distintas los jugadores usan servidores STUN, que reparte el hub (públicos y gratuitos por defecto, nada que instalar), y si quieres un relé TURN para las pocas redes que no permiten conexión directa: ver [STUN y TURN](/es/guide/hub#conectar-jugadores-por-internet-stun-y-turn).

Cuando el juego crece: un hub PHP aguanta miles de jugadores conectados, después un VPS y después **hubs de borde** por región para la señalización cerca de los jugadores ([despliegue y escalado](/es/recipes/deployment)).

## El cliente del juego: con qué puedes hacerlo

| Cliente | Qué funciona | Cómo |
|---|---|---|
| **Navegador** (ordenador y móvil; Chrome, Edge, Firefox, Safari) | **Todo**: red P2P, rollback, Proof-of-Play, hub, voz | TypeScript o JavaScript con cualquier motor web: Phaser, PixiJS, Three.js, Babylon.js, PlayCanvas o tu propio canvas |
| **Apps de móvil y escritorio** | **Todo**, porque es la misma web | PWA (instalada desde el navegador), Capacitor o un WebView (Android Studio, Xcode), Electron |
| **React Native** | Los paquetes de TypeScript puro; añades un módulo de WebSocket o WebRTC para la red | Mira [apps de móvil](#apps-moviles) |
| **Unity** (C#), **Godot** (.NET), **Unreal** (C++) | **Parcial**: la API del hub y, con el núcleo nativo, las piezas que tienen que coincidir bit a bit con los clientes web (números aleatorios, firmas, recibos, paquetes de replicación) | [Motores nativos](/es/recipes/engines). La red P2P, el rollback, el ECS y las reglas hoy solo existen en TypeScript: un cliente de motor puede hablar con el hub y con un servidor Mesh2Play, pero aún no puede unirse a la red de jugadores como uno más |

Si tu juego tiene que salir hoy con P2P completo, el camino del navegador (una versión web del juego empaquetada como app) es el que lo tiene todo.

## Entornos

| Entorno | Estado |
|---|---|
| Navegadores (Chrome, Edge, Firefox, Safari; escritorio y móvil) | ✅ Todos los paquetes de cliente |
| Node.js 20+ | ✅ Todo, incluidos servidores WebSocket / WebTransport / WebRTC |
| Bun, Deno | ✅ Paquetes en TS puro; los transportes dependen de las APIs del entorno |
| Edge (Cloudflare Workers…) | ✅ `core`, `game`, `verified`, `proof`, y el hub de Node entero (`@mesh2play/hub/server`) en un Durable Object |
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

`joinWorld` y aquello en lo que se apoya (`core`, `proof`, `hub`, `weave`, `verified`) no son específicos de juegos; solo lo es `@mesh2play/game`:

- **Apps colaborativas**: pizarras, editores, herramientas de diseño ([ejemplo](/es/examples/whiteboard)).
- **Eventos y aulas en directo**: estado compartido para miles de espectadores con replicación por deltas.
- **Simulaciones y gemelos digitales**: ejecuciones deterministas, repetibles y auditables.
- **Computación voluntaria verificable**: reparte trabajo entre dispositivos no fiables y compruébalo con Proof-of-Play.
- **Torneos y eSports**: repeticiones verificables y antitrampas por re-simulación.
- **Registros a prueba de manipulación**: cadenas de checkpoints y pruebas Merkle para auditoría.

Para una web normal de formularios, Mesh2Play es excesiva: usa un framework web corriente.

