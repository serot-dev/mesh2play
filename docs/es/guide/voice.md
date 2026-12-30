---
description: "Voz con Mesh2Play, directa entre personas y sin servidor de voz: por distancia, por sala, y qué hacer si se corta."
---
# Voz

La voz entre jugadores va directamente de uno a otro (audio WebRTC), así que no hay servidor de voz que pagar. Usa la misma señalización que el juego.

Los navegadores solo dan el micrófono a páginas servidas por HTTPS (o desde `localhost`): con HTTP sin cifrar `navigator.mediaDevices` no existe. El resto de Mesh2Play también funciona ahí (probado en Chrome con un origen HTTP sin cifrar), la voz no. Probado entre dos páginas reales de Chrome con `npm run e2e:browser`.

```ts
import { VoiceChat, proximityVolume } from '@mesh2play/weave';

const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
const voice = new VoiceChat({
  signaler, me, stream: mic,
  onStream: (peer, stream) => reproducir(peer, stream), // un elemento <audio>, o Web Audio para sonido 3D
  onLeave: (peer) => parar(peer),
});
voice.join(party.members);           // el grupo, la sala o los jugadores de alrededor
voice.mute(true);                    // pulsar para hablar: mute(false) mientras la tecla está pulsada
voice.leave(jugadorQueSeAleja);

// A tope hasta 5, en silencio desde 30, bajando entre medias como el sonido real. Deslizar, no saltar (chasquidos).
ganancia(peer).setTargetAtTime(proximityVolume(distanciaA(peer), 5, 30), audio.currentTime, 0.05);
```

- **Solo hablan los jugadores que se han unido entre sí.** Una llamada de alguien a quien no hiciste `join` se ignora, así que nadie puede imponerte su voz.
- **Sin llamadas cruzadas.** Llama el jugador con el id más bajo; el otro avisa de que está listo cuando se une, así que da igual quién se una primero.
- **Privacidad de la IP:** `privacy: 'relay'` envía la voz solo por un relé TURN, como los datos (mira [Seguridad](/es/guide/security#las-ip-de-los-jugadores-sin-coste)).
- **El límite es la subida.** Cada voz que envías es un flujo que subes (unos 30–50 kbit/s con Opus): únete a los pocos jugadores más cercanos, no a toda una multitud. Para una banda de 40, da el canal de voz a los líderes, o usa un servicio de voz.

<Drawing name="voice" />

## Sonido en 3D

Mesh2Play lleva la voz y da el volumen para una distancia (`proximityVolume`). Desde dónde suena la voz es trabajo de tu motor, como cualquier otro sonido del juego: en Unity un `AudioSource` con mezcla espacial, en Godot un `AudioStreamPlayer3D`, en el navegador un `PannerNode` de Web Audio con `panningModel: 'HRTF'` (izquierda, derecha, delante, detrás, mejor con auriculares). Desactiva su propia atenuación (`rolloffFactor: 0`) cuando el volumen sale de `proximityVolume`. El [ejemplo de voz](/es/examples/concepts/voice) hace justo esto.

## Si la voz se corta

1. **Mide primero.** Abre `chrome://webrtc-internals` durante una llamada y mira el audio que llega: `packetsLost` y `concealedSamples` (trozos que el navegador tuvo que rellenar). Si están cerca de cero, la red va bien y los cortes vienen del procesado del micrófono.
2. **Los filtros del micrófono.** Los navegadores activan por defecto la cancelación de eco, la supresión de ruido y la ganancia automática. Ayudan con altavoces y en sitios ruidosos, pero la supresión de ruido puede cortar sílabas suaves y el principio de las palabras, y la ganancia automática puede subir y bajar el volumen a golpes. Deja que el jugador los quite en tus ajustes:
   ```ts
   const mic = await navigator.mediaDevices.getUserMedia({
     audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false },
   });
   ```
   Mantén la cancelación de eco salvo que el jugador use auriculares: sin ella, un jugador con altavoces devuelve a todos sus propias voces.
3. **Probar en un solo ordenador.** Dos jugadores en la misma máquina comparten micrófono y altavoces: usa auriculares o, mejor, prueba con dos dispositivos.

## Pruébalo

<Demo src="/demos/concepts/voice.html" title="Voz según la distancia" code="examples/concepts/voice/main.ts" />

## Si algo falla, y qué sigue

- `navigator.mediaDevices` es `undefined`: la página no va por HTTPS.
- Sigue con [el chat](/es/guide/chat) y [una sala virtual](/es/guide/virtual-room).
