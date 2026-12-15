// Mesh2Play — developed by Serot.Dev — MIT License
// One player of an open world in a real browser: joinWorld with no room, a place and a sight; it
// links over WebRTC only with the players near it. `?hub=` the hub, `?x=` where it starts.
import { joinWorld, own } from 'mesh2play';

type Walker = { x: number; y: number };
const walker = own<Walker, { to?: [number, number] }>({
  idle: {},
  spawn: () => ({ x: 0, y: 0 }),
  step: (w, i) => (i.to ? { x: i.to[0], y: i.to[1] } : w),
  position: (w) => w,
});

const q = new URLSearchParams(location.search);
const out = window as unknown as { state?: () => unknown; go?: (x: number, y: number) => void; create?: () => Promise<string>; join?: (code: string) => Promise<void>; error?: string };
try {
  // `?bridge=0`: like a phone, two neighbours on the game's mesh and nothing carried for others.
  // `?edge=`: the signalling through that edge hub, not the home hub.
  const world = await joinWorld({ hub: q.get('hub')!, game: { id: `open-${q.get('run')}`, version: '1' }, things: { walker }, sight: 100, ...(q.get('bridge') === '0' ? { bridge: false } : {}), ...(q.get('edge') ? { edges: [q.get('edge')!] } : {}) });
  out.go = (x, y) => world.move({ to: [x, y] });
  out.go(Number(q.get('x')), 0);
  // A big room (more than 16 seats) plays by areas too.
  out.create = async () => (await world.rooms.create({ type: 'royale', visibility: 'private' })).code;
  out.join = async (code) => void (await world.rooms.join(code));
  out.state = () => ({
    me: world.me,
    scene: world.scene,
    players: world.players,
    drawn: [...world.view('walker').keys()].filter((id) => id !== world.me),
    routes: world.net().links.map((l) => l.route),
  });
} catch (e) {
  out.error = String(e);
}
