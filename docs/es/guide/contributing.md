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
- **Determinismo** en `core`, `game`, `verified` y `proof`: nada de `Math.random`, `Date.now` ni decimales en reglas. El lint vigila `Math.random`.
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

## Hoja de ruta

Lo que viene, qué puede fallar en cada parte y lo que se decidió, con las reglas que cumple cada pieza: [ROADMAP.es.md](https://github.com/serot-dev/mesh2play/blob/main/ROADMAP.es.md).
