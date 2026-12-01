---
description: "Habilidades activas y pasivas con SkillBook y un aturdimiento con EffectBook, en un duelo pequeño en el que el host comprueba maná, tiempos de recarga y efectos de control en cada lanzamiento."
---

# Habilidades y efectos, comprobados por una autoridad

Un duelo pequeño con bola de fuego, aturdir, curar y una pasiva que añade vida. El host lleva el combate 20 veces por segundo y comprueba cada lanzamiento, así que los botones solo son una ayuda.

<Demo src="/demos/concepts/skills.html" code="examples/concepts/skills/main.ts" title="Habilidades y efectos, comprobados por una autoridad" :height="520" />

## Qué enseña

- **`SkillBook`**: habilidades como datos con coste y tiempo de recarga; `learn`, y `cast`, que lo comprueba todo y empieza la recarga.
- **Una pasiva** (`toughness`, +20% de vida) leída con `passives` y `applyModifiers`.
- **`EffectBook`**: un aturdimiento que `prevents` (impide) actuar durante 2 segundos, actualizado en cada tick.
- **La autoridad comprueba, los botones solo ayudan**: el botón de trampa envía cinco bolas de fuego a la vez y la recarga rechaza cuatro.
- **Estado y respuestas como datos**: el host envía el combate 20 veces por segundo (`reliable: false`) y cada respuesta como `{ skill, error }`.

## El código

`effects` y `skills` son las reglas. `newFighter` aprende las habilidades y aplica la pasiva. En el host, `decide` comprueba una petición (¿aturdido? `skills.cast` dice por qué no) y el bucle de 20 Hz actualiza efectos y maná y envía el estado; el otro jugador solo envía peticiones `cast` y dibuja.

<<< @/../examples/concepts/skills/main.ts

Los paneles, las cuentas y el hub dentro de la página salen de `examples/concepts/kit.ts`, un escenario para estos ejemplos que tu juego no necesita. Para ejecutarlo en tu ordenador: `npm ci && npm run build && node examples/browser/build.mjs` y abre `docs/public/demos/concepts/skills.html`.

## Pruébalo tú

- Haz que el aturdimiento dure más (`duration: 100`) o que la bola de fuego cueste más (`cost: 25`).
- Añade una habilidad: `shield`, un efecto con `modifiers: [{ stat: 'defence', bp: 5000 }]`.
- Dale a la curación una recarga global (`globalCooldown: 20`): tras ella no se puede lanzar nada durante un segundo.

## En tu juego

Las mismas comprobaciones se hacen en un tribunal en un mundo compartido, o en cada pantalla con rollback (las habilidades son deterministas). Mira [Objetos, efectos, crafteo, misiones y PvP](/es/recipes/gameplay#habilidades-activas-y-pasivas) y [Monturas, mascotas y habilidades](/es/recipes/companions#habilidades).
