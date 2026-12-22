# Ejemplos

Tres tipos, para tres necesidades:

- **Por concepto**: una idea cada uno, en un archivo corto, funcionando aquí mismo con su código al lado. Léelos para entender una parte de la librería y cópiala en tu juego.
- **Proyectos completos**: juegos pequeños enteros que puedes jugar, descargar y cambiar. El primero es la [Carrera de plataformas](/es/games/platform-race), un juego de carreras de plataformas de 1 a 8 jugadores por sala; más adelante, un juego de cartas por salas, un RPG online isométrico y un juego 3D sencillo.
- **Demostraciones técnicas**: la librería al máximo (multitudes, tribunales, carga), para ver lo que puede hacer.

## Por concepto

Cada uno muestra a dos jugadores lado a lado, conectados por WebRTC real a través de un hub que funciona dentro de la página.

| Ejemplo | Enseña |
|---|---|
| [Mover un jugador y verlo en otra pantalla](/es/examples/concepts/move) | conectar de igual a igual a través del hub, enviar posiciones, comprobar lo que llega |
| [Rollback: online que se siente local](/es/examples/concepts/rollback) | `Netplay`, un juego determinista, predicción y rollback, con un control de latencia |
| [Chat entre jugadores](/es/examples/concepts/chat) | `Chat`: las comprobaciones que hace cada pantalla, un filtro de palabras, silenciar |
| [Guardar el progreso en la nube](/es/examples/concepts/save) | `load` y `save` con versiones, y un conflicto entre dos dispositivos |
| [Crafteo decidido por una autoridad](/es/examples/concepts/craft) | `craft` y `craftable`, un host que guarda las mochilas y comprueba cada intención |
| [Habilidades y efectos](/es/examples/concepts/skills) | `SkillBook` y `EffectBook` en un duelo: maná, recargas, un aturdimiento, una pasiva |
| [Salas y emparejamiento](/es/examples/concepts/rooms) | la cola del hub juntando a jugadores de habilidad parecida, y una sala privada con un código |
| [Amigos, grupos y gremios](/es/examples/concepts/social) | solicitudes, bloqueos, un grupo con su sala y su chat, un gremio, mensajes guardados para amigos desconectados |
| [Eventos de mundo con la hora del hub](/es/examples/concepts/events) | `EventCalendar` y `HubClock`: los mismos eventos en todas las pantallas, diga lo que diga el reloj de cada dispositivo |
| [Decora tu propio espacio](/es/examples/concepts/space) | un espacio de jugador que solo escribe su dueño, versiones, visitar el cuarto de otro jugador |
| [Botín justo que nadie puede repetir](/es/examples/concepts/loot) | `game.loot` y `claimLoot`: el mismo botín en cada intento y dispositivo, recogido una vez |
| [Jugar sin conexión, y repeticiones detectadas](/es/examples/concepts/offline) | cadena de intentos, cofres sin conexión, `sync`, y una repetición desde una copia marcada |
| [Proof-of-Play: un resultado que nadie puede falsificar](/es/examples/concepts/proof) | toques firmados, jueces que los repiten, una puntuación que el hub solo apunta con sus firmas |
| [Comercio entre jugadores](/es/examples/concepts/trade) | una bolsa inicial juzgada, un intercambio directo con garantía, un mercado donde dos compradores a la vez se llevan una sola venta, una subasta |
| [Voz que se apaga con la distancia](/es/examples/concepts/voice) | `VoiceChat` con la señalización del juego, `proximityVolume`, silenciar |

Próximamente: salas y emparejamiento, eventos de mundo, decorar tu propio espacio, botín justo, un resultado de Proof-of-Play, jugar sin conexión y voz.

## Demostraciones técnicas

| Ejemplo | Muestra | Pruébalo |
|---|---|---|
| [Duelo con rollback](/es/examples/duel) | netcode de rollback que puedes jugar contra un bot con una red con lag | **en el navegador** (jugable) |
| [Mazmorra MMO](/es/examples/dungeon) | ECS, área de interés, combate, botín, habilidades, efectos, replicación por deltas, intenciones validadas | **en el navegador** |
| [Modo Mesh](/es/examples/mesh) | todo el flujo de Proof-of-Play pillando a un nodo tramposo | **en el navegador** |
| [Jefe de mundo](/es/examples/worldboss) | una multitud contra un jefe que lleva un comité cuyo líder se cae, con los fotogramas que ve cada jugador | **en el navegador**, con imágenes |
| [Pizarra colaborativa](/es/examples/whiteboard) | una app **que no es un juego**, con operaciones ordenadas y vista previa optimista | **en el navegador** |
| [Servidor real mínimo](/es/examples/server) | cuentas, WebSocket autenticado con cookie, replicación | en una terminal |
| [Prueba de carga](/es/examples/benchmark) | cuántos jugadores aguanta un proceso | en una terminal |

Para ejecutar cualquiera en tu ordenador: Node 20 o posterior, una copia del repositorio, `npm ci && npm run build` una vez y después el comando de su página. `npm run examples` los ejecuta todos seguidos, y la integración continua los ejecuta en cada cambio.
