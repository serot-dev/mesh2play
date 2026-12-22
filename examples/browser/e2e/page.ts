// Mesh2Play — developed by Serot.Dev — MIT License
// One player in a real browser: SDK login, hub signalling, a WebRTC data channel to the other player.
import { Mesh2Play } from '@mesh2play/sdk';
import { HubSignaler, PeerLinks } from '@mesh2play/mesh';

const q = new URLSearchParams(location.search);
const out = (k: string, v: unknown) => ((window as unknown as Record<string, unknown>)[k] = v);
(async () => {
  const game = await Mesh2Play.create({ hubUrl: q.get('hub')!, store: localStorage });
  await game.register(`${q.get('me')}-${q.get('run')}@e2e.dev`, 'a-good-password-123');
  out('account', game.account!.id);
  const me = game.account!.keys[0]!;
  const signaler = new HubSignaler({ hub: game.hub!, room: `e2e-${q.get('run')}`, peer: me, fastPoll: 200 });
  // relay=turn:host:port — privacy: 'relay' through that TURN server (user m2p, password secret): no
  // address of either player is ever offered, so the link can only open through the relay.
  const turn = q.get('relay');
  const links = new PeerLinks({ signaler, me, ...(turn ? { rtc: { privacy: 'relay' as const, iceServers: [{ urls: turn, username: 'm2p', credential: 'secret' }] } } : {}) });
  const got: unknown[] = [];
  // A timeline for when this test fails: when each link changed, whether the hello went out, and
  // when the first messages came in. Without it a lost hello cannot be told from one never sent.
  const t0 = performance.now();
  const trace: [number, string][] = [];
  const at = (what: string) => trace.length < 40 && trace.push([Math.round(performance.now() - t0), what]);
  // A message bigger than one WebRTC message takes (Chrome: 256 KiB) goes in pieces: its length when it came whole.
  let big = 0;
  links.onMessage((_from, msg) => {
    const b = (msg as { big?: string }).big;
    if (typeof b === 'string') return void (big = Math.max(big, b.length));
    if (got.length < 3 || (msg as { hello?: string }).hello) at(`recv ${JSON.stringify(msg).slice(0, 40)}`);
    got.push(msg);
  });
  links.onStatus((p, s) => {
    at(`status ${p.slice(0, 6)} ${s}`);
    if (s === 'open') {
      at(`hello sent: ${links.send(p, { hello: q.get('me'), reliable: true })}`);
      links.send(p, { big: 'x'.repeat(400_000) });
    }
  });
  let n = 0;
  setInterval(() => links.broadcast({ n: n++ }), 200); // game traffic: player to player, never through the hub
  const connect = async () => links.connectAll(await signaler.start().catch(() => [] as string[]));
  await connect();
  const t = setInterval(() => void connect(), 1500); // the second player arrives later
  // The kind of address the open link really uses (relay when it goes through TURN).
  let via = '';
  setInterval(async () => {
    const ch = [...(links as unknown as { links: Map<string, { pc?: RTCPeerConnection }> }).links.values()][0];
    const stats = await ch?.pc?.getStats();
    stats?.forEach((r) => {
      if (r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded') via = (stats.get(r.localCandidateId) as { candidateType?: string })?.candidateType ?? via;
    });
  }, 300);
  out('state', () => ({ open: links.open.length, got: got.filter((m) => (m as { hello?: string }).hello), ticks: got.length, via, big, trace }));
  out('stop', () => { clearInterval(t); links.close(); signaler.stop(); });
})().catch((e) => out('error', String(e)));
