# Instalación

Requisitos: **Node.js 20+** (22+ recomendado). Los paquetes son ESM e incluyen tipos de TypeScript.

::: tip ¿Empiezas?
Ve al [Inicio rápido](/es/guide/quick-start): el hub, la librería y dos jugadores conectados en unos 15 minutos.
:::

Instala solo lo que uses:

```bash
# Un juego o una app online: mundos, salas, cosas compartidas, cuentas, guardados
npm i mesh2play

# Su hub en Node o en un entorno edge (en hosting compartido, sube hub-php/)
npm i @mesh2play/hub

# Opcional: reglas, inventario, botín, mapas, caminos, física, entidades
npm i @mesh2play/game

# Un juego con servidor propio
npm i @mesh2play/weave @mesh2play/verified ws
```

`ws` solo hace falta en el servidor: los navegadores ya traen `WebSocket`, `WebTransport` y `RTCPeerConnection`.

### Transportes nativos opcionales en Node

| Necesidad | Paquete |
|---|---|
| Servidor WebTransport (HTTP/3, UDP) | `@fails-components/webtransport` + `@fails-components/webtransport-transport-http3-quiche` |
| Pares WebRTC en Node (nodos, bots, tests) | `node-datachannel` (usa `node-datachannel/polyfill`) |

Los tests de Mesh2Play se ejecutan contra ambos de verdad.

## Qué se instala

Cada paquete de npm contiene solo su código compilado, las definiciones de tipos, el source map y el README. **Los ejemplos, la documentación, los tests, los benchmarks, el hub PHP y el núcleo en Rust no se instalan**: están en el repositorio y en esta web.

**Lo que descargan los jugadores es mucho menos**: el juego online más pequeño (`joinWorld`, con una cosa propia) son 335 KiB, 111 KiB comprimido. Un juego solo lleva lo que usa: un inventario, 9 KiB. El código del propio hub está en `@mesh2play/hub/server`, así que ningún juego lo lleva, y lo pesado también va aparte (`@mesh2play/weave/msgpack`, `mesh2play/i18n`).

| Paquete | Descarga desde npm | En disco |
|---|---|---|
| `mesh2play` | 190 KB | 674 KB |
| `@mesh2play/verified` | 215 KB | 800 KB |
| `@mesh2play/weave` | 243 KB | 908 KB |
| `@mesh2play/proof` | 47 KB | 149 KB |
| `@mesh2play/hub` | 438 KB | 1680 KB |
| `@mesh2play/core` | 28 KB | 88 KB |
| `@mesh2play/game` | 93 KB | 314 KB |

Dos tercios de lo que ocupan en disco son source maps. Los paquetes son ESM y no tienen efectos secundarios, así que cualquier empaquetador (Vite, esbuild, webpack) deja fuera lo que no se usa.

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

## Desarrollar la propia librería

```bash
git clone <repo> mesh2play && cd mesh2play
npm install
npm run check       # tipos + lint + tests + build + ejemplos
npm run examples    # duelo con rollback, mazmorra, pizarra, modo Mesh, recetas, inicio rápido
npm run hub:dev     # hub local en :8080 (guarda su estado en hub-state.json)
npm run native:test # núcleo Rust + C + C# contra los vectores de TypeScript
npm run bench       # prueba de carga (250 / 1000 / 2000 jugadores)
npm run docs:dev    # esta web, en local
```
