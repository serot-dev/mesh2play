---
description: "Voice with Mesh2Play, straight between people with no voice server: by distance, by room, and what to do when it cuts out."
---
# Voice

Voice between players goes straight from one to the other (WebRTC audio), so there is no voice server to pay for. It uses the same signaling as the game.

Browsers give the microphone only to pages served over HTTPS (or from `localhost`): on plain HTTP `navigator.mediaDevices` does not exist. The rest of Mesh2Play works there too (tested in Chrome on a plain-HTTP origin), voice does not. Tested between two real Chrome pages with `npm run e2e:browser`.

```ts
import { VoiceChat, proximityVolume } from '@mesh2play/weave';

const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
const voice = new VoiceChat({
  signaler, me, stream: mic,
  onStream: (peer, stream) => playVoice(peer, stream), // an <audio> element, or Web Audio for 3D sound
  onLeave: (peer) => stopVoice(peer),
});
voice.join(party.members);           // the party, the room, or the players around you
voice.mute(true);                    // push-to-talk: mute(false) while the key is down
voice.leave(playerWhoWalkedAway);

// Full up to 5, silent from 30, fading as real sound does in between. Glide, do not jump (clicks).
gainOf(peer).setTargetAtTime(proximityVolume(distanceTo(peer), 5, 30), audio.currentTime, 0.05);
```

- **Only players who joined each other talk.** A call from someone you did not `join` is ignored, so nobody can force their voice on you.
- **No crossed calls.** The player with the lower id calls; the other says it is ready when it joins, so it does not matter who joins first.
- **IP privacy:** `privacy: 'relay'` sends voice through a TURN relay only, as for data (see [Security](/guide/security#players-ip-addresses-at-no-cost)).
- **Upload is the limit.** Each voice you send is a stream you upload (about 30–50 kbit/s with Opus): join the nearest few players, not a whole crowd. For a raid of 40, give the leaders the voice channel, or use a voice service.

<Drawing name="voice" />

## Sound in 3D

Mesh2Play carries the voice and gives the volume for a distance (`proximityVolume`). Where the voice sounds from is your engine's job, as for any other sound in the game: in Unity an `AudioSource` with spatial blend, in Godot an `AudioStreamPlayer3D`, in the browser a Web Audio `PannerNode` with `panningModel: 'HRTF'` (left, right, in front, behind, best with headphones). Set its own fading off (`rolloffFactor: 0`) when the volume comes from `proximityVolume`. The [voice example](/examples/concepts/voice) does exactly this.

## If the voice cuts out

1. **Measure first.** Open `chrome://webrtc-internals` during a call and look at the incoming audio: `packetsLost` and `concealedSamples` (pieces the browser had to fill in). Near zero means the network is fine and the cuts come from the microphone's processing.
2. **The microphone's filters.** Browsers switch on echo cancellation, noise suppression and automatic gain by default. They help with speakers and noisy rooms, but noise suppression can cut soft syllables and the start of words, and automatic gain can pump. Let the player switch them off in your settings:
   ```ts
   const mic = await navigator.mediaDevices.getUserMedia({
     audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false },
   });
   ```
   Keep echo cancellation on unless the player wears headphones: without it, a player on speakers sends everyone's voices back.
3. **Testing on one computer.** Two players on one machine share the microphone and the speakers: wear headphones, or better, test with two devices.

## Try it

<Demo src="/demos/concepts/voice.html" title="Voice by distance" code="examples/concepts/voice/main.ts" />

## If something fails, and what next

- `navigator.mediaDevices` is `undefined`: the page is not on HTTPS.
- Next: [chat](/guide/chat), [a virtual room](/guide/virtual-room).
