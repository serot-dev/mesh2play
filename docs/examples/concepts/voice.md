---
description: "Proximity voice chat with VoiceChat and proximityVolume: audio straight between players over WebRTC, with the game's signaling and no voice server."
---

# Voice that fades with distance

The audio goes straight from one player to the other over WebRTC, through the same signaling as the game: no voice server. Each screen sets how loud the other sounds from how far apart they are, and mute is push-to-talk.

<Demo src="/demos/concepts/voice.html" code="examples/concepts/voice/main.ts" title="Voice that fades with distance" :height="690" />

## What it shows

- **`VoiceChat`** with the game's signaler: voice signals are kept apart from the game's, so one connection to the hub carries both.
- **Only players you join talk to you** (`voice.join`): a call from someone you did not join is ignored. The page joins whoever is connected, every 2 seconds.
- **`proximityVolume(distance, near, far)`**: full volume inside the inner circle, silent outside the outer one; the meter shows what arrives after the volume.
- **`voice.mute`**: push-to-talk. Muted, the other side hears silence.
- **No microphone needed for the demo**: each voice is a tone made in the page (Ana lower, Ben higher). Choose *my microphone* to use yours (it needs HTTPS and your permission).

## The code

Positions travel as in the first example (`pos`). *Start voice* creates the audio after a click (browsers require it), the voice stream and `VoiceChat`. Each voice that arrives goes through a gain and a meter (Web Audio); every frame the gain is set from the distance.

<<< @/../examples/concepts/voice/main.ts

The panels, the accounts and the in-page hub come from `examples/concepts/kit.ts`, a stage for these examples that your game does not need. To run it on your computer: `npm ci && npm run build && node examples/browser/build.mjs`, then open `docs/public/demos/concepts/voice.html`.

## Try it yourself

- Change the circles: `NEAR = 20`, `FAR = 150`.
- Push-to-talk on a key: `voice.mute(false)` while Space is down.
- Only join the nearest players: `voice.join` the ones inside `FAR` and `voice.leave` the ones that walk away.

## In your game

Read [Voice](/recipes/voice): IP privacy through a TURN relay (`privacy: 'relay'`), and why to join the nearest few players, not a crowd (each voice you send is a stream you upload).
