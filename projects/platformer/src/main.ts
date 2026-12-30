// Mesh2Play — developed by Serot.Dev — MIT License
// Platform Race. One player per screen, like any online game, following the screen map: the title,
// signing up or in (remembered), the main menu, then a quick race, the public rooms, a private room
// (with a code and an invite link) or the time trial; the profile and the settings. The hub is the one
// on this same address (`npm run hub` behind `npm run dev`) or the one named with `?hub=`. Without a
// hub the time trial still works.
//
// `?test=N` is a hidden page for the tests: N players side by side, each a complete client with its
// own account, talking over real WebRTC through a hub that runs inside the page.
import type { Room, Waiting, World } from 'mesh2play';
import { BODY_IDS } from './rules/bodies';
import { MAX_PLAYERS, type Loadout } from './rules/room';
import { Account, explain, type HubAccess } from './app/account';
import { Backdrop } from './app/backdrop';
import {
  accountScreen,
  guestScreen,
  loginScreen,
  menuScreen,
  nameScreen,
  privateScreen,
  publicScreen,
  profileScreen,
  registerScreen,
  titleScreen,
  upgradeScreen,
} from './app/screens';
import { toast } from './app/ui';
import { installCorner, openSettings } from './app/settings';
import { bodyName, selectScreen } from './app/select';
import { GAME, ROOM_TYPE, findHub, isCode, openWorld, pageHub } from './app/net';
import { RoomView } from './app/room';
import type { RaceHolder } from './app/online-race';
import { TrialView } from './app/trial';
import { addStyles } from './app/style';
import { t } from './app/i18n';
import { audio } from './app/audio';
import { rankingScreen } from './app/ranking';
import { shopScreen } from './app/shop';
import { FREE_PALETTES, newMedals, wearable } from './rules/skins';
import { medalName } from './app/shop';
import type { BodyId } from './rules/bodies';

/** Anything drawn every animation frame (a room, a time trial, the backdrop). */
interface Live {
  frame(now: number): void;
  tickClock?(): void;
}
const live = new Set<Live>();
const loop = (now: number) => {
  for (const v of live) v.frame(now);
  requestAnimationFrame(loop);
};
setInterval(() => live.forEach((v) => v.tickClock?.()), 1000);

const q = new URLSearchParams(location.search);
const touch = q.get('touch') === '1' || matchMedia('(pointer: coarse)').matches;

addStyles();
document.documentElement.lang = t('en', 'es');
document.title = t('Platform Race · Mesh2Play', 'Carrera de plataformas · Mesh2Play');
requestAnimationFrame(loop);

/** Removes the invite from the address once used, so reloading the page does not join it again. */
function forgetRoom(): void {
  const url = new URL(location.href);
  url.searchParams.delete('room');
  url.searchParams.delete('join');
  history.replaceState(null, '', url);
}

/** How to get into a room. */
type Way = { quick: true } | { back: true } | { join: string } | { create: 'public' | 'private' };

/** The normal game: one player on this device. */
async function play(): Promise<void> {
  document.body.innerHTML = `<main class="game"><canvas class="backdrop" width="800" height="450"></canvas><div id="app"></div></main>`;
  const game = document.querySelector<HTMLElement>('.game')!;
  const app = document.getElementById('app')!;
  live.add(new Backdrop(game.querySelector('canvas')!));
  const playing = (on: boolean) => game.classList.toggle('playing', on);
  // The settings, always one tap away: before signing in, in the menus, in a room and in a race.
  installCorner(game, { inGame: () => game.classList.contains('playing') });
  // Music from the first touch on: the menus' own, each circuit's in its races.
  audio.install();
  audio.music('menu');

  app.innerHTML = `<div class="screen clear"><div class="spinner"></div></div>`;
  const hub = await findHub();
  let account: Account | null = null;
  if (hub) {
    try {
      account = await Account.open(hub, true);
    } catch {
      account = null;
    }
  }
  // An invite link (`?join=<token>`, signed by the hub) or a room code (`?room=<code>`).
  const code = q.get('room')?.toUpperCase() ?? '';
  let invited = q.get('join') ?? (isCode(code) ? code : null);
  /** This player's world (rooms and races), made once signed in; a new one after signing in as someone else. */
  const holder: RaceHolder = { setup: null };
  let world: { account: string; world: Promise<World> } | null = null;
  const theWorld = (): Promise<World> => {
    const id = account!.game.account!.id;
    if (world?.account !== id) {
      void world?.world.then((w) => w.leave()).catch(() => {});
      world = { account: id, world: openWorld(account!.game, holder) };
      world.world.catch(() => (world = null)); // try again next time
    }
    return world.world;
  };
  /** Playing without an account on a hub that has no guests: only what needs no hub (the time trial). */
  let offlineGuest = false;
  /** The runner and colour last chosen: the profile's, or this device's when offline. */
  let look: Loadout = account
    ? { body: account.profile.body, palette: account.profile.palette }
    : { body: BODY_IDS[0], palette: 0 };
  /** The colours this player has for a body: what its profile owns and earned, or the free ones. */
  const palettes = (b: BodyId): number[] =>
    account?.signedIn ? wearable(account.profile, b) : Array.from({ length: FREE_PALETTES }, (_, i) => i);
  const keepLook = (l: Loadout) => {
    look = l;
    if (account?.signedIn) void account.update((p) => ({ ...p, ...l })).catch(() => {});
  };

  const title = () => {
    playing(false);
    // Signed out: nothing of that player stays connected.
    if (world && world.account !== account?.game.account?.id) {
      void world.world.then((w) => w.leave()).catch(() => {});
      world = null;
    }
    titleScreen(app, () => (account && !account.signedIn ? choose() : afterSignIn()));
  };

  /** How to play: sign in, create an account, or play as a guest. */
  const choose = (): void =>
    accountScreen(app, account!, {
      login: () => login(),
      register: () => register(),
      guest: () => guestPlay(),
      google: () => afterSignIn(),
      back: title,
    });
  const guestPlay = (): void =>
    guestScreen(app, account!, {
      done: (note) => afterSignIn(note),
      offline: () => {
        offlineGuest = true;
        menu();
      },
      register: () => register(),
      back: choose,
    });
  /** A guest adds an email and a password, or Google; back to where it came from. */
  const upgrade = (back: () => void): void =>
    upgradeScreen(app, account!, {
      done: () => {
        menu();
        toast(
          app.firstElementChild as HTMLElement,
          t('Progress saved. Welcome!', 'Progreso guardado. ¡Bienvenido!'),
        );
      },
      back,
      signOut: () => void account!.logout().then(title),
    });
  const login = (): void =>
    loginScreen(app, account!, { done: () => afterSignIn(), register: () => register(), back: choose });
  const register = (): void =>
    registerScreen(app, account!, { done: (note) => afterSignIn(note), login: () => login(), back: choose });

  /** Signed in (or remembered): into the room of the invite link, if there is one, else the menu. */
  const afterSignIn = (note?: string): void =>
    invited && account?.signedIn ? afterInvite(note) : menu(note);

  /** The main menu, through the runner name when the account has none yet. */
  const menu = (note?: string): void => {
    playing(false);
    audio.music('menu');
    if (account && !account.signedIn && !offlineGuest) return choose();
    if (account?.signedIn && !account.runnerName) return nameScreen(app, account, () => menu(), note);
    const online = account?.signedIn ? account : null;
    if (online) {
      look = { body: online.profile.body, palette: online.profile.palette };
      menuScreen(
        app,
        { name: online.runnerName!, account: online },
        {
          quick: () => quick(),
          public: () =>
            publicScreen(
              app,
              {
                list: async () => (await (await theWorld()).rooms.list({ type: ROOM_TYPE })).map((r) => ({ room: r.code, players: r.players })),
                join: (room) => void enter({ join: room }),
                create: () => void enter({ create: 'public' }),
                back: menu,
              },
              MAX_PLAYERS,
            ),
          private: () =>
            privateScreen(app, {
              create: () => void enter({ create: 'private' }),
              join: (code) => void enter({ join: code }),
              back: menu,
            }),
          trial: () => trial(),
          ranking: () => rankingScreen(app, online, menu, () => upgrade(menu)),
          shop: () => shopScreen(app, online, menu),
          profile: () => profileScreen(app, online, menu, () => upgrade(menu), title),
          settings: () => openSettings(game),
        },
        online.guest
          ? { label: t('Save your progress', 'Guardar tu progreso'), run: () => upgrade(menu) }
          : { label: t('Sign out', 'Salir de la cuenta'), run: () => void online.logout().then(title) },
      );
      return;
    }
    // No hub (or a hub without guests, playing as a guest): the time trial, which needs no hub.
    menuScreen(
      app,
      { name: account ? t('Guest', 'Invitado') : t('Offline', 'Sin conexión'), account: null },
      { trial: () => trial(), settings: () => openSettings(game) },
      account
        ? {
            label: t(
              'Sign in or create an account to race online',
              'Inicia sesión o crea una cuenta para correr en línea',
            ),
            run: () => {
              offlineGuest = false;
              choose();
            },
          }
        : { label: t('Back to the title', 'Volver al título'), run: title },
    );
    if (!account) {
      const hint = document.createElement('p');
      hint.className = 'hint';
      hint.textContent = t(
        'No hub found: only the time trial. To race online, start the hub next to the game (npm run hub, then npm run dev) or open the game with ?hub=<address>.',
        'No hay hub: solo la contrarreloj. Para correr en línea, arranca el hub junto al juego (npm run hub y después npm run dev) o abre el juego con ?hub=<dirección>.',
      );
      app.firstElementChild!.appendChild(hint);
    }
  };

  /** Signed in with an invite link: straight into that room. */
  const afterInvite = (note?: string): void => {
    if (!account?.runnerName) return nameScreen(app, account!, () => afterInvite(), note);
    if (!invited) return menu();
    const room = invited;
    invited = null;
    forgetRoom();
    void enter({ join: room });
  };

  /** Quick race: choose the runner, then into the fullest public room with a place, ready. */
  const quick = (): void =>
    selectScreen(app, {
      look,
      palettes,
      confirm: t('Find a room', 'Buscar sala'),
      back: () => menu(),
      done: (l) => {
        keepLook(l);
        void enter({ quick: true }, true);
      },
    });

  /**
   * Into a room (a quick race, a code or link, or a new one); back to the menu on leaving. A full room
   * gives a place in its queue: the room opens by itself when a place frees. `chosen`: the runner is
   * already chosen (quick race).
   */
  const enter = async (way: Way, chosen = false): Promise<void> => {
    const wait = (text: string) =>
      (app.innerHTML = `<div class="screen"><div class="spinner"></div><p class="hint">${text}</p></div>`);
    wait('quick' in way ? t('Looking for a room…', 'Buscando sala…') : 'back' in way ? t('Back to your room…', 'Volviendo a tu sala…') : t('Joining the room…', 'Entrando en la sala…'));
    try {
      const w = await theWorld();
      // The room becomes the world's room (world.room) as soon as this player has its seat.
      if ('back' in way) {
        if (!(await w.rooms.resume())) return title(); // gone, full, or open in another tab
      } else if ('quick' in way) await w.rooms.quick({ type: ROOM_TYPE });
      else if ('create' in way) await w.rooms.create({ type: ROOM_TYPE, visibility: way.create });
      else {
        const r = await w.rooms.join(way.join);
        if ('ready' in r) await queue(r);
      }
      const view = new RoomView({
        world: w,
        holder,
        name: account!.runnerName!,
        guest: account!.guest,
        look,
        chosen,
        pad: 'any',
        touch,
        onLook: keepLook,
        palettes,
        shop: (host, back) =>
          shopScreen(host, account!, () =>
            back({ body: account!.profile.body, palette: account!.profile.palette }),
          ),
        podium: () => account?.profile.podium ?? {},
        onRace: async (r) => {
          // Medal colours this race unlocked: one line each (several can come at once).
          const before = account!.profile;
          await account!.recordRace(r).catch(() => {});
          return newMedals(before, account!.profile).map(({ body, medal }) =>
            t(
              `New colour unlocked: ${medalName(medal)} for the ${bodyName(body).toLowerCase()} runner!`,
              `¡Nuevo color desbloqueado: ${medalName(medal)} para el corredor ${bodyName(body).toLowerCase()}!`,
            ),
          );
        },
        onLeave: (note) => {
          live.delete(view);
          menu();
          if (note) toast(app.firstElementChild as HTMLElement, note);
        },
      });
      playing(true);
      app.replaceChildren(view.el);
      live.add(view);
    } catch (e) {
      if (e instanceof Error && e.message === 'left the queue') return menu();
      app.innerHTML = `<div class="screen"><p class="error">${explain(e)}</p></div>`;
      setTimeout(menu, 2500);
    }
  };

  /** A full room: this player's place in its queue, until a place frees (or it gives up). */
  const queue = (w: Waiting): Promise<Room> =>
    new Promise((resolve, reject) => {
      const show = (n: number) => {
        app.innerHTML = `<div class="screen"><div class="spinner"></div>
          <p class="hint">${t(`The room is full. You are number ${n} in the queue: you go in when a place frees.`, `La sala está llena. Eres el número ${n} de la cola: entras cuando quede un sitio.`)}</p>
          <div class="row center"><button data-cancel>${t('Leave the queue', 'Salir de la cola')}</button></div></div>`;
        app.querySelector<HTMLButtonElement>('[data-cancel]')!.onclick = () => {
          w.cancel();
          reject(new Error('left the queue'));
        };
      };
      show(w.position);
      w.on('change', show);
      w.ready.then(resolve, reject);
    });

  const trial = (): void => {
    const view = new TrialView({
      name: account?.runnerName ?? t('You', 'Tú'),
      look,
      touch,
      onLook: keepLook,
      palettes,
      podium: () => (account?.signedIn ? account.profile.podium : {}),
      onLeave: () => {
        live.delete(view);
        menu();
      },
    });
    playing(true);
    app.replaceChildren(view.el);
    live.add(view);
  };

  // The page was closed or reloaded in a room: straight back into it, and into its race if it goes on.
  if (account?.signedIn && account.runnerName && !invited && (await account.game.lastRoom(GAME.id))) await enter({ back: true }, true);
  else title();
}

/** The hidden test page: N players side by side on a hub inside the page, each with its own account. */
async function testPage(count: number): Promise<void> {
  document.body.className = 'tests';
  audio.enabled = false; // several players side by side: no sound
  document.body.innerHTML = `<main id="players" style="--n:${Math.min(count, 2)}"></main>`;
  const app = document.getElementById('players')!;
  const hub: HubAccess = await pageHub();
  let code = '';
  const names = ['Ana', 'Ben', 'Cai', 'Dan', 'Eva', 'Fer', 'Gal', 'Hugo'];
  const track = q.get('track') ?? undefined;
  for (let i = 0; i < count; i++) {
    const account = await Account.open(hub, false);
    await account.register(
      `${names[i]!.toLowerCase()}-${crypto.randomUUID()}@test.invalid`,
      crypto.randomUUID(),
      names[i]!,
    );
    // Each player its own world, on real WebRTC inside the page; the lag slider delays what it receives.
    const holder: RaceHolder = { setup: null };
    const lag = { ms: 0 };
    const world = await openWorld(account.game, holder, { bridge: false, lag });
    if (!code) code = (await world.rooms.create({ type: ROOM_TYPE, visibility: 'private' })).code;
    else await world.rooms.join(code);
    const view: RoomView = new RoomView({
      world,
      holder,
      lag,
      name: names[i]!,
      guest: false,
      look: { body: BODY_IDS[i % BODY_IDS.length]!, palette: Math.floor(i / BODY_IDS.length) % 3 },
      chosen: true,
      pad: count === 1 ? 'any' : i,
      touch,
      onLook: () => {},
      onRace: () => {},
      onLeave: () => live.delete(view),
      test: { track },
    });
    app.appendChild(view.el);
    live.add(view);
  }
}

const tests = Number(q.get('test'));
if (Number.isInteger(tests) && tests >= 1 && tests <= 8) void testPage(tests);
else void play();
