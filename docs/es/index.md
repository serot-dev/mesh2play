---
title: "Mesh2Play: librería para desarrollar juegos multijugador online"
titleTemplate: false
layout: home
hero:
  name: Mesh2Play
  image:
    light: /logo.png
    dark: /logo-dark.png
    alt: Mesh2Play
  text: Juegos online y apps en tiempo real, bien hechos
  tagline: Librería modular en TypeScript para desarrollar juegos multijugador y experiencias online en tiempo real, construida sobre Anchored Mesh. Los jugadores juegan juntos mediante P2P verificado, Proof-of-Play hace inútil hacer trampas, Weave Relays hace que los jugadores lleven a los que no pueden conectarse directamente y un hub ancla mínimo guarda lo que debe perdurar. El bajo coste y la velocidad del P2P, sin sus problemas clásicos.
  actions:
    - theme: brand
      text: Empezar
      link: /es/guide/quick-start
    - theme: alt
      text: Cómo funciona Anchored Mesh
      link: /es/guide/anchored-mesh
    - theme: alt
      text: Jugar el juego de demostración
      link: /es/games/platform-race
    - theme: alt
      text: Jugar la demo de rollback
      link: /es/examples/duel
    - theme: alt
      text: Referencia API (inglés)
      link: /api/
features:
  - title: Anchored Mesh y Proof-of-Play
    details: Los jugadores alojan el juego mediante P2P verificado; Proof-of-Play hace inútil hacer trampas (tribunales aleatorios, recibos firmados, checkpoints Merkle, auditorías); un hub ancla mínimo guarda cuentas y economía, en cualquier hosting web de bajo coste.
    link: /es/guide/anchored-mesh
  - title: Weave Relays (en construcción)
    details: A los jugadores que no pueden conectarse directamente los llevan otros jugadores, mediante puentes que se reemplazan solos; el hub solo los presenta y TURN pasa a ser opcional.
    link: /es/guide/weave
  - title: Crea cualquier juego online
    details: RPG de acción y MMO, shooters y battle royale, carreras, deportes y lucha, supervivencia y crafteo, juegos de cartas, de mesa y de preguntas, aventuras cooperativas y apps colaborativas.
    link: /es/guide/game-types
  - title: Sensación de cero lag
    details: Sesiones de predicción y rollback, relay de entradas, reconciliación de cliente y replicación por deltas con presupuesto de ancho de banda.
  - title: Segura por diseño
    details: El cliente solo envía intenciones. Validación con Zod, límites de ritmo, inventario «todo o nada», sesiones HttpOnly, login con Google y tickets de un solo uso.
  - title: Núcleo determinista
    details: Azar con semilla, matemáticas enteras, bucle de paso fijo y un ECS con snapshots. Mismas entradas, mismo resultado, en cualquier dispositivo.
  - title: UDP en el navegador
    details: WebTransport (HTTP/3) y canales de datos WebRTC con carriles fiable y no fiable, y respaldo automático por WebSocket.
---
