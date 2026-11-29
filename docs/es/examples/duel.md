<script setup>
import { withBase } from 'vitepress';
</script>

# Duelo con rollback (jugable)

Una arena mínima para 2 jugadores que muestra la red con **predicción/rollback**. Tú eres el azul; el rojo es un bot al otro lado de una red con lag simulado. Muévete con **WASD / flechas** y ataca con **Espacio** (en el móvil: la mitad izquierda de la pantalla es un joystick, más el botón HIT).

<iframe :src="withBase('/demos/duel.html')" style="width:100%;height:640px;border:0;border-radius:12px;background:#0a0d14" title="Demo del duelo con rollback"></iframe>

<a :href="withBase('/demos/duel.html')" target="_blank" rel="noopener">Abrir la demo a pantalla completa</a>

**Prueba esto:** pon la latencia a 300 ms. Con rollback activado, el azul sigue respondiendo al instante en tu pantalla y la del rival se corrige sola. Desactívalo: ahora esperas un viaje de ida y vuelta completo antes de que tu propio personaje se mueva; así es la red clásica con retardo.

## Cómo está hecho

El juego es un `RollbackSim` determinista con posiciones enteras (`examples/duel/game.ts`):

```ts
export class DuelSim implements RollbackSim<DuelState, number> {
  state = initialDuel();
  snapshot() { return structuredClone(this.state); }
  restore(s: DuelState) { this.state = structuredClone(s); }
  step(inputs: Readonly<Record<string, number>>) { /* mover, atacar, dañar: solo enteros */ }
}
```

Cada par ejecuta una `RollbackSession` y un `InputRelay` mínimo confirma los ticks:

```ts
const session = new RollbackSession(sim, { players: ['a', 'b'], local: 'a', emptyInput: 0 });
const sent = session.addLocalInput(botones);       // instantáneo en tu pantalla
send(sent);                                        // al relay
session.addConfirmedFrame(frame.tick, frame.inputs);
session.advance();                                 // rebobina y re-simula cuando una predicción falla
```

## Ejecución sin navegador

`npx tsx examples/duel/run.ts` juega una partida completa entre dos bots con 150 ms y 300 ms de latencia de ida y comprueba que ambas pantallas terminan idénticas bit a bit a la repetición autoritativa:

```
a: latency 150 ms · rollbacks 58 · re-simulated ticks 522 · stalls 0
b: latency 300 ms · rollbacks 54 · re-simulated ticks 648 · stalls 0
HP a=2 b=0 winner=a
Both screens identical to the authoritative replay: true
```

Genera la página del navegador con `npm run demo:build` (un único HTML autocontenido).
