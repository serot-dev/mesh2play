# Voz

La voz entre jugadores va directamente de uno a otro (audio WebRTC), así que no hay servidor de voz que pagar. Usa la misma señalización que el juego.

Los navegadores solo dan el micrófono a páginas servidas por HTTPS (o desde `localhost`): con HTTP sin cifrar `navigator.mediaDevices` no existe. El resto de Mesh2Play también funciona ahí (probado en Chrome con un origen HTTP sin cifrar), la voz no. Probado entre dos páginas reales de Chrome con `npm run e2e:browser`.

```ts
import { VoiceChat, proximityVolume } from '@mesh2play/net';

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
