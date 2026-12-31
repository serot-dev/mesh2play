[English](README.md) · **Español**

# Prueba de carga

`examples/bench/load.ts` ejecuta el [servidor de la mazmorra](https://serot-dev.github.io/mesh2play/es/examples/dungeon) con N jugadores simulados en **un solo proceso de Node** y mide el coste completo por tick: simulación, IA de monstruos, combate, AOI, replicación por deltas y codificación MessagePack de cada paquete. Los jugadores aparecen repartidos en un mapa a su medida (con 2 lobos por jugador) y cambian de dirección de vez en cuando.

Necesita Node 20 o posterior y una copia del repositorio con `npm ci && npm run build` ejecutado una vez.

```bash
npm run bench                 # 250, 1000 y 2000 jugadores
npx tsx examples/bench/load.ts 500 4000
```

Ejecución de referencia (sandbox en la nube con 2 vCPU Xeon a 2,3 GHz, Node 22; el bucle del servidor usa un núcleo):

```
  250 players · map 380x380   · tick avg 1.75 ms  · p99 14.15 ms (budget 50 ms) · 0.8 KiB/s per player
 1000 players · map 759x759   · tick avg 9.15 ms  · p99 27.72 ms (budget 50 ms) · 0.8 KiB/s per player
 2000 players · map 1074x1074 · tick avg 21.37 ms · p99 44.26 ms (budget 50 ms) · 0.8 KiB/s per player
```

## Cuántos jugadores aguanta un hub

`examples/bench/hub-players.ts` arranca su propio hub y juega contra él con N jugadores simulados por HTTP real; cada uno pide lo que pide un jugador de `joinWorld`: consultas, quién hay, plazas, guardados, recibos e inicio de sesión. Muestra el tiempo de procesador del hub y cuánto espera una petición corta. Los resultados están en [Crecer](https://serot-dev.github.io/mesh2play/es/guide/scaling#cuantos-jugadores-aguanta-un-hub).

```bash
npx tsx examples/bench/hub-players.ts world 1000 5000   # un mundo abierto
npx tsx examples/bench/hub-players.ts rooms 1000        # salas de 8
npx tsx examples/bench/hub-players.ts edge 5000         # consultas recogidas por edge hubs
```

No lo apuntes nunca (`M2P_HUB`) a un hub en el que juega gente: crea cuentas y lo llena de trabajo.

## Cómo leer los números

- A 20 ticks por segundo el presupuesto es de **50 ms por tick**. Con unos 2000 jugadores activos el p99 se acerca al límite, así que ahí es donde un servidor dividiría su mundo en más procesos. Jugando con P2P verificado, ningún proceso ejecuta el mundo: cada jugador ejecuta sus propias cosas.
- El ancho de banda es bajo porque solo viajan los campos que cambian de las entidades cercanas. Los jugadores reales hacen más cosas que estos bots, así que cuenta con varias veces más.
- La prueba no incluye sockets reales ni base de datos. Mide tu propio juego: ejecútala en tu hardware con tu lógica.
