---
description: "Una pelea jugable para dos con rollback: cómo la predicción esconde la latencia y qué ve el otro jugador, con el retraso que elijas."
---
# Duelo con rollback (jugable)

Una arena mínima para 2 jugadores que muestra la red con **predicción/rollback**. Tú eres el azul; el rojo es un bot al otro lado de una red con lag simulado. Muévete con **WASD / flechas** o haz clic en tu pantalla para ir allí (mantén y arrastra para dirigirlo), y ataca con **Espacio** (en el móvil: la mitad izquierda de la pantalla es un joystick, más el botón GOLPE). El azul es un 25% más rápido que el rojo, para que puedas escapar.

Por defecto el rojo se dibuja **solo como estaba de verdad**: con las entradas que ya han llegado, sin adivinar, así que nunca hay que corregirlo. Va por detrás lo que dure la latencia, y con una latencia normal no se nota; desmarca la casilla para ver el presente adivinado. Tu propio luchador siempre está en el presente.

<Demo src="/demos/duel.html" code="examples/browser/duel.ts" title="Duelo con rollback" :height="640" eager />

Empieza con 40 ms de ida, lo normal dentro del mismo continente; la etiqueta dice qué significa cada valor (otro continente son unos 80–150 ms). Las reglas van a 60 ticks por segundo, como un juego de lucha, y cada luchador se dibuja entre sus dos últimas posiciones; cuando un rollback corrige al rival, su círculo se desliza hasta su sitio en vez de saltar.

Tres tipos de netcode para comparar con la misma latencia (la etiqueta dice cuánto espera tu propia tecla), y cuándo conviene cada uno:

| Netcode | Tu tecla espera | Qué ves | Cuándo conviene |
|---|---|---|---|
| **Solo retardo** (por defecto) | un viaje de ida y vuelta | No se adivina nada, así que nada se corrige: las dos pantallas muestran lo mismo, y un golpe siempre cuadra con lo que viste. | Jugadores de la misma región (hasta unos 60 ms de ida, donde la espera queda por debajo de unos 120 ms), y juegos donde un poco de retraso en el control no importa: estrategia, turnos, cartas, cooperativos. El clásico *lockstep* de los juegos de estrategia en tiempo real. |
| Rollback + retardo pequeño | más o menos la latencia de ida, como mucho 50 ms (3 ticks) | Apenas notas la espera; al rival se le adivina menos tiempo, y el rollback tapa el resto. Se ajusta a la latencia. | Juegos rápidos entre jugadores lejanos: lucha, deportes, acción. Lo que hacen los juegos de lucha actuales. |
| Rollback | nada | Te mueves al instante; al rival se le adivina hasta que llega su tecla, y se corrige si se falló. | Cuando cada fotograma de tu propio control cuenta y los jugadores están cerca; es el que más corrige. |

**Ver al rival solo como estaba de verdad** (activado por defecto) dibuja al rival con las entradas que ya han llegado, sin adivinar. Con *solo retardo* no cambia nada, porque no se adivina nada. Con los dos modos de rollback quita las correcciones, pero el rival se dibuja un poco tarde mientras tu luchador está en el presente: un golpe puede venir de un rival que aún parecía lejos. Déjalo activado en juegos donde importa más una imagen fluida que el contacto exacto (movimiento, fantasmas en carreras, cooperativos); desactívalo en juegos de lucha, donde el presente adivinado se acerca más a la verdad.

**Prueba esto:** con 40 ms "solo retardo" se ve lo más limpio y la espera casi no se nota. Pon 120 ms y luego 300 ms: con "solo retardo" tus propios movimientos se vuelven pesados, mientras que con los modos de rollback el azul sigue respondiendo al instante. Ahí es donde el rollback compensa.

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
