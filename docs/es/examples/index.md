# Ejemplos

Programas pequeños y completos que muestran cómo trabajan juntas las partes de Mesh2Play. Todos están en `examples/` en el repositorio; los marcados **en el navegador** se pueden probar aquí mismo, sin instalar nada.

| Ejemplo | Muestra | Pruébalo |
|---|---|---|
| [Duelo con rollback](/es/examples/duel) | netcode de rollback que puedes jugar contra un bot con una red con lag | **en el navegador** (jugable) |
| [Mazmorra MMO](/es/examples/dungeon) | ECS, área de interés, combate, botín, habilidades, efectos, replicación por deltas, intenciones validadas | **en el navegador** |
| [Modo Mesh](/es/examples/mesh) | todo el flujo de Proof-of-Play pillando a un nodo tramposo | **en el navegador** |
| [Jefe de mundo](/es/examples/worldboss) | una multitud alrededor de un jefe con sectores elásticos, con los fotogramas que ve cada jugador | **en el navegador**, con imágenes |
| [Pizarra colaborativa](/es/examples/whiteboard) | una app **que no es un juego**, con operaciones ordenadas y vista previa optimista | **en el navegador** |
| [Servidor real mínimo](/es/examples/server) | cuentas, WebSocket autenticado con cookie, replicación | en una terminal |
| [Prueba de carga](/es/examples/benchmark) | cuántos jugadores aguanta un proceso | en una terminal |

Para ejecutar cualquiera en tu ordenador: Node 20 o posterior, una copia del repositorio, `npm ci && npm run build` una vez y después el comando de su página. `npm run examples` los ejecuta todos seguidos, y la integración continua los ejecuta en cada cambio.
