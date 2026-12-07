// Mesh2Play — developed by Serot.Dev — MIT License
// Platform Race. One player per screen, like any online game, following the screen map: the title,
// signing up or in (remembered), the main menu, then a quick race, the public rooms, a private room
// (with a code and an invite link) or the time trial; the profile and the settings. The hub is the one
// on this same address (`npm run hub` behind `npm run dev`) or the one named with `?hub=`. Without a
// hub the time trial still works.
//
// `?test=N` is a hidden page for the tests: N players side by side, each a complete client with its
// own account, talking over real WebRTC through a hub that runs inside the page.
import { HubClock, HubError } from '@mesh2play/hub';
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
import { findHub, isRoom, joinRoom, newPublicRoom, newRoom, pageHub, roomOf, QUEUE } from './app/net';
import { RoomView } from './app/room';
import { TrialView } from './app/trial';
import { addStyles } from './app/style';
import { t } from './app/i18n';
import { audio } from './app/audio';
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

/** Removes the `room` from the address once used, so reloading the page does not join it again. */
function forgetRoom(): void {
  const url = new URL(location.href);
  url.searchParams.delete('room');
  history.replaceState(null, '', url);
}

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
  let clock: HubClock | null = null;
  if (hub) {
    try {
      account = await Account.open(hub, true);
      clock = new HubClock(account.game.hub!);
      await clock.sync().catch(() => {});
    } catch {
      account = null;
    }
  }
  let invited = isRoom(q.get('room')) ? q.get('room') : null;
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
    titleScreen(app, () => (account && !account.signedIn ? choose() : afterSignIn()));
  };

  /** How to play: sign in, create an account, or play as a guest. */
  const choose = (): void =>
    accountScreen(app, {
      login: () => login(),
      register: () => register(),
      guest: () => guestPlay(),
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
  /** A guest adds an email and a password; back to where it came from. */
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
                list: async () => (await online.game.hub!.publicRooms(QUEUE)).rooms,
                join: (room) => void enter(room),
                create: () => void enter(newPublicRoom()),
                back: menu,
              },
              MAX_PLAYERS,
            ),
          private: () =>
            privateScreen(app, {
              create: () => void enter(newRoom()),
              join: (code) => void enter(roomOf(code)),
              back: menu,
            }),
          trial: () => trial(),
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
    void enter(room);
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
        app.innerHTML = `<div class="screen"><div class="spinner"></div><p class="hint">${t('Looking for a room…', 'Buscando sala…')}</p></div>`;
        account!.game.hub!.quickRoom(QUEUE, MAX_PLAYERS).then(
          ({ room }) => enter(room, true),
          () => {
            menu();
            toast(
              app.firstElementChild as HTMLElement,
              t('Could not reach the hub. Try again.', 'No se pudo contactar con el hub. Prueba otra vez.'),
            );
          },
        );
      },
    });

  /** Into a room; back to the menu on leaving. `chosen`: the runner is already chosen (quick race). */
  const enter = async (room: string, chosen = false, retried = false): Promise<void> => {
    app.innerHTML = `<div class="screen"><div class="spinner"></div><p class="hint">${t('Joining the room…', 'Entrando en la sala…')}</p></div>`;
    try {
      const conn = await joinRoom(account!.game, room);
      const view = new RoomView({
        conn,
        clock: clock!,
        name: account!.runnerName!,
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
        onLeave: () => {
          live.delete(view);
          menu();
        },
      });
      playing(true);
      app.replaceChildren(view.el);
      live.add(view);
    } catch (e) {
      // A quick race that lost the last place to someone arriving at the same instant: another room.
      if (
        chosen &&
        e instanceof HubError &&
        e.code === 'room_full' &&
        room.startsWith(`pub:${QUEUE}:`) &&
        !retried
      )
        return void account!.game.hub!.quickRoom(QUEUE, MAX_PLAYERS).then(
          ({ room: next }) => enter(next, true, true),
          () => menu(),
        );
      const why =
        e instanceof HubError && e.code === 'room_full'
          ? explain(e)
          : t('Could not join the room.', 'No se pudo entrar en la sala.');
      app.innerHTML = `<div class="screen"><p class="error">${why}</p></div>`;
      setTimeout(menu, 2500);
    }
  };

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

  title();
}

/** The hidden test page: N players side by side on a hub inside the page, each with its own account. */
async function testPage(count: number): Promise<void> {
  document.body.className = 'tests';
  audio.enabled = false; // several players side by side: no sound
  document.body.innerHTML = `<main id="players" style="--n:${Math.min(count, 2)}"></main>`;
  const app = document.getElementById('players')!;
  const hub: HubAccess = pageHub();
  const room = newRoom();
  const names = ['Ana', 'Ben', 'Cai', 'Dan', 'Eva', 'Fer', 'Gal', 'Hugo'];
  const track = q.get('track') ?? undefined;
  for (let i = 0; i < count; i++) {
    const account = await Account.open(hub, false);
    await account.register(
      `${names[i]!.toLowerCase()}-${crypto.randomUUID()}@test.invalid`,
      crypto.randomUUID(),
      names[i]!,
    );
    const clock = new HubClock(account.game.hub!);
    await clock.sync();
    const view = new RoomView({
      conn: await joinRoom(account.game, room, { bridge: false }),
      clock,
      name: names[i]!,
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
