# Contribuir

## Flujo de trabajo

```bash
npm install
npm run test:watch       # tests en modo vigilancia
npm run check            # lo que ejecuta la integración continua: tipos, lint, tests, build, ejemplos
```

## Normas del código

- **TypeScript estricto**, sin `any` salvo justificación.
- **Comentarios breves en inglés**: qué y por qué, no cómo.
- **TSDoc** en todo lo exportado, con un `@example` cuando ayude. La referencia API se genera de ahí.
- **Determinismo** en `core`, `ecs`, `world`, `rules`, `sync` y `trust`: nada de `Math.random`, `Date.now` ni decimales en reglas. El lint vigila `Math.random`.
- **Sin efectos al importar** (`sideEffects: false`).
- **Errores**: devuelve códigos (`'req_level'`) en operaciones de juego; lanza solo ante errores de programación.
- Un archivo, una responsabilidad. Exporta todo lo público desde `src/index.ts`.

## Tests

- Cada función pública: un test del caso normal y uno del límite.
- Determinismo: dos réplicas con la misma semilla deben dar el mismo `hash()`.
- Nada de esperas fijas largas; inyecta relojes (`now`) como en `TokenBucket` y `TicketIssuer`.
- Los tests de transporte se ejecutan contra WebTransport (HTTP/3) y WebRTC reales cuando están las dependencias nativas opcionales de desarrollo.

## Fuzzers

Antes de publicar una versión, y después de cambiar algo que lea datos de otros jugadores, ejecuta los fuzzers de `examples/fuzz`:

| Script | Qué prueba |
|---|---|
| `library.ts` | Valores hostiles, y mensajes reales con campos cambiados por otros hostiles, en todo lo que lee de otros pares: `DeltaCodec`, `ReplicaStore`, `Committee`, los árboles (`DualTopic`), `MandateRoots`, `Chat`, `Netplay` |
| `edges.ts` | Los ajustes más pequeños, más grandes y más raros de cada pieza (un jugador, sin retardo, alcances enormes, costes NaN) |
| `query.ts`, `body.ts`, `auth.ts` | Peticiones raras a los dos hubs; muestra cualquier 5xx o diferencia entre ellos |

Cada problema que encontraron tiene su propia prueba, así que la batería normal lo mantiene arreglado.

## Documentación

El inglés es la fuente; el español vive en `docs/es/`. Actualiza ambos cuando cambies un comportamiento.

## Añadir un ejemplo por concepto

Un ejemplo por concepto enseña una idea en una página, con su código al lado. Cada uno es una carpeta en `examples/concepts/`:

1. `main.ts`: el ejemplo, en un solo archivo corto (menos de 200 líneas), sobre `playground` de `kit.ts` (dos jugadores lado a lado, cada uno un cliente completo, a través de un hub dentro de la página). Comprueba todo lo que llega de otro jugador; nada de comas encadenadas ni trucos en una línea: quien lo lee copia este código.
2. `meta.json`: título, introducción de una línea y «cómo probarlo», en inglés y en español.
3. Una comprobación en `examples/concepts/test.mjs` de lo que el ejemplo promete enseñar, jugada en Chrome. El CI falla si un ejemplo no tiene comprobación.
4. Una página en `docs/examples/concepts/` y `docs/es/examples/concepts/` (qué enseña, el código con `<<<`, cosas para probar, cómo usarlo en tu juego), más su línea en el índice de ejemplos y en el menú.

`node examples/browser/build.mjs` construye las páginas; `npm run e2e:browser` las construye y las comprueba.

## Publicar una versión

El número de versión está en el `package.json` raíz y debe coincidir en cada paquete (y en sus dependencias `@mesh2play/*`), en `VERSION` (que exportan `@mesh2play/core` y el SDK), en `App::VERSION` del hub PHP, en el crate de Rust, en los bindings de C#, en los README y en la entrada más reciente de `CHANGELOG.md`: `npm run docs:check` lista cualquier sitio que no coincida.

1. Cambia el número donde pida `npm run docs:check` y mueve «Unreleased» a la nueva versión en `CHANGELOG.md`.
2. `npm run check` y sube los cambios a `main`.
3. En GitHub, crea una release con la etiqueta `v<versión>` (por ejemplo `v0.3.1`) y publícala.

Entonces `.github/workflows/release.yml` comprueba que la etiqueta coincide con la versión, pasa las comprobaciones, publica los 12 paquetes en npm con procedencia y adjunta a la release `mesh2play-hub-php-<versión>.zip` (el hub PHP sin sus tests, listo para subir). No necesita ningún token guardado: en npmjs.com cada paquete confía en este repositorio y en `release.yml` (paquete → Settings → Trusted Publisher → GitHub Actions). Un paquete nuevo hay que publicarlo una vez a mano (`npm publish -w packages/<nombre> --access public`) antes de que pueda confiar en el workflow.

## Overrides temporales de dependencias

`package.json` → `overrides` guarda arreglos para dependencias que van con retraso. Cada uno está en `scripts/check-overrides.mjs` con por qué está y cuándo puede irse, y `npm run docs:check` falla, con los pasos para quitarlo, en cuanto deja de hacer falta:

- **`typedoc` → `minimatch` 11**, mediante el adaptador de `scripts/minimatch-for-typedoc/` (su README lo explica): hasta que `typedoc` dependa de `minimatch` 11.
- **`vitepress` → `vite` 6**: hasta que `vitepress` dependa de `vite` 6 (el `esbuild` de vite 5 deja que cualquier web lea el servidor de desarrollo).

## Hoja de ruta

- Núcleo nativo: build en WebAssembly, GDExtension para Godot, plugin de Unreal y paquete de Unity con binarios precompilados, versiones nativas del ECS, las reglas y el runtime de la red (plan en `native/README.md`).
- Almacenamiento en base de datos para el hub de Node (PostgreSQL, SQLite, Cloudflare D1/Durable Objects); hoy persiste con instantáneas, y los juegos grandes usan el hub PHP.
- Descarga automática de los reembolsos de Google Play (API de compras anuladas) y comprobación OCSP de Apple.
- Adaptadores para Phaser y PixiJS.
- Auditoría de seguridad independiente del protocolo Proof-of-Play.
