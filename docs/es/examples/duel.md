# Duelo con rollback (jugable)

Una arena mínima para 2 jugadores que muestra la red con **predicción/rollback**. Tú eres el azul; el rojo es un bot al otro lado de una red con lag simulado. Muévete con **WASD / flechas** o haz clic en tu pantalla para ir allí (mantén y arrastra para dirigirlo), y ataca con **Espacio** (en el móvil: la mitad izquierda de la pantalla es un joystick, más el botón GOLPE). El azul es un 25% más rápido que el rojo, para que puedas escapar.

Por defecto el rojo se dibuja **solo como estaba de verdad**: con las entradas que ya han llegado, sin adivinar, así que nunca hay que corregirlo. Va por detrás lo que dure la latencia, y con una latencia normal no se nota; desmarca la casilla para ver el presente adivinado. Tu propio luchador siempre está en el presente.

<Demo src="/demos/duel.html" code="examples/browser/duel.ts" title="Duelo con rollback" :height="640" eager />

Empieza con 40 ms de ida, lo normal dentro del mismo continente; la etiqueta dice qué significa cada valor (otro continente son unos 80–150 ms). Las reglas van a 60 ticks por segundo, como un juego de lucha, y cada luchador se dibuja entre sus dos últimas posiciones; cuando un rollback corrige al rival, su círculo se desliza hasta su sitio en vez de saltar.

Tres tipos de netcode para comparar con la misma latencia (la etiqueta dice cuánto espera tu propia tecla):

| Netcode | Tu tecla espera | Qué ves |
|---|---|---|
| Rollback | nada | Te mueves al instante; al rival se le adivina hasta que llega su tecla, y se corrige si se falló. |
| **Rollback + retardo pequeño** (por defecto) | más o menos la latencia de ida, como mucho 50 ms (3 ticks) | Lo que hacen los juegos de lucha (GGPO, Street Fighter 6): un retardo tan corto que no se nota quita la mayoría de las adivinanzas, y el rollback tapa el resto. Se ajusta a la latencia. |
| Solo retardo | un viaje de ida y vuelta | No se adivina nada, así que nada se corrige, pero a 300 ms tu propio personaje responde con más de medio segundo de retraso. |

**Prueba esto:** con 40 ms los tres se parecen, y "solo retardo" ya se nota algo pesado. Pon 300 ms: con rollback el azul sigue respondiendo al instante en tu pantalla; con "solo retardo" notas la espera.

El rojo es un bot que cambia mucho de dirección, el caso más difícil de adivinar. En el [ejemplo de rollback por conceptos](/es/examples/concepts/rollback) juegan dos personas directamente, de jugador a jugador, y una persona real cambia menos de dirección. Aquí cada tecla pasa por un relay (ida y vuelta), así que las adivinanzas duran un viaje completo.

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
