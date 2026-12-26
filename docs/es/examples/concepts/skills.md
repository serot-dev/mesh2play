---
description: "Habilidades activas y pasivas con SkillBook y un aturdimiento con EffectBook, en un duelo pequeño que ejecutan los dos jugadores: maná, tiempos de recarga y efectos de control comprobados en cada lanzamiento."
---

# Habilidades y efectos, comprobados por los dos jugadores

Un duelo pequeño con bola de fuego, aturdir, curar y una pasiva que añade vida. El combate es una cosa compartida: los dos jugadores lo ejecutan 20 veces por segundo con las mismas reglas, así que los botones solo son una ayuda.

<Demo src="/demos/concepts/skills.html" code="examples/concepts/skills/main.ts" title="Habilidades y efectos, comprobados por los dos jugadores" :height="520" />

## Qué enseña

- **`SkillBook`**: habilidades como datos con coste y tiempo de recarga; `learn`, y `cast`, que lo comprueba todo y empieza la recarga.
- **Una pasiva** (`toughness`, +20% de vida) leída con `passives` y `applyModifiers`.
- **`EffectBook`**: un aturdimiento que `prevents` (impide) actuar durante 2 segundos, actualizado en cada tick.
- **Las reglas comprueban, los botones solo ayudan**: el botón de trampa pide cinco bolas de fuego a la vez y la recarga rechaza cuatro, en los dos lados.
- **Saber cómo fue** (`attempt`): `confirmed`, o `conflict` cuando las reglas lo rechazaron (`ctx.refuse`). El porqué se les pregunta a las mismas reglas, con la copia de esta pantalla.

## El código

`effects` y `skills` son las reglas, y `cast` las aplica. `duel` es la cosa compartida: su `step` ejecuta lo que pidió cada jugador, y después los efectos y el maná. El resto envía lanzamientos y dibuja el estado.

<<< @/../examples/concepts/skills/main.ts

Los paneles, las cuentas y el hub dentro de la página salen de `examples/concepts/kit.ts`, un escenario para estos ejemplos que tu juego no necesita. Para ejecutarlo en tu ordenador: `npm ci && npm run build && node examples/browser/build.mjs` y abre `docs/public/demos/concepts/skills.html`.

## Pruébalo tú

- Haz que el aturdimiento dure más (`duration: 100`) o que la bola de fuego cueste más (`cost: 25`).
- Añade una habilidad: `shield`, un efecto con `modifiers: [{ stat: 'defence', bp: 5000 }]`.
- Dale a la curación una recarga global (`globalCooldown: 20`): tras ella no se puede lanzar nada durante un segundo.

## En tu juego

Las mismas reglas sirven en un combate contra un jefe que llevan unos pocos de sus jugadores, o en una partida con rollback. Mira [Objetos, efectos, crafteo, misiones y PvP](/es/recipes/gameplay#habilidades-activas-y-pasivas) y [Monturas, mascotas y habilidades](/es/recipes/companions#habilidades).
