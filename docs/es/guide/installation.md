# Instalación

Requisitos: **Node.js 20+** (22+ recomendado). Los paquetes son ESM e incluyen tipos de TypeScript.

::: tip ¿Empiezas?
Ve al [Inicio rápido](/es/guide/quick-start): hub + SDK + dos jugadores conectados en unos 15 minutos.
:::

Instala solo lo que uses:

```bash
# Todo para un juego online con hub (cuentas, mundos, P2P, anti-trampas)
npm i @mesh2play/sdk @mesh2play/mesh @mesh2play/net @mesh2play/core

# El hub en Node/edge (en producción con hosting compartido, sube hub-php/)
npm i @mesh2play/hub

# Simulación (servidor, nodos y clientes con rollback)
npm i @mesh2play/core @mesh2play/ecs @mesh2play/world @mesh2play/rules @mesh2play/sync

# Red y cuentas (servidor)
npm i @mesh2play/net @mesh2play/auth ws

# modo Mesh (opcional)
npm i @mesh2play/trust

# Cliente de navegador
npm i @mesh2play/client @mesh2play/net @mesh2play/sync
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

| Paquete | Descarga (gzip) | Descomprimido |
|---|---|---|
| `@mesh2play/core` | 8,5 KB | 31 KB |
| `@mesh2play/ecs` | 6,0 KB | 23 KB |
| `@mesh2play/world` | 17,9 KB | 67 KB |
| `@mesh2play/rules` | 22,0 KB | 79 KB |
| `@mesh2play/sync` | 11,8 KB | 50 KB |
| `@mesh2play/net` | 34,8 KB | 127 KB |
| `@mesh2play/trust` | 36,0 KB | 118 KB |
| `@mesh2play/auth` | 11,2 KB | 46 KB |
| `@mesh2play/hub` | 39,9 KB | 149 KB |
| `@mesh2play/mesh` | 28,2 KB | 98 KB |
| `@mesh2play/client` | 9,8 KB | 38 KB |
| `@mesh2play/sdk` | 9,5 KB | 37 KB |

El tamaño descomprimido incluye los source maps (más o menos la mitad). Los paquetes son ESM y sin efectos secundarios, así que los empaquetadores (Vite, esbuild, webpack) conservan solo las funciones que importas.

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
