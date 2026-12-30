---
description: "Instalar Mesh2Play: qué va en tu app, qué alojas y dónde corre cada pieza."
---
# Instalar

**Tendrás** la librería en tu app, y sabrás dónde corre cada una de las dos piezas: tu app, en el dispositivo de cada persona, y el hub, que es lo que alojas.

<Drawing name="where" />

Para desarrollar necesitas **Node.js 20 o posterior** (se recomienda 22 o posterior). Los paquetes son ESM y traen sus tipos de TypeScript.

```bash
npm i mesh2play            # en tu app
npm i -D @mesh2play/hub    # un hub en tu ordenador, para desarrollar
```

Para publicarla necesitas un hub en internet: [instala el hub](/es/guide/hub) en un hosting PHP normal, o ejecuta el de Node.

## Los seis paquetes

<Drawing name="packages" />

`mesh2play` trae los demás: no hace falta conocerlos para usarlo.

## Qué se instala

Cada paquete de npm contiene solo su código compilado, las definiciones de tipos, el source map y el README. **Los ejemplos, la documentación, los tests, los benchmarks, el hub PHP y el núcleo en Rust no se instalan**: están en el repositorio y en esta web.

**Lo que descargan los jugadores es mucho menos**: el juego online más pequeño (`joinWorld`, con una cosa propia) son 335 KiB, 111 KiB comprimido. Un juego solo lleva lo que usa: un inventario, 9 KiB. El código del propio hub está en `@mesh2play/hub/server`, así que ningún juego lo lleva, y lo pesado también va aparte (`@mesh2play/weave/msgpack`, `mesh2play/i18n`).

| Paquete | Descarga desde npm | En disco |
|---|---|---|
| `mesh2play` | 222 KB | 792 KB |
| `@mesh2play/verified` | 226 KB | 840 KB |
| `@mesh2play/weave` | 262 KB | 981 KB |
| `@mesh2play/proof` | 46 KB | 147 KB |
| `@mesh2play/hub` | 443 KB | 1716 KB |
| `@mesh2play/core` | 29 KB | 92 KB |

Dos tercios de lo que ocupan en disco son source maps. Los paquetes son ESM y no tienen efectos secundarios, así que cualquier empaquetador (Vite, esbuild, webpack) deja fuera lo que no se usa.

## El hub: dónde alojarlo

Los dos hubs hablan la misma API y pasan la misma suite de conformidad, así que el juego no cambia si pasas de uno a otro.

| Opción | Para qué es buena | Qué necesitas | Coste |
|---|---|---|---|
| [Hub PHP](/es/guide/hub) | La mayoría de juegos: el hosting más barato que hay, sin servidor que mantener | Cualquier hosting web con PHP 8.3+ (cPanel, Plesk, DirectAdmin) y MySQL/MariaDB, PostgreSQL o SQLite | Unos pocos euros al mes |
| [Hub Node](/es/guide/hub-settings#opciones-en-los-dos-hubs) | Tu propio servidor, desarrollo local, pruebas | Un VPS, una Raspberry Pi o tu ordenador con Node 20+, Bun o Deno | Un VPS pequeño, o nada en casa |
| [Cloudflare Workers](/es/packages/hub#hub-de-referencia) | Demos y juegos pequeños sin nada que mantener | Una cuenta de Cloudflare; el hub va en un Durable Object (`examples/server/cloudflare-worker.ts`) | Plan gratuito con límites diarios; de pago por encima |
| [Sin hub](/es/guide/offline) | Juegos sin conexión, o dos jugadores unidos por un enlace | Nada | Gratis |

Elijas el hub que elijas, la partida va de jugador a jugador; para encontrarse entre redes distintas los jugadores usan servidores STUN, que reparte el hub (públicos y gratuitos por defecto, nada que instalar), y si quieres un relé TURN para las pocas redes que no permiten conexión directa: ver [STUN y TURN](/es/guide/turn#que-hace-cada-uno-y-como-ponerlo).

Cuando el juego crece: un hub PHP aguanta miles de jugadores conectados, después un VPS y después **edge hubs** por región para la señalización cerca de los jugadores ([despliegue y escalado](/es/guide/scaling)).

## El cliente del juego: con qué puedes hacerlo

| Cliente | Qué funciona | Cómo |
|---|---|---|
| **Navegador** (ordenador y móvil; Chrome, Edge, Firefox, Safari) | **Todo**: red P2P, rollback, Proof-of-Play, hub, voz | TypeScript o JavaScript con cualquier motor web: Phaser, PixiJS, Three.js, Babylon.js, PlayCanvas o tu propio canvas |
| **Apps de móvil y escritorio** | **Todo**, porque es la misma web | PWA (instalada desde el navegador), Capacitor o un WebView (Android Studio, Xcode), Electron |
| **React Native** | Los paquetes de TypeScript puro; añades un módulo de WebSocket o WebRTC para la red | Mira [apps de móvil](/es/guide/3d#apps-moviles) |
| **Unity** (C#), **Godot** (.NET), **Unreal** (C++) | **Parcial**: la API del hub y, con el núcleo nativo, las piezas que tienen que coincidir bit a bit con los clientes web (números aleatorios, firmas, recibos, paquetes de replicación) | [3D y motores](/es/guide/3d). La red P2P, el rollback, el ECS y las reglas hoy solo existen en TypeScript: un cliente de motor puede hablar con el hub y con un servidor Mesh2Play, pero aún no puede unirse a la red de jugadores como uno más |

Si tu juego tiene que salir hoy con P2P completo, el camino del navegador (una versión web del juego empaquetada como app) es el que lo tiene todo.

## Entornos

| Entorno | Estado |
|---|---|
| Navegadores (Chrome, Edge, Firefox, Safari; escritorio y móvil) | ✅ Todos los paquetes de cliente |
| Node.js 20+ | ✅ Todo, incluidos servidores WebSocket / WebTransport / WebRTC |
| Bun, Deno | ✅ Paquetes en TS puro; los transportes dependen de las APIs del entorno |
| Edge (Cloudflare Workers…) | ✅ `core`, `weave`, `verified`, `proof`, y el hub de Node entero (`@mesh2play/hub/server`) en un Durable Object |
| Web Workers | ✅ Ideal para auditores y simulación con rollback fuera del hilo principal |

## TypeScript

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true
  }
}
```

## Si algo falla, y qué sigue

- `Cannot find module`, o un error sobre `require`: tu proyecto no es ESM. Pon `"type": "module"` en `package.json` y los ajustes de arriba en `tsconfig.json`.
- Sigue con [tu primer juego](/es/guide/quick-start), [tu primera experiencia online](/es/guide/virtual-room) o [tu primera app colaborativa](/es/guide/board).
