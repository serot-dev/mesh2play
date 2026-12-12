// Mesh2Play — developed by Serot.Dev — MIT License
// Voice between two real browsers: fake microphones, the hub for signalling, VoiceChat for the call.
import { HubClient } from '@mesh2play/hub';
import { VoiceChat } from '@mesh2play/net';
import { HubSignaler } from '@mesh2play/mesh';
import { generateKeyPair } from '@mesh2play/trust';

const q = new URLSearchParams(location.search);
const out = (k: string, v: unknown) => ((window as unknown as Record<string, unknown>)[k] = v);
(async () => {
  const hub = new HubClient({ url: q.get('hub')! });
  await hub.register(`${q.get('me')}-v-${q.get('run')}@e2e.dev`, 'a-good-password-123');
  const k = generateKeyPair();
  await hub.registerKey(k.secretKey, k.publicKey);
  const signaler = new HubSignaler({ hub, room: `voice-${q.get('run')}`, peer: k.publicKey, fastPoll: 200 });
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const heard: string[] = [];
  const voice = new VoiceChat({ signaler, me: k.publicKey, stream, onStream: (peer, s) => heard.push(`${peer.slice(0, 6)}:${s.getAudioTracks().length}`) });
  const join = async () => voice.join(await signaler.start());
  await join();
  const t = setInterval(() => void join(), 1500);
  out('state', () => ({ heard, connected: voice.connected.length }));
  out('stop', () => { clearInterval(t); voice.close(); signaler.stop(); });
})().catch((e) => out('error', String(e)));
