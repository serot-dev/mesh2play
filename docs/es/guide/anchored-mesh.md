---
description: "Anchored Mesh, la arquitectura de Mesh2Play: P2P verificado entre jugadores, anti-trampas Proof-of-Play y un hub ancla mínimo. Los problemas clásicos del P2P, resueltos."
---
# Anchored Mesh

**Anchored Mesh** (malla anclada) es la arquitectura de Mesh2Play: una mezcla de las dos formas clásicas de hacer un juego online que se queda con lo mejor de cada una.

- **P2P verificado** — los jugadores juegan juntos, de igual a igual, en tiempo real. Sin servidor de juego: sin factura de servidor y sin ida y vuelta a un centro de datos. Todo lo que hace un jugador lo pueden comprobar los demás.
- **Proof-of-Play** — el protocolo que hace inútil hacer trampas en esa malla: un **tribunal** pequeño y aleatorio de jugadores simula la misma parte del mundo, tiene que estar de acuerdo y firma **recibos** de lo que ha pasado (una muerte, un botín, un intercambio).
- **El hub ancla** — el cliente-servidor clásico, reducido al mínimo: nunca ejecuta el juego, guarda lo que debe perdurar y ser neutral (cuentas, progreso, la economía y el veredicto final de cada recibo). PHP en cualquier hosting web de bajo coste, o Node, Bun, Deno o Cloudflare Workers.

<div class="anchored-mesh">
<svg width="100%" viewBox="0 0 680 470" role="img" aria-labelledby="am-title am-desc" style="max-width:680px;display:block;margin:1.5rem auto">
  <title id="am-title">Anchored Mesh: la arquitectura de Mesh2Play</title>
  <desc id="am-desc">Arriba, los jugadores juegan juntos mediante P2P verificado: la partida, el tribunal de Proof-of-Play que firma recibos y las cosas compartidas que lleva un comité. Abajo, el hub ancla mínimo guarda cuentas, economía y emparejamiento. Recibos y guardados bajan al hub; señales y baneos suben.</desc>
  <defs><marker id="am-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M2 1L8 5L2 9" fill="none" stroke="var(--vp-c-text-2)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>
  <rect x="40" y="30" width="600" height="170" rx="20" fill="var(--vp-c-brand-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1"/>
  <text x="340" y="56" text-anchor="middle" dominant-baseline="central" font-size="16" font-weight="600" fill="var(--vp-c-brand-1)">P2P verificado · los jugadores</text>
  <text x="340" y="78" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Tiempo real, sin servidor de juego</text>
  <rect x="60" y="100" width="170" height="70" rx="10" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1"/>
  <text x="145" y="127" text-anchor="middle" dominant-baseline="central" font-size="15" font-weight="600" fill="var(--vp-c-text-1)">La partida</text>
  <text x="145" y="149" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Rollback, determinista</text>
  <rect x="255" y="100" width="170" height="70" rx="10" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1"/>
  <text x="340" y="127" text-anchor="middle" dominant-baseline="central" font-size="15" font-weight="600" fill="var(--vp-c-text-1)">Proof-of-Play</text>
  <text x="340" y="149" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">El tribunal firma recibos</text>
  <rect x="450" y="100" width="170" height="70" rx="10" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1"/>
  <text x="535" y="127" text-anchor="middle" dominant-baseline="central" font-size="15" font-weight="600" fill="var(--vp-c-text-1)">Lo compartido</text>
  <text x="535" y="149" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Lo lleva un comité</text>
  <line x1="200" y1="203" x2="200" y2="255" stroke="var(--vp-c-text-2)" stroke-width="1.5" marker-end="url(#am-arrow)"/>
  <text x="212" y="229" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Recibos y guardados</text>
  <line x1="480" y1="255" x2="480" y2="203" stroke="var(--vp-c-text-2)" stroke-width="1.5" marker-end="url(#am-arrow)"/>
  <text x="492" y="229" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Señales y baneos</text>
  <rect x="40" y="260" width="600" height="170" rx="20" fill="var(--vp-c-default-soft)" stroke="var(--vp-c-text-3)" stroke-width="1"/>
  <text x="340" y="286" text-anchor="middle" dominant-baseline="central" font-size="16" font-weight="600" fill="var(--vp-c-text-1)">Hub ancla · el ancla</text>
  <text x="340" y="308" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Cliente-servidor mínimo, PHP o Node</text>
  <rect x="60" y="330" width="170" height="70" rx="10" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1"/>
  <text x="145" y="357" text-anchor="middle" dominant-baseline="central" font-size="15" font-weight="600" fill="var(--vp-c-text-1)">Cuentas</text>
  <text x="145" y="379" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Progreso que perdura</text>
  <rect x="255" y="330" width="170" height="70" rx="10" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1"/>
  <text x="340" y="357" text-anchor="middle" dominant-baseline="central" font-size="15" font-weight="600" fill="var(--vp-c-text-1)">Economía</text>
  <text x="340" y="379" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Veredictos finales</text>
  <rect x="450" y="330" width="170" height="70" rx="10" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1"/>
  <text x="535" y="357" text-anchor="middle" dominant-baseline="central" font-size="15" font-weight="600" fill="var(--vp-c-text-1)">Emparejamiento</text>
  <text x="535" y="379" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Partidas y baneos</text>
</svg>
</div>

La parte pesada y rápida (el juego) se ejecuta en los dispositivos de los jugadores; la parte pequeña y lenta en la que hay que confiar (quién tiene qué) se ejecuta en el ancla. Por eso un juego online cuesta lo que cuesta una web, y un tramposo no gana nada.

## Los problemas clásicos del P2P, resueltos

| Problema del P2P clásico | Cómo lo resuelve Anchored Mesh | Más información |
|---|---|---|
| **Trampas**: el anfitrión, o cualquier cliente, puede cambiar el resultado | Simulación determinista y entradas firmadas; con **Proof-of-Play**, un tribunal aleatorio tiene que estar de acuerdo y firmar cada recibo, y el ancla los comprueba antes de que nada cuente | [Modo Mesh y Proof-of-Play](/es/guide/mesh-mode), [Seguridad](/es/guide/security) |
| **El anfitrión se va** y la partida termina para todos | No hay anfitrión: cada jugador ejecuta sus cosas, y lo que comparten lo lleva un comité cuyo siguiente miembro toma el relevo desde el último tick confirmado (0,5–1 s en el ejemplo de la banda) | [La red de jugadores](/es/guide/mesh-network) |
| **Se pierde el progreso**: nada sobrevive a la partida | Cuentas, guardados, inventarios y economía viven en el hub ancla | [El hub](/es/guide/hub) |
| **Encontrar jugadores** necesita un servidor igualmente | El ancla empareja a los jugadores y los presenta; el juego nunca pasa por ella | [Emparejamiento](/es/recipes/matchmaking) |
| **NAT y firewalls** bloquean la conexión directa | STUN (servidores públicos gratuitos, que reparte el hub); otros jugadores como relevos ([Weave](/es/guide/weave)); un relé TURN como última opción | [STUN y TURN](/es/guide/hub#conectar-jugadores-por-internet-stun-y-turn) |
| **Todos ven tu IP** | Solo la conocen los jugadores con sesión iniciada de tu propia sala, y atacarla sirve de poco: el siguiente miembro de un comité toma el relevo y el ancla encuentra al atacante. Para ocultarla del todo, `privacy: 'relay'` | [Las IP de los jugadores](/es/guide/security#las-ip-de-los-jugadores-sin-coste) |
| **Lag y desincronizaciones** | Netcode de rollback con predicción, probado con un 80 % de pérdida de paquetes sin ninguna desincronización; se detectan y se reparan | [Online tan fácil como en local](/es/recipes/netplay) |
| **No escala** más allá de unos pocos jugadores | Cada jugador ejecuta solo sus cosas y se enlaza con los que tiene cerca; lo que comparten todos lo llevan unos pocos y se sigue por árboles | [El mundo abierto](/es/guide/open-world) |

Cada sistema, uno a uno, con diagramas: [Cómo funciona](/es/guide/how-it-works).

## ¿Y sin hub?

El P2P verificado también funciona sin ningún hub, para juegos en los que nada tiene que sobrevivir a la partida:

- **Funciona sin hub:** conectar a dos o más jugadores (con un código que se pasan por copiar y pegar, QR o chat), netcode de rollback y lockstep, simulación determinista, azar sellado que nadie puede trucar, mensajes firmados, detección de desincronización, relevo de anfitrión y juego offline con su propio registro de intentos.
- **Necesita el ancla:** encontrar desconocidos con quien jugar, cuentas y progreso que perduren, una economía y dinero real, el veredicto final anti-trampas y los baneos, y saber quién ataca a un jugador.

En resumen: sin hub, una partida entre jugadores es segura (nadie puede cambiar el juego compartido sin que se note), pero nada se guarda al acabar, porque no hay nadie neutral que lo guarde. Añadir el ancla más tarde no exige cambiar el código del juego. Consulta [Juegos sin servidor](/es/recipes/serverless).
