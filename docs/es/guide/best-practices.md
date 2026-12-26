# Buenas prácticas

Los hábitos que mantienen un juego con Mesh2Play rápido, justo y fácil de mantener. La mayoría los vigilan el lint o los tests; el resto son reglas de diseño.

## Determinismo (la única regla que no se puede romper)

Todo lo que se ejecuta dentro de la simulación debe dar el mismo resultado en todos los dispositivos.

- **Azar** solo con `Rng` (sembrado con `seedFrom`). `Math.random` es un error de lint en el código de simulación.
- **Nada de `Date.now()` / `performance.now()`** dentro de las reglas: usa el número de tick.
- **Solo enteros** para los valores del juego: daño, vida, oro, posiciones (`FixedPhysics` usa 1/256 de casilla). Porcentajes en puntos básicos (`applyBp`, `chance(2500)` = 25 %).
- **Orden de recorrido estable**: recorre las entidades por id, nunca claves de objetos de origen desconocido ni `Set` llenados en el orden en que llega la red.
- **Todo en el snapshot**: si influye en el siguiente tick (incluido el estado del `Rng`), debe estar en `world.snapshot()`.
- Compruébalo: ejecuta las mismas entradas dos veces y compara `world.hash()`; el [ejemplo del duelo](/es/examples/duel) lo hace.

## No te fíes de nada que venga del cliente

- El cliente envía **intenciones** («mover al norte», «bola de fuego al 42»), nunca resultados («tengo 900 de oro»).
- Valida cada mensaje con un esquema Zod en `MessageRouter`; limita tamaños y frecuencia.
- El valor sale de **recibos** y se reconstruye desde el **libro de cuentas** ([Economía fiable](/es/recipes/economy)). El guardado en la nube es para ajustes.
- El botín usa **semillas selladas** (`game.loot`) y el juego offline usa **cadenas de intentos**.

## Organiza tu código

```
src/
  sim/        determinista: componentes, sistemas, reglas (sin DOM, sin red, sin reloj)
  net/        mensajes + esquemas, PeerLinks / transportes
  client/     render, entrada, interfaz, idiomas
  hub/        solo configuración: el hub nunca contiene lógica de juego
```

- Mantén `sim/` importable desde Node: tribunales, bots, tests y repeticiones ejecutan el mismo código.
- Un único fichero de esquemas para todos los mensajes, con versión (`{ v: 2, t: 'move', … }`).
- El contenido (objetos, monstruos, habilidades) como datos validados con `Registry` + Zod, no como código.

## Prueba como si la red fuera hostil

- Tests unitarios de reglas con semillas fijas.
- Partidas sobre `MemoryTransport` con latencia y pérdida de paquetes.
- Ejecuta las cosas de tu juego en `SimNet` con cientos de jugadores, y tíralos, córtalos, ralentízalos y pártelos.
- Pasa la suite de conformidad del hub contra tu hub desplegado tras cada actualización.

## Rendimiento

- Simula a 20–30 Hz, envía por red a 10–20 Hz y pinta interpolando (`InterpolationBuffer`).
- Canal rápido para posiciones, canal fiable para eventos.
- Limita lo que recibe cada cliente (`AOIGrid`, `Replicator({ maxUpdates })`).
- Duerme a los monstruos inactivos; en una multitud, deja que cada jugador vea de cerca a sus más cercanos y al resto como multitud (`world.crowd()`, el `map` de un árbol) en vez de enviar a todos a todos.

## Operación

- Secretos en variables de entorno o ficheros de configuración fuera de la raíz web; nunca en el repositorio.
- Copias de seguridad de la base de datos del hub (y conserva el `secret`: los tokens y semillas antiguos dependen de él).
- Revisa `GET /v1/admin/flags` (disputas, repeticiones offline) y `GET /v1/admin/reports` (a quién señalan los jugadores), mira antes de decidir, y decide con un [veredicto](/es/guide/hub#avisos-veredictos-y-apelaciones): el jugador lee por qué y puede apelar.
- Actualiza PHP y el hub con regularidad; el hub migra su esquema automáticamente.
