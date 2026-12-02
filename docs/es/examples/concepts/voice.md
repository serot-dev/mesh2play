---
description: "Chat de voz por proximidad con VoiceChat y proximityVolume: audio directo entre jugadores por WebRTC, con la señalización del juego y sin servidor de voz."
---

# Voz que se apaga con la distancia

El audio va directo de un jugador al otro por WebRTC, con la misma señalización que el juego: sin servidor de voz. Cada pantalla decide lo fuerte que suena el otro según lo lejos que estén, y silenciar es el pulsar para hablar.

<Demo src="/demos/concepts/voice.html" code="examples/concepts/voice/main.ts" title="Voz que se apaga con la distancia" :height="690" />

## Qué enseña

- **`VoiceChat`** con la señalización del juego: las señales de voz van aparte de las del juego, así que una conexión al hub lleva las dos.
- **Solo te hablan los jugadores a los que te unes** (`voice.join`): una llamada de alguien a quien no te uniste se ignora. La página se une a quien está conectado, cada 2 segundos.
- **`proximityVolume(distance, near, far)`**: volumen completo dentro del círculo interior, silencio fuera del exterior, y entre medias baja como el sonido en el mundo real y en los motores de juego (unos 6 dB menos cada vez que se dobla la distancia): rápido cerca, despacio lejos. Una bajada en línea recta (`'linear'`) suena fuerte casi todo el camino y luego cae de golpe.
- **Desde dónde**: el audio 3D del navegador (`PannerNode` con HRTF) coloca la voz del otro jugador a la izquierda, a la derecha, delante o detrás, como la oye una cabeza (mejor con auriculares). El volumen y la posición se deslizan a sus nuevos valores (`setTargetAtTime`) en vez de saltar en cada fotograma, lo que haría chasquidos.
- **Los filtros del micrófono**: con *mi micrófono*, la cancelación de eco, la supresión de ruido y la ganancia automática se pueden quitar antes de empezar, para oír qué hace cada uno (la supresión de ruido puede cortar sílabas suaves). *Parar voz* y activarla otra vez para comparar.
- **El medidor está en decibelios**, como el oído percibe el volumen: cada 6 dB menos suena más o menos la mitad de fuerte.
- **`voice.mute`**: pulsar para hablar. Silenciado, el otro lado oye silencio.
- **La demo no necesita micrófono**: cada voz es un tono hecho en la página (Ana más grave, Ben más agudo). Elige *mi micrófono* para usar el tuyo (necesita HTTPS y tu permiso).

## El código

Las posiciones viajan como en el primer ejemplo (`pos`). *Activar voz* crea el audio tras un clic (los navegadores lo exigen), la voz y `VoiceChat`. Cada voz que llega pasa por una ganancia (distancia), un panoramizador 3D (posición) y un medidor (Web Audio); en cada fotograma los dos se deslizan a los valores de donde están los jugadores. *Parar voz* lo cierra todo, para poder empezar otra vez con otros filtros.

<<< @/../examples/concepts/voice/main.ts

Los paneles, las cuentas y el hub dentro de la página salen de `examples/concepts/kit.ts`, un escenario para estos ejemplos que tu juego no necesita. Para ejecutarlo en tu ordenador: `npm ci && npm run build && node examples/browser/build.mjs` y abre `docs/public/demos/concepts/voice.html`.

## Pruébalo tú

- Oye la diferencia: `proximityVolume(d, NEAR, FAR, 'linear')`, y aléjate despacio.
- Cambia los círculos: `NEAR = 15`, `FAR = 120`.
- Pulsar para hablar con una tecla: `voice.mute(false)` mientras Espacio está pulsado.
- Únete solo a los jugadores más cercanos: `voice.join` a los que estén dentro de `FAR` y `voice.leave` a los que se alejen.

## En tu juego

Lee [Voz](/es/recipes/voice): privacidad de la IP con un relay TURN (`privacy: 'relay'`), por qué unirse a los pocos jugadores más cercanos y no a una multitud (cada voz que envías es un flujo que subes), el sonido en 3D en tu motor, y qué hacer si la voz se corta.
