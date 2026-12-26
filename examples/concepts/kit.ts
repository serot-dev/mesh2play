// Mesh2Play — developed by Serot.Dev — MIT License
//
// The playground every concept example runs in. It is NOT part of the library and you do not need it
// in your game: it only sets the stage so each example can show one idea in a few lines.
//
// - By default the page holds two players side by side (Ana and Ben). Each one is a complete client
//   (its own account, device key and connections) and they talk over real WebRTC, through a hub that
//   runs inside this page. Nothing to install, nothing online.
// - With `?hub=https://your-hub` the page is ONE player connected to that hub: open the same link on
//   two devices to play between them. `&room=name` picks the room (the link shares it).
import { Mesh2Play, MemoryStore } from '@mesh2play/sdk';
import { createHub, type HubOptions } from '@mesh2play/hub/server';
import { HubSignaler, PeerLinks } from '@mesh2play/mesh';

/** One player of the playground: everything a concept example needs, already logged in. */
export interface Player {
  /** Display name: Ana, Ben… */
  name: string;
  /** This player's colour on every screen. */
  color: string;
  /** The SDK, logged in to the hub (a fresh account per visit). */
  game: Mesh2Play;
  /** This player's id in the room: its device public key. */
  me: string;
  /** The room both players join. */
  room: string;
  /** This player's panel: draw your game in it. */
  view: HTMLElement;
  /** Writes a line in this player's log, under its panel. */
  log: (text: string) => void;
  /** Picks the English or Spanish text, following the page language. */
  t: (en: string, es: string) => string;
  /**
   * Joins a room (the page's room by default) and connects directly to everyone in it: the 3 steps
   * of the first example ("Move a player and see it on another screen"), so the other examples can
   * skip them. Joining another room leaves the previous one.
   */
  join: (room?: string) => Promise<PeerLinks>;
  /** Leaves the room joined last (closes its connections). */
  leave: () => void;
  /** The signaling of the room joined last (voice can share it: its signals are kept apart). */
  signaler: () => HubSignaler | null;
  /**
   * Cuts or restores this player's connection to the hub, like turning the Wi-Fi off (requests
   * fail as with no network; the direct connections between players are not touched).
   */
  online: (on: boolean) => void;
  /** The hub as this player reaches it (follows `online`): to create another `Mesh2Play`. */
  hubAccess: { url: string; fetch: typeof fetch | undefined };
  /** Shows a status line under this player's panel (counters, state…). */
  info: (text: string) => void;
  /** Replaces the short status at the top right of the panel ("in the hub", "connected to 1"…). */
  status: (text: string) => void;
  /** Name and colour of another player in the room (known once `join` has connected to it). */
  who: (id: string) => { name: string; color: string };
}

const q = new URLSearchParams(location.search);
const es = q.get('lang') === 'es' || (!q.has('lang') && navigator.language.startsWith('es'));
export const t = (en: string, of: string): string => (es ? of : en);
const COLORS = ['#5ed6f0', '#f0a35e', '#9be07a', '#d98cf0'];
const NAMES = ['Ana', 'Ben', 'Cai', 'Dan'];

/** A hub inside this page, reached through `fetch`: the same code and API as a real hub. */
function pageHub(extra: Partial<HubOptions> = {}): { url: string; fetch: typeof fetch } {
  const hub = createHub({
    secret: crypto.randomUUID() + crypto.randomUUID(),
    bcryptCost: 4,
    ratePerMinute: 1e6,
    ...extra,
  });
  const url = 'https://hub.in-this-page';
  return {
    url,
    fetch: (input, init) => hub.fetch(input instanceof Request ? input : new Request(input, init)),
  };
}

/** Builds the page (one panel per player) and calls `play` once per player. */
export function playground(
  play: (p: Player) => void | Promise<void>,
  /**
   * `sameAccount`: the panels are two devices of ONE player (Ana's phone and Ana's computer).
   * `hub`: options for the in-page hub (an example that needs a setting a real game would choose).
   */
  o: { players?: number; sameAccount?: boolean; hub?: Partial<HubOptions> } = {},
): void {
  const remote = q.get('hub');
  const room = q.get('room') ?? `room-${crypto.randomUUID().slice(0, 8)}`;
  const hub = remote ? { url: remote, fetch: undefined } : pageHub(o.hub);
  const count = remote ? 1 : (o.players ?? 2);
  const grid = document.getElementById('players')!;
  grid.style.setProperty('--n', String(Math.min(count, 2))); // two columns at most: 4 players are 2 rows
  // The note under the panels says what they are: one player, two devices of one player, or N players.
  const note = document.getElementById('note');
  if (note && !remote) {
    note.textContent =
      count === 1
        ? t(
            'This player is a complete client, with its own account and keys, talking to a hub that runs inside the page itself.',
            'Este jugador es un cliente completo, con su cuenta y sus claves, que habla con un hub que funciona dentro de la propia página.',
          )
        : o.sameAccount
          ? t(
              'The two panels are two devices of the same player (one account, two device keys), connected over real WebRTC through a hub that runs inside the page itself.',
              'Los dos paneles son dos dispositivos del mismo jugador (una cuenta, dos claves de dispositivo), conectados por WebRTC real a través de un hub que funciona dentro de la propia página.',
            )
          : t(
              `The ${count} players are on this page: each one is a complete client, with its own account and keys, and they connect over real WebRTC through a hub that runs inside the page itself.`,
              `Los ${count} jugadores están en esta página: cada uno es un cliente completo, con su cuenta y sus claves, y se conectan por WebRTC real a través de un hub que funciona dentro de la propia página.`,
            );
  }
  if (remote) showInvite(room);
  // With sameAccount the first panel creates the account and the others log in to it.
  const shared = { email: `ana-${crypto.randomUUID()}@demo.mesh2play.dev`, password: crypto.randomUUID() };
  let created: Promise<void> | null = null;

  for (let i = 0; i < count; i++) {
    const n = remote ? Math.floor(Math.random() * NAMES.length) : i;
    const panel = document.createElement('section');
    panel.className = 'player';
    panel.innerHTML = `<header><span class="dot"></span><b></b><small></small></header><div class="view"></div><div class="info"></div><pre class="log"></pre>`;
    grid.appendChild(panel);
    const [dot, nameEl, stateEl] = [
      panel.querySelector('.dot') as HTMLElement,
      panel.querySelector('b')!,
      panel.querySelector('small')!,
    ];
    const logEl = panel.querySelector('.log')!;
    const name = o.sameAccount
      ? `Ana · ${[t('phone', 'móvil'), t('computer', 'ordenador'), 'tablet'][i] ?? i}`
      : NAMES[n]!;
    const infoEl = panel.querySelector('.info')!;
    dot.style.background = COLORS[n]!;
    nameEl.textContent = name;
    stateEl.textContent = t('connecting…', 'conectando…');
    const log = (text: string) => {
      logEl.textContent = `${text}\n${logEl.textContent}`.split('\n').slice(0, 40).join('\n');
    };

    // This player's way to the hub, which `online(false)` cuts like a network that is down.
    let connected = true;
    const real = hub.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
    const playerFetch: typeof fetch = (input, init) =>
      connected ? real(input, init) : Promise.reject(new TypeError('Failed to fetch (offline)'));

    void (async () => {
      // Each player keeps its own storage (MemoryStore), so the two panels are two separate clients.
      const game = await Mesh2Play.create({
        hubUrl: hub.url,
        fetch: playerFetch,
        store: remote ? localStorage : new MemoryStore(),
      });
      if (o.sameAccount && !remote) {
        if (i === 0) await (created = game.register(shared.email, shared.password).then(() => undefined));
        else {
          while (!created) await new Promise((r) => setTimeout(r, 50));
          await created;
          await game.login(shared.email, shared.password);
        }
      } else if (!game.account)
        await game.register(
          `${name.toLowerCase()}-${crypto.randomUUID()}@demo.mesh2play.dev`,
          crypto.randomUUID(),
        );
      const me = (await game.deviceKey()).publicKey;
      stateEl.textContent = t('in the hub', 'en el hub');
      // Players introduce themselves (name and colour) when a link opens, so every screen can label them.
      const names = new Map<string, { name: string; color: string }>();
      const who = (id: string) => names.get(id) ?? { name: id.slice(0, 6), color: '#aaa' };
      let current: { signaler: HubSignaler; links: PeerLinks; timer: ReturnType<typeof setInterval> } | null =
        null;
      const leave = () => {
        if (!current) return;
        clearInterval(current.timer);
        current.links.close();
        current.signaler.stop();
        current = null;
        stateEl.textContent = t('in the hub', 'en el hub');
      };
      const join = async (where = room) => {
        leave();
        const signaler = new HubSignaler({ hub: game.hub!, room: where, peer: me, fastPoll: 300 });
        const links = new PeerLinks({ signaler, me });
        links.connectAll(await signaler.start());
        // The other player may arrive later: look for newcomers every couple of seconds.
        const timer = setInterval(
          () =>
            void signaler.start().then(
              (peers) => links.connectAll(peers),
              () => {},
            ),
          2000,
        );
        current = { signaler, links, timer };
        links.onStatus((peer, status) => {
          if (status === 'open') links.send(peer, { t: 'hello', name, color: COLORS[n]! });
          stateEl.textContent = `${t('connected to', 'conectado con')} ${links.open.length}`;
        });
        links.onMessage((from, m) => {
          const h = m as { t?: string; name?: unknown; color?: unknown };
          if (h?.t === 'hello' && typeof h.name === 'string' && typeof h.color === 'string')
            names.set(from, { name: h.name.slice(0, 16), color: h.color.slice(0, 16) });
        });
        return links;
      };
      await play({
        name,
        color: COLORS[n]!,
        game,
        me,
        room,
        view: panel.querySelector('.view') as HTMLElement,
        log,
        info: (text) => (infoEl.textContent = text),
        status: (text) => (stateEl.textContent = text),
        t,
        join,
        leave,
        signaler: () => current?.signaler ?? null,
        online: (on) => (connected = on),
        hubAccess: { url: hub.url, fetch: playerFetch },
        who,
      });
    })().catch((e: unknown) => {
      stateEl.textContent = t('error', 'error');
      log(String(e));
    });
  }
}

function showInvite(room: string): void {
  const link = new URL(location.href);
  link.searchParams.set('room', room);
  history.replaceState(null, '', link);
  const el = document.getElementById('invite');
  if (!el) return;
  el.hidden = false;
  el.querySelector('code')!.textContent = link.href;
  el.querySelector('button')!.addEventListener('click', () => void navigator.clipboard.writeText(link.href));
}
