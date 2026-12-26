// Mesh2Play — developed by Serot.Dev — MIT License
// One player of an open world in a real browser: joinWorld with no room, a place and a sight; it
// links over WebRTC only with the players near it. `?hub=` the hub, `?x=` where it starts.
import { Mesh2Play, joinWorld, own, shared } from 'mesh2play';

type Walker = { x: number; y: number };
const walker = own<Walker, { to?: [number, number] }>({
  idle: {},
  spawn: () => ({ x: 0, y: 0 }),
  step: (w, i) => (i.to ? { x: i.to[0], y: i.to[1] } : w),
  position: (w) => w,
});

// A chest that gives a coin each time it is opened, whoever watches it from afar.
type Chest = { opened: number; by: string };
const chest = shared<Chest, null>({
  size: 2,
  spawn: () => ({ opened: 0, by: '' }),
  step: (c, acts) => (acts.length ? { opened: c.opened + 1, by: acts[0]!.by } : c),
  gives: (was, is) => (is.opened > was.opened ? [{ id: `coin-${is.opened}`, player: is.by, add: { gold: 1 } }] : []),
  fresh: () => true,
});

// The connections this page makes, to cut one of them as a network that fails would.
const made: RTCPeerConnection[] = [];
globalThis.RTCPeerConnection = class extends RTCPeerConnection {
  constructor(c?: RTCConfiguration) {
    super(c);
    made.push(this);
  }
};

const q = new URLSearchParams(location.search);
const out = window as unknown as { state?: () => unknown; go?: (x: number, y: number) => void; create?: () => Promise<string>; join?: (code: string) => Promise<void>; chest?: (open: boolean) => void; cut?: () => void; error?: string };
try {
  // `?bridge=0`: like a phone, two neighbours on the game's mesh and nothing carried for others.
  // `?edge=`: the signalling through that edge hub, not the home hub.
  // With an account: what a guest is given is not kept, and a guest watches nothing.
  const hub = await Mesh2Play.create({ hubUrl: q.get('hub')!, store: localStorage });
  await hub.register(`${crypto.randomUUID()}@test.dev`, 'a-good-password');
  const world = await joinWorld({ hub, game: { id: `open-${q.get('run')}`, version: '1' }, things: { walker, chest }, sight: 100, ...(q.get('bridge') === '0' ? { bridge: false } : {}), ...(q.get('edge') ? { edges: [q.get('edge')!] } : {}) });
  out.go = (x, y) => world.move({ to: [x, y] });
  out.go(Number(q.get('x')), 0);
  // A big room (more than 16 seats) plays by areas too.
  out.create = async () => (await world.rooms.create({ type: 'royale', visibility: 'private' })).code;
  out.join = async (code) => void (await world.rooms.join(code));
  let box: ReturnType<typeof world.shared<Chest, null>> | undefined;
  out.chest = (open) => {
    box ??= world.shared<Chest, null>('chest:hill');
    if (open) box.act('open', null);
  };
  out.cut = () => {
    const c = made.filter((x) => x.connectionState === 'connected').pop();
    if (!c) return;
    Object.defineProperty(c, 'connectionState', { value: 'disconnected' });
    c.dispatchEvent(new Event('connectionstatechange'));
  };
  out.state = () => ({
    me: world.me,
    scene: world.scene,
    players: world.players,
    drawn: [...world.view('walker').keys()].filter((id) => id !== world.me),
    made: made.length,
    news: world.published.news.map((n) => n.title),
    routes: world.net().links.map((l) => l.route),
  });
} catch (e) {
  out.error = String(e);
}
