// Mesh2Play — developed by Serot.Dev — MIT License
// One player of a room, in a real browser, in a game with an anchor. `?hub=` the hub, `?room=` the
// code of a room to join (none: it makes one), `?udp=0` a network that blocks UDP.
import { Mesh2Play, joinWorld, own } from 'mesh2play';

const dot = own<{ x: number }, number>({ idle: 0, spawn: () => ({ x: 0 }), step: (d, dx) => ({ x: d.x + dx }) });
const q = new URLSearchParams(location.search), out = window as unknown as { state?: () => unknown; error?: string };
// Only through a TURN server, and there is none: WebRTC finds no way out, as on a network that blocks UDP.
if (q.get('udp') === '0')
  globalThis.RTCPeerConnection = class extends RTCPeerConnection {
    constructor(c?: RTCConfiguration) {
      super({ ...c, iceTransportPolicy: 'relay' });
    }
  };
try {
  const hub = await Mesh2Play.create({ hubUrl: q.get('hub')!, store: localStorage });
  await hub.register(`${crypto.randomUUID()}@test.dev`, 'a-good-password');
  const world = await joinWorld({ hub, game: { id: `anchor-${q.get('run')}`, version: '1' }, things: { dot }, room: q.get('room') ? { join: q.get('room')! } : { create: { type: 'default' } } });
  world.move(1);
  out.state = () => {
    const net = world.net();
    return { me: world.me, code: world.room?.code, anchor: net.anchor?.region, route: net.links[0]?.route, other: [...world.view<{ x: number }>('dot').values()].find((v) => v.owner !== world.me)?.state.x ?? 0 };
  };
} catch (e) {
  out.error = String(e);
}
