---
title: "Mesh2Play: juegos online, experiencias online y apps colaborativas"
titleTemplate: false
description: "Librería TypeScript para que varias personas compartan algo online en tiempo real: un juego, una sala virtual, un tablero. Al coste de una web."
layout: home
hero:
  name: Mesh2Play
  image:
    light: /logo.png
    dark: /logo-dark.png
    alt: Mesh2Play
  text: Compartir algo online, en tiempo real
  tagline: Una librería TypeScript para juegos, experiencias online y apps colaborativas. Lo que pasa en vivo va directo de una persona a otra; un hub pequeño, en un hosting web normal, guarda lo que debe durar.
  actions:
    - theme: brand
      text: Empezar
      link: /es/guide/introduction
    - theme: alt
      text: Cómo funciona
      link: /es/guide/anchored-mesh
    - theme: alt
      text: Verlo en marcha
      link: /es/examples/
features:
  - title: Juegos
    details: Carreras, tiros, cartas, cooperativos, un mundo abierto con miles. Tu personaje se mueve al momento y nadie espera a nadie.
    link: /es/guide/quick-start
    linkText: Tu primer juego
  - title: Experiencias online
    details: Una sala virtual, un concierto, una clase, un museo que se visita en grupo. Avatares, voz según la distancia y lo que ven todos a la vez.
    link: /es/guide/virtual-room
    linkText: Tu primera sala virtual
  - title: Apps colaborativas
    details: Un tablero de tareas, una pizarra, una votación. Los cursores de todos, cambios que no se pisan, y sigue se vaya quien se vaya.
    link: /es/guide/board
    linkText: Tu primer tablero
---

## Cómo funciona

<Drawing name="mesh" />

Las personas están enlazadas entre sí: eso es la malla (*mesh*). Un servidor pequeño guarda sus cuentas, partidas y salas: eso es el ancla (*anchor*). Si alguien tiene mala conexión, le lleva otra persona. Si alguien se va, lo que compartían sigue. Si el hub se cae, quienes ya están juntos siguen.

## Las ideas, por su nombre

Cada una tiene su página: qué es, qué hace y cómo funciona.

<div class="ideas">

- [**Anchored Mesh** Cómo está hecha Mesh2Play: personas enlazadas entre sí y un servidor pequeño que guarda lo que debe durar.](/es/guide/anchored-mesh)
- [**Hub ancla** Ese servidor pequeño. Cuentas, partidas, objetos y salas, en un hosting web normal. Nunca ejecuta el juego.](/es/guide/hub)
- [**Weave** La red. Enlaza a las personas directamente; si dos no pueden, las lleva otra, sin poder leer nada.](/es/guide/connection)
- [**Netmap** Un mapa de quién está cerca de quién en internet, para enlazar a cada uno con quien antes le responde.](/es/guide/connection#el-netmap)
- [**Tipos de cosas** Propia, compartida, ambiental o tema: di de quién es cada cosa y la librería hace el resto.](/es/guide/things)
- [**Comités y árboles** Unos pocos de los presentes llevan lo que es de todos y lo pasan a cientos. Si uno se va, sigue otro.](/es/guide/committees)
- [**Echo** Cuando alguien pierde la señal, su personaje sigue un momento, y nadie más se detiene.](/es/guide/things#echo)
- [**Proof-of-Play** Lo que alguien gana cuenta cuando lo firman quienes lo vieron. Hacer trampas deja de compensar.](/es/guide/proof-of-play)
- [**Mundo abierto** Un mundo sin salas, para cientos: cada uno ve lo que tiene cerca, y la multitud más allá.](/es/guide/open-world)

</div>

## Esto es una votación entera

```ts
import { joinWorld, presence, shared } from 'mesh2play';

const world = await joinWorld({
  hub: 'https://my-hub.example',
  app: { id: 'my-app', version: '1' },
  things: {
    cursor: presence<{ x: number; y: number }>(), // cada cual tiene el suyo
    votes: shared<number, 'up'>({ spawn: () => 0, step: (n, ups) => n + ups.length }), // de todos
  },
});
```

## Qué te llevas

| | |
|---|---|
| **Cuesta lo que una web** | El hub es una carpeta en un hosting PHP, o un programa Node. Lo que se mueve en las pantallas nunca pasa por él ([comparado](/es/guide/introduction)) |
| **Hacer trampas sale poco a cuenta** | Lo que alguien gana cuenta solo si lo firman quienes lo vieron ([Proof-of-Play](/es/guide/proof-of-play)) |
| **Lo de alrededor ya está hecho** | Cuentas, invitaciones, amistades, chat, voz, objetos, intercambios, una tienda y un panel para tu equipo ([qué piezas](/es/guide/game-types)) |
| **Es tuya** | MIT, en tu hosting. Nadie puede apagarla |

Para ver un juego entero hecho con ella, [juega a Platform Race](/es/games/platform-race): carreras de hasta 8, con su código.
