// Mesh2Play — developed by Serot.Dev — MIT License
import { Negotiator, type RtcPeerConnectionCtor, type RtcSignal, type Signaler } from './webrtc';

/** Options for `VoiceChat`. */
export interface VoiceChatOptions {
  /** The same signaling as the game (e.g. `HubSignaler`); voice signals are kept apart (`ch: 'voice'`). */
  signaler: Signaler;
  /** This player's id (its key when using a hub). */
  me: string;
  /** Your microphone, e.g. `await navigator.mediaDevices.getUserMedia({ audio: true })`. */
  stream: MediaStream;
  iceServers?: RTCIceServer[];
  /** `'relay'`: voice through TURN only, no IP addresses exchanged (as for data, see `RtcPeer`). */
  privacy?: 'relay';
  /** Called with each player's audio: play it (an `<audio>` element, or Web Audio for 3D sound). */
  onStream?: (peer: string, stream: MediaStream) => void;
  /** Called when a player's voice connection ends. */
  onLeave?: (peer: string) => void;
  RTCPeerConnectionImpl?: RtcPeerConnectionCtor;
}

/**
 * Voice between players, straight from one to the other (WebRTC audio: no voice server to pay
 * for). Join the players you want to hear (the party, the room, the players around you), and
 * leave those who walk away. With many players around, join only the nearest few: each voice
 * is a stream you upload. To fade voices with distance, use {@link proximityVolume}.
 *
 * @example
 * ```ts
 * const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
 * const voice = new VoiceChat({ signaler, me, stream: mic, onStream: (p, s) => playAudio(p, s) });
 * voice.join(partyMembers);
 * voice.mute(true);                    // push-to-talk: unmute while the key is down
 * ```
 */
export class VoiceChat {
  private readonly peers = new Map<string, Negotiator>();
  private readonly off: () => void;
  private muted = false;
  private readonly offeredAt = new Map<string, number>();

  constructor(private readonly o: VoiceChatOptions) {
    // The side that answers says hello when it joins: the caller (re)sends its offer then, so it
    // does not matter who joins first.
    this.off = o.signaler.onMessage((m) => {
      const s = m as Partial<RtcSignal> | null;
      if (s?.t !== 'rtc' || s.ch !== 'voice' || typeof s.from !== 'string') return;
      const caller = this.o.me < s.from, n = this.peers.get(s.from);
      if (!n || !(caller ? s.hello === true : s.description?.type === 'offer')) return;
      // From another connection than the one this talks to: that player loaded its page again.
      const again = !!n.remoteSid && typeof s.sid === 'string' && s.sid !== n.remoteSid;
      if (!caller) {
        if (again) void this.reopen(s.from).onSignal(s as RtcSignal);
        return;
      }
      // At most one new offer per player every 2 s: a hello flood cannot keep us renegotiating.
      const now = Date.now();
      if (now - (this.offeredAt.get(s.from) ?? 0) < 2000) return;
      this.offeredAt.set(s.from, now);
      if (again) this.reopen(s.from);
      else void n.offer();
    });
  }

  /** Starts voice with these players. Only players who joined each other talk: nobody can force a call on you. */
  join(peers: Iterable<string>): void {
    for (const p of peers) {
      if (p === this.o.me || this.peers.has(p)) continue;
      this.open(p);
    }
  }

  /** Stops voice with a player. */
  leave(peer: string): void {
    const n = this.peers.get(peer);
    if (!n) return;
    this.peers.delete(peer);
    n.close();
    this.o.onLeave?.(peer);
  }

  /** Mutes or unmutes your microphone for everyone (push-to-talk). */
  mute(on: boolean): void {
    this.muted = on;
    for (const t of this.o.stream.getAudioTracks()) t.enabled = !on;
  }

  get isMuted(): boolean {
    return this.muted;
  }

  /** Players you have a voice connection with. */
  get connected(): string[] {
    return [...this.peers.keys()];
  }

  close(): void {
    for (const p of [...this.peers.keys()]) this.leave(p);
    this.off();
  }

  /** Another connection with a player this one is talking to. */
  private reopen(peer: string): Negotiator {
    this.peers.get(peer)?.close();
    return this.open(peer);
  }

  private open(peer: string): Negotiator {
    const n = new Negotiator({ signaler: this.o.signaler, remote: peer, iceServers: this.o.iceServers, privacy: this.o.privacy, RTCPeerConnectionImpl: this.o.RTCPeerConnectionImpl, ch: 'voice' });
    this.peers.set(peer, n);
    for (const t of this.o.stream.getTracks()) n.pc.addTrack(t, this.o.stream);
    n.pc.ontrack = (e) => {
      const s = e.streams[0];
      if (s) this.o.onStream?.(peer, s);
    };
    n.pc.onconnectionstatechange = () => {
      if (['failed', 'closed'].includes(n.pc.connectionState) && this.peers.get(peer) === n) this.leave(peer);
    };
    // The lower id calls, so two calls never cross; the other side says it is ready.
    if (this.o.me < peer) void n.offer();
    else n.hello();
    return n;
  }
}

/**
 * Volume for a voice at `distance` (any unit): full up to `near`, silent from `far`, fading
 * in between. Use it as the gain of that player's audio, every frame or so (smoothly, e.g. with
 * `gain.setTargetAtTime`, so it does not click).
 *
 * `curve` is how it fades:
 * - `'inverse'` (default): as sound does in the real world and in game engines, about 6 dB quieter
 *   each time the distance doubles, then down to silence at `far`. It drops quickly near you and
 *   slowly far away, which is what the ear expects.
 * - `'linear'`: a straight line from 1 to 0. Halfway it is still at 0.5, which the ear hears as
 *   only a little quieter, so most of the way sounds loud and the end drops suddenly.
 */
export function proximityVolume(
  distance: number,
  near = 5,
  far = 30,
  curve: 'inverse' | 'linear' = 'inverse',
): number {
  if (!(distance > near)) return 1;
  if (distance >= far) return 0;
  if (curve === 'linear') return 1 - (distance - near) / (far - near);
  // near/distance is the real-world fall-off (1 at `near`); shifted and scaled so it reaches 0 at `far`.
  const atFar = near / far;
  return (near / distance - atFar) / (1 - atFar);
}
