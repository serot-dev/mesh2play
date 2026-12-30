[English](CONTRIBUTING.md) · **Español**

# Contribuir a Mesh2Play

¡Gracias por ayudar! Las partes de la librería, y dónde se toca para añadir algo: [ARCHITECTURE](ARCHITECTURE.es.md). Lo que viene: [ROADMAP](ROADMAP.es.md).

1. `npm install`, y una rama: `git checkout -b feat/mi-mejora`.
2. Escribe el código, con pruebas en `packages/<paquete>/test`.
3. `npm run check` debe pasar.
4. Añade tu cambio a `CHANGELOG.md`, en "Unreleased".
5. Abre un pull request que diga qué y por qué.

Los commits siguen [Conventional Commits](https://www.conventionalcommits.org/): `feat(hub): …`, `fix(weave): …`, `docs: …`. Publicar una versión es cosa de quienes mantienen la librería: [RELEASING](RELEASING.es.md).

## Flujo de trabajo

```bash
npm install
npm run test:watch       # tests en modo vigilancia
npm run check            # lo que ejecuta la integración continua: tipos, lint, código sin usar, tests, build, ejemplos
```

## Normas del código

- **TypeScript estricto**, sin `any` salvo justificación.
- **Comentarios breves en inglés**: qué y por qué, no cómo.
- **TSDoc** en todo lo exportado, con un `@example` cuando ayude. La referencia API se genera de ahí.
- **Determinismo** en `core`, `verified` y `proof`: nada de `Math.random`, `Date.now` ni decimales en reglas. El lint vigila `Math.random`.
- **Sin efectos al importar** (`sideEffects: false`).
- **Errores**: devuelve códigos (`'req_level'`) en operaciones de juego; lanza solo ante errores de programación.
- Un archivo, una responsabilidad. Exporta todo lo público desde `src/index.ts`.

## Tests

- Cada función pública: un test del caso normal y uno del límite.
- Determinismo: dos réplicas con la misma semilla deben dar el mismo `hash()`.
- Nada de esperas fijas largas; inyecta relojes (`now`) como en `TicketIssuer`.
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

## Preguntas que probamos

Cada versión se comprueba con estas preguntas, cada una desde un ángulo distinto (nueve ángulos, 30 preguntas). Cada una tiene una comprobación automática (test, script o paso de CI) o una nota que explica por qué no aplica. Cuando una pregunta encuentra un fallo, se arregla y la comprobación se queda.

### 1. Usar la librería como lo haría un desarrollador

1. ¿Puede un proyecto nuevo instalar los paquetes publicados (`npm pack`) y usarlos sin rutas del repositorio, con imports ESM y tipos?
2. ¿Se genera un bundle de navegador (Vite) con los paquetes de cliente y sin módulos de Node?
3. ¿El inicio rápido y cada receta funcionan tal como están escritos?
4. ¿Cada opción pública hace lo que dice la documentación (valores por defecto incluidos)?

### 2. Entrada hostil

5. ¿Pueden claves JSON como `__proto__`, `constructor` o `prototype` en recibos, atributos, partidas guardadas o paquetes modificar objetos en el hub de Node (contaminación de prototipos)?
6. ¿`-0`, `1e21`, `1e-7`, textos muy largos, anidamiento profundo y Unicode (emoji, RTL, marcas combinadas) dan el mismo hash y la misma firma en TypeScript, PHP y Rust?
7. ¿Los cuerpos mal formados (tipos erróneos, campos de más, vacíos, enormes, UTF-8 inválido) reciben el mismo error en los dos hubs?
8. ¿Los parámetros de ruta con `../`, `%2F`, bytes nulos o trozos de SQL hacen algo más que fallar limpiamente?

### 3. Concurrencia

9. Con 20 peticiones simultáneas, ¿se puede comprar dos veces un anuncio, aceptar dos veces un intercambio, reclamar dos veces un botín, canjear dos veces una compra o gastar más saldo del que hay?
10. ¿Pueden dos dispositivos o dos pestañas del mismo jugador estropearse entre sí (partidas, sesiones, long-polls)?

### 4. Tiempo

11. ¿Los intercambios, derechos, sesiones, tickets de borde y revocaciones caducan exactamente cuando dice la documentación, en los dos hubs?
12. ¿Qué pasa cuando el reloj de un jugador está mal o un dispositivo se suspende y se despierta?

### 5. Estado y ciclo de vida

13. ¿Un reinicio (snapshot de Node, proceso PHP) pierde o duplica algo?
14. ¿Una instalación PHP creada con un esquema antiguo migra sin problemas?
15. ¿Cerrar sesión, cambiar de cuenta, el borrado RGPD y los baneos dejan algo utilizable atrás (tokens, tickets, claves, datos en caché)?

### 6. Coherencia

16. ¿Los hubs de Node y PHP dan respuestas idénticas a operaciones idénticas (test diferencial)?
17. ¿El núcleo en Rust y los paquetes TypeScript producen exactamente los mismos bytes (vectores)?
18. ¿Coinciden la documentación, los tipos y el comportamiento (fragmentos de la documentación compilados; los códigos de error documentados existen)?

### 7. Tiempo real

19. ¿Alguna llamada de la librería bloquea un fotograma (criptografía síncrona en rutas críticas, bucles sin límite)?
20. Con pérdida, duplicación y desorden de paquetes, ¿convergen el rollback, los comités, los árboles y la replicación?

### 8. Límites y recursos

21. ¿Puede un par o un cliente hostil hacer crecer sin límite la memoria o las tablas (salas, bandejas de mensajes, entradas del límite de ritmo, avisos, ramas sin conexión, fotogramas del rollback)?
22. ¿Los decodificadores (DeltaCodec en TypeScript y Rust, el framing, ReplicaStore) rechazan la basura igual, sin caerse y en tiempo lineal?
23. ¿Los dos hubs aplican los mismos límites a cuerpos, contraseñas, correos y parámetros de consulta y de ruta?

### 9. Un juego real, de principio a fin

24. ¿Se puede derrotar a un jefe hasta el final con jugadores de conexiones muy distintas, con pérdidas, un corte, una caída del líder y un jugador que vuelve, y coinciden el comité y los jueces en cada tick? (`examples/raid`)
25. ¿La latencia de cada jugador es solo su viaje de ida y vuelta a su líder más un tick, sean cuales sean las conexiones de los demás?
26. ¿Puede un juego dar botín personal, compartido o mixto con la asignación que quiera, y llega cada premio al hub exactamente una vez, aunque se vaya su líder?
27. ¿Pueden miles de jugadores luchar contra un jefe en el mismo sitio, con un dueño por héroe, cada golpe contado una vez y la misma latencia que un grupo pequeño? (`examples/worldboss`)
28. ¿Lo que ve cada jugador coincide con la realidad (posiciones, el jefe, los cofres en el suelo)? Comprobado con capturas: la realidad junto a lo que ven jugadores concretos.
29. ¿Qué puede saber un jugador de otro a través del hub, del flujo de replicación o de la red (correo, saldos, libro de cuentas, dirección IP, posiciones lejanas)?
30. Cuando cae un líder, ¿cuánto se congela el juego y se pierde algún héroe o alguna acción confirmada?
