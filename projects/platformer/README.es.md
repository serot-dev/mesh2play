# Carrera de plataformas

Un juego de carreras de plataformas para 1 a 8 jugadores por sala, hecho con [Mesh2Play](https://serot-dev.github.io/mesh2play/es/). Desarrollado por Serot.Dev · licencia MIT · [English](README.md)

Todos los jugadores ejecutan la misma carrera determinista (números enteros a 60 ticks por segundo) y solo viajan las entradas, de jugador a jugador por WebRTC, con rollback: tu corredor responde al momento, y los demás se predicen y se corrigen. El hub solo presenta a los jugadores.

> **En desarrollo.** Es la fase 1 de 6: el motor, los tres cuerpos, los empujones, los checkpoints, la pista de atletismo, la red y los controles. Después llegan las salas con amigos, las cajas de objetos, más circuitos, las cuentas y el progreso.

## Jugar

**Dentro del repositorio de Mesh2Play**, compila las demos y abre la página en Chrome:

```powershell
node examples/browser/build.mjs
start docs/public/demos/platformer.html
```

La página tiene dos jugadores lado a lado (`?players=1…8` para más), cada uno un cliente completo con su cuenta y sus claves, conectados por WebRTC real a través de un hub que funciona dentro de la página. Haz clic en un jugador para controlarlo.

**Con Vite** (también es como se ejecutará el proyecto descargado):

```powershell
npm.cmd run dev      # el juego en http://localhost:5173
npm.cmd run hub      # un hub para tu red, por la misma dirección
```

Después abre `http://<tu ordenador>:5173/?hub=http://<tu ordenador>:5173` en cada dispositivo: cada uno es un jugador, y la página muestra el enlace para compartir.

## Controles

| Acción | Teclado | Mando |
|---|---|---|
| Correr | ← → o A D | Stick izquierdo o cruceta |
| Saltar (mantén para más altura) | Espacio, ↑ o W | Botón inferior |
| Acción: usar tu primer objeto (llevas dos, en cola) | E, Mayús o Intro | Botón izquierdo o derecho |

Se pueden cambiar en la pantalla **Controles** y se guardan. En móviles y tabletas aparecen botones en pantalla: una cruceta para moverte a la izquierda, y saltar y acción a la derecha (gira el móvil).

## Los cuerpos

| Cuerpo | Velocidad | Salto | Peso | Agilidad | Su camino propio |
|---|---|---|---|---|---|
| Bajo | 4 | 2 | 2 | 4 | Cabe por los huecos de una casilla |
| Alto | 3 | 4 | 3 | 2 | Llega a las plataformas a cuatro casillas de altura |
| Pesado | 3 | 2 | 4 | 3 | Rompe las cajas y empuja a los demás |

Todos los cuerpos suman 12. En la pista de atletismo, con el corredor automático, los tres llegan con menos de medio segundo de diferencia en una carrera de 30 segundos.

## Código

| Carpeta | Qué contiene |
|---|---|
| `src/rules/` | La carrera: cuerpos, circuitos, el paso determinista y el corredor automático. Sin navegador ni red. |
| `src/tracks/` | Los circuitos, como datos. |
| `src/app/` | La página: entrar en una sala, la carrera por la red, el dibujo y los controles. |
| `test/` | Determinismo, física, equilibrio, 8 jugadores con mala red y una comprobación en Chrome real. |
