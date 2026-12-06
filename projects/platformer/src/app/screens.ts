// Mesh2Play — developed by Serot.Dev — MIT License
// The screens around the races, as in the game's screen map: the title, how to play (sign in, create
// an account, or play as a guest), the runner name, saving a guest's progress, the main menu, the public rooms, the private room (create one or join with a code),
// and the profile with the settings. Every screen works with a mouse, a finger, the arrow keys or a
// gamepad.
import { weaveCanBridge } from '@mesh2play/mesh';
import { bridgeAllowed, setBridgeAllowed } from './bridge';
import { HZ } from '../rules/race';
import { TRACKS } from '../tracks';
import { HubError } from '@mesh2play/hub';
import { explain, type Account } from './account';
import { controlsScreen, createControls } from './controls';
import { isCode } from './net';
import { navigable, screen, escape } from './ui';
import { lang, seconds, setLanguage, t } from './i18n';
import { soundScreen } from './sound-screen';

/** Runs a form's action with its button disabled, showing the hub's answer as a sentence if it fails. */
function submit(form: HTMLFormElement, action: () => Promise<void>): void {
  form.onsubmit = async (e) => {
    e.preventDefault();
    const button = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
    const error = form.querySelector<HTMLElement>('.error')!;
    button.disabled = true;
    error.textContent = '';
    try {
      await action();
    } catch (err) {
      error.textContent = explain(err);
    } finally {
      button.disabled = false;
    }
  };
}

const field = (form: HTMLFormElement, name: string) =>
  (form.elements.namedItem(name) as HTMLInputElement).value;

const PILOT_FIELD = () =>
  `<label>${t('Runner name', 'Nombre de corredor')} <input name="runner" required minlength="3" maxlength="24" autocomplete="nickname"></label>
   <p class="hint">${t('Other players see it in the races. 3 to 24 letters or digits; it must be free.', 'Los demás jugadores lo ven en las carreras. De 3 a 24 letras o cifras; tiene que estar libre.')}</p>`;

/** The title screen: the game's name over a race of automatic runners, Play and the language. */
export function titleScreen(host: HTMLElement, play: () => void): void {
  const el = screen(
    host,
    `<div class="title">
       <h1>${t('Platform Race', 'Carrera de plataformas')}</h1>
       <p class="hint">${t('1 to 8 players · keyboard, gamepad or touch', 'De 1 a 8 jugadores · teclado, mando o táctil')}</p>
       <div class="menu narrow">
         <button class="main big" data-play autofocus>${t('Play', 'Jugar')}</button>
         <button data-lang>${lang === 'es' ? 'English' : 'Español'}</button>
       </div>
     </div>`,
    'clear',
  );
  el.querySelector<HTMLButtonElement>('[data-play]')!.onclick = play;
  el.querySelector<HTMLButtonElement>('[data-lang]')!.onclick = () =>
    setLanguage(lang === 'es' ? 'en' : 'es');
  navigable(el);
}

/** What the account screen leads to. */
export interface AccountChoices {
  login: () => void;
  register: () => void;
  /** Play online right away with only a runner name; nothing is kept on the hub until an email is added. */
  guest: () => void;
  back: () => void;
}

/**
 * How to play: three separate, clearly different ways in, each with its own screen. A guest only
 * chooses a runner name and plays online; its progress stays on this device until it adds an email.
 */
export function accountScreen(host: HTMLElement, go: AccountChoices): void {
  const el = screen(
    host,
    `<h2>${t('How do you want to play?', '¿Cómo quieres jugar?')}</h2>
     <div class="tiles three">
       <button class="tile main" data-choice="login" autofocus><b>${t('Sign in', 'Iniciar sesión')}</b><small>${t('I already have an account', 'Ya tengo cuenta')}</small></button>
       <button class="tile" data-choice="register"><b>${t('Create account', 'Crear cuenta')}</b><small>${t('Choose your runner name; your progress is saved', 'Elige tu nombre de corredor; tu progreso se guarda')}</small></button>
       <button class="tile" data-choice="guest"><b>${t('Play as a guest', 'Jugar como invitado')}</b><small>${t('Just a runner name; add an email later to keep your progress', 'Solo un nombre de corredor; añade un email después para guardar tu progreso')}</small></button>
     </div>
     <button data-back class="link">${t('Back', 'Volver')}</button>`,
  );
  for (const b of el.querySelectorAll<HTMLButtonElement>('[data-choice]'))
    b.onclick = () => go[b.dataset.choice as 'login' | 'register' | 'guest']();
  el.querySelector<HTMLButtonElement>('[data-back]')!.onclick = go.back;
  navigable(el, { back: go.back });
}

/** Signing in: email and password. The session is then remembered on this device. */
export function loginScreen(
  host: HTMLElement,
  account: Account,
  go: { done: () => void; register: () => void; back: () => void },
): void {
  const el = screen(
    host,
    `<div class="panel">
       <h2>${t('Sign in', 'Iniciar sesión')}</h2>
       <form>
         <label>Email <input name="email" type="email" required autocomplete="username" autofocus></label>
         <label>${t('Password', 'Contraseña')} <input name="password" type="password" required autocomplete="current-password"></label>
         <p class="error" role="alert"></p>
         <button type="submit" class="main">${t('Sign in', 'Entrar')}</button>
       </form>
       <p class="hint switch">${t('No account yet?', '¿No tienes cuenta?')} <button data-other class="link">${t('Create one', 'Crea una')}</button></p>
       <button data-back class="link">${t('Back', 'Volver')}</button>
     </div>`,
  );
  const form = el.querySelector('form')!;
  submit(form, async () => {
    await account.login(field(form, 'email'), field(form, 'password'));
    go.done();
  });
  el.querySelector<HTMLButtonElement>('[data-other]')!.onclick = go.register;
  el.querySelector<HTMLButtonElement>('[data-back]')!.onclick = go.back;
  navigable(el, { back: go.back });
}

/**
 * Creating an account: the runner name (what the others see), email and password. `done` gets a
 * message for the next screen when the account was made but its runner name was taken meanwhile.
 */
export function registerScreen(
  host: HTMLElement,
  account: Account,
  go: { done: (note?: string) => void; login: () => void; back: () => void },
): void {
  const el = screen(
    host,
    `<div class="panel">
       <h2>${t('Create account', 'Crear cuenta')}</h2>
       <form>
         ${PILOT_FIELD()}
         <label>Email <input name="email" type="email" required autocomplete="username"></label>
         <label>${t('Password', 'Contraseña')} <input name="password" type="password" required minlength="8" autocomplete="new-password"></label>
         <p class="hint">${t('At least 8 characters.', 'Al menos 8 caracteres.')}</p>
         <p class="error" role="alert"></p>
         <button type="submit" class="main">${t('Create account', 'Crear cuenta')}</button>
       </form>
       <p class="hint switch">${t('Already have an account?', '¿Ya tienes cuenta?')} <button data-other class="link">${t('Sign in', 'Inicia sesión')}</button></p>
       <button data-back class="link">${t('Back', 'Volver')}</button>
     </div>`,
  );
  const form = el.querySelector('form')!;
  form.querySelector<HTMLInputElement>('[name=runner]')!.autofocus = true;
  submit(form, async () => {
    try {
      await account.register(field(form, 'email'), field(form, 'password'), field(form, 'runner'));
    } catch (e) {
      // Signed up but the name was taken: the account exists, so carry on to choosing another name.
      if (!account.signedIn) throw e;
      return go.done(explain(e));
    }
    go.done();
  });
  el.querySelector<HTMLButtonElement>('[data-other]')!.onclick = go.login;
  el.querySelector<HTMLButtonElement>('[data-back]')!.onclick = go.back;
  navigable(el, { back: go.back });
}

/**
 * Playing as a guest: only the runner name. On a hub without guests, `offline` plays what needs no
 * account (the time trial). `done` gets a message when the guest was made but its name was taken.
 */
export function guestScreen(
  host: HTMLElement,
  account: Account,
  go: { done: (note?: string) => void; offline: () => void; register: () => void; back: () => void },
): void {
  const el = screen(
    host,
    `<div class="panel">
       <h2>${t('Play as a guest', 'Jugar como invitado')}</h2>
       <form>
         ${PILOT_FIELD()}
         <p class="hint">${t('You race online like everyone, but you do not appear in the global rankings, and your records and coins stay on this device until you add an email and a password.', 'Corres en línea como todos, pero no apareces en las clasificaciones globales, y tus récords y monedas se quedan en este dispositivo hasta que añadas un email y una contraseña.')}</p>
         <p class="error" role="alert"></p>
         <button type="submit" class="main">${t('Play', 'Jugar')}</button>
       </form>
       <p class="hint switch">${t('Want to keep everything from the start?', '¿Quieres guardarlo todo desde el principio?')} <button data-other class="link">${t('Create an account', 'Crea una cuenta')}</button></p>
       <button data-back class="link">${t('Back', 'Volver')}</button>
     </div>`,
  );
  const form = el.querySelector('form')!;
  form.querySelector<HTMLInputElement>('[name=runner]')!.autofocus = true;
  submit(form, async () => {
    try {
      await account.playAsGuest(field(form, 'runner'));
    } catch (e) {
      if (e instanceof HubError && e.code === 'guests_disabled') return go.offline();
      if (!account.signedIn) throw e;
      return go.done(explain(e)); // a guest, but the name was taken: choose another one
    }
    go.done();
  });
  el.querySelector<HTMLButtonElement>('[data-other]')!.onclick = go.register;
  el.querySelector<HTMLButtonElement>('[data-back]')!.onclick = go.back;
  navigable(el, { back: go.back });
}

/**
 * Saving a guest's progress: an email and a password make it a full account (the same runner), and
 * what it kept on this device goes up to the hub. Signing out instead loses the guest for good.
 */
export function upgradeScreen(
  host: HTMLElement,
  account: Account,
  go: { done: () => void; back: () => void; signOut: () => void },
): void {
  const el = screen(
    host,
    `<div class="panel">
       <h2>${t('Save your progress', 'Guarda tu progreso')}</h2>
       <p class="hint">${t(
         `Add an email and a password to ${escape(account.runnerName ?? '')}: your records and coins are kept on the hub, you appear in the global rankings, and you can play from any device.`,
         `Añade un email y una contraseña a ${escape(account.runnerName ?? '')}: tus récords y monedas se guardan en el hub, apareces en las clasificaciones globales y puedes jugar desde cualquier dispositivo.`,
       )}</p>
       <form>
         <label>Email <input name="email" type="email" required autocomplete="username" autofocus></label>
         <label>${t('Password', 'Contraseña')} <input name="password" type="password" required minlength="8" autocomplete="new-password"></label>
         <p class="hint">${t('At least 8 characters.', 'Al menos 8 caracteres.')}</p>
         <p class="error" role="alert"></p>
         <button type="submit" class="main">${t('Save my progress', 'Guardar mi progreso')}</button>
       </form>
       <button data-back class="link">${t('Back', 'Volver')}</button>
       <button data-out class="link quiet">${t('Sign out without saving (this guest is lost)', 'Salir sin guardar (este invitado se pierde)')}</button>
     </div>`,
  );
  const form = el.querySelector('form')!;
  submit(form, async () => {
    await account.upgrade(field(form, 'email'), field(form, 'password'));
    go.done();
  });
  el.querySelector<HTMLButtonElement>('[data-back]')!.onclick = go.back;
  el.querySelector<HTMLButtonElement>('[data-out]')!.onclick = go.signOut;
  navigable(el, { back: go.back });
}

/** A signed-in account without a runner yet (the name chosen at sign-up was taken). */
export function nameScreen(host: HTMLElement, account: Account, done: () => void, note = ''): void {
  const el = screen(
    host,
    `<div class="panel"><h2>${t('Choose your runner name', 'Elige tu nombre de corredor')}</h2>
     <form>${PILOT_FIELD()}<p class="error" role="alert"></p><button type="submit" class="main">${t('Continue', 'Continuar')}</button></form>
     <button data-out class="link">${t('Sign out', 'Salir de la cuenta')}</button></div>`,
  );
  const form = el.querySelector('form')!;
  form.querySelector('.error')!.textContent = note;
  submit(form, async () => {
    await account.chooseName(field(form, 'runner'));
    done();
  });
  el.querySelector<HTMLButtonElement>('[data-out]')!.onclick = () => void account.logout().then(done);
  navigable(el);
}

/** What the main menu can start (what is missing is not offered: without a hub, the time trial and the settings). */
export interface MenuActions {
  quick: () => void;
  public: () => void;
  private: () => void;
  trial: () => void;
  shop: () => void;
  profile: () => void;
  settings: () => void;
}

/**
 * The main menu: big buttons for the ways to play, the runner (with a "Guest" tag for a guest) and the
 * coins at the top, and a link at the bottom (sign out; for a guest, save the progress).
 */
export function menuScreen(
  host: HTMLElement,
  who: { name: string; account: Account | null },
  go: Partial<MenuActions>,
  bottom: { label: string; run: () => void },
): void {
  const p = who.account?.profile;
  const item = (key: keyof MenuActions, title: string, sub: string, main = false) =>
    go[key]
      ? `<button data-go="${key}" class="tile${main ? ' main' : ''}"${main ? ' autofocus' : ''}><b>${title}</b><small>${sub}</small></button>`
      : '';
  const el = screen(
    host,
    `<header class="top">
       <span class="who"><span class="runner-name">${escape(who.name)}</span>${who.account?.guest ? ` <span class="tag" data-guest>${t('Guest', 'Invitado')}</span>` : ''}</span>
       ${p ? `<span class="coins">● ${p.coins}</span>` : ''}
     </header>
     <div class="tiles menu-tiles">
       ${item('quick', t('Quick race', 'Partida rápida'), t('Into a public room with a place', 'A una sala pública con sitio'), true)}
       ${item('public', t('Public rooms', 'Salas públicas'), t('Choose one, or open a new one', 'Elige una o abre una nueva'))}
       ${item('private', t('Private room', 'Sala privada'), t('Create one or join with a code', 'Crea una o entra con un código'))}
       ${item('trial', t('Time trial', 'Contrarreloj'), t('You against the clock', 'Tú contra el reloj'), !go.quick)}
       ${item('shop', t('Shop', 'Tienda'), t('Colours for your runners', 'Colores para tus corredores'))}
       ${item('profile', t('Profile', 'Perfil'), t('Races, wins, coins, records', 'Carreras, victorias, monedas, récords'))}
       ${item('settings', t('Settings', 'Ajustes'), t('Keys and gamepad, sound, language', 'Teclas y mando, sonido, idioma'))}
     </div>
     <button data-bottom class="link">${escape(bottom.label)}</button>`,
  );
  for (const b of el.querySelectorAll<HTMLButtonElement>('[data-go]'))
    b.onclick = () => go[b.dataset.go as keyof MenuActions]!();
  el.querySelector<HTMLButtonElement>('[data-bottom]')!.onclick = bottom.run;
  navigable(el);
}

/** The private room: create a new one, or join a friend's with its code. */
export function privateScreen(
  host: HTMLElement,
  go: { create: () => void; join: (code: string) => void; back: () => void },
): void {
  const el = screen(
    host,
    `<div class="panel">
       <h2>${t('Private room', 'Sala privada')}</h2>
       <button class="main big" data-create autofocus>${t('Create a room', 'Crear sala')}</button>
       <p class="hint">${t('You get a code and a link to invite up to 7 friends.', 'Te da un código y un enlace para invitar hasta a 7 amigos.')}</p>
       <form>
         <label>${t('Join with a code', 'Entrar con un código')} <input name="code" maxlength="6" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABC123"></label>
         <p class="error" role="alert"></p>
         <button type="submit">${t('Join', 'Entrar')}</button>
       </form>
       <button data-back class="link">${t('Back', 'Volver')}</button>
     </div>`,
  );
  el.querySelector<HTMLButtonElement>('[data-create]')!.onclick = go.create;
  el.querySelector<HTMLButtonElement>('[data-back]')!.onclick = go.back;
  const form = el.querySelector('form')!;
  form.onsubmit = (e) => {
    e.preventDefault();
    const code = field(form, 'code').trim().toUpperCase();
    if (isCode(code)) go.join(code);
    else
      form.querySelector('.error')!.textContent = t(
        'A code has 6 letters and digits.',
        'Un código tiene 6 letras y cifras.',
      );
  };
  navigable(el, { back: go.back });
}

/** A public room as the list shows it. */
export interface PublicRoom {
  room: string;
  players: number;
}

/**
 * The public rooms: the ones with someone in them, how full each is (refreshed every few seconds), a
 * button to join one with a place, and one to open a new room.
 */
export function publicScreen(
  host: HTMLElement,
  go: {
    list: () => Promise<PublicRoom[]>;
    join: (room: string) => void;
    create: () => void;
    back: () => void;
  },
  max: number,
): void {
  const el = screen(
    host,
    `<div class="panel wide">
       <h2>${t('Public rooms', 'Salas públicas')}</h2>
       <div class="rooms" data-rooms><div class="spinner"></div></div>
       <p class="error" role="alert"></p>
       <div class="row">
         <button data-back>${t('Back', 'Volver')}</button>
         <button data-create class="main">${t('Open a new room', 'Abrir una sala nueva')}</button>
       </div>
     </div>`,
  );
  const box = el.querySelector<HTMLElement>('[data-rooms]')!;
  let gone = false;
  const leave = (then: () => void) => {
    gone = true;
    clearInterval(timer);
    then();
  };
  const show = (rooms: PublicRoom[]) => {
    if (gone) return;
    const focused = (document.activeElement as HTMLElement | null)?.dataset.room;
    box.innerHTML = rooms.length
      ? rooms
          .map(
            (r, i) =>
              `<button data-room="${escape(r.room)}"${r.players >= max ? ' disabled' : ''}><b>${t('Room', 'Sala')} ${i + 1}</b><span class="count">${r.players}/${max}</span><small>${r.players >= max ? t('Full', 'Llena') : t('Join', 'Entrar')}</small></button>`,
          )
          .join('')
      : `<p class="hint">${t('No public rooms right now. Open one and others will find it.', 'Ahora no hay salas públicas. Abre una y los demás la encontrarán.')}</p>`;
    for (const b of box.querySelectorAll<HTMLButtonElement>('[data-room]')) {
      b.onclick = () => leave(() => go.join(b.dataset.room!));
      if (b.dataset.room === focused) b.focus();
    }
  };
  const refresh = () =>
    go.list().then(show, (e: unknown) => {
      if (!gone) el.querySelector('.error')!.textContent = explain(e);
    });
  const timer = setInterval(() => void refresh(), 3000);
  void refresh();
  el.querySelector<HTMLButtonElement>('[data-create]')!.onclick = () => leave(go.create);
  el.querySelector<HTMLButtonElement>('[data-back]')!.onclick = () => leave(go.back);
  navigable(el, { back: () => leave(go.back) });
}

/** The profile: the runner's record and best times (and, for a guest, how to keep them). */
export function profileScreen(
  host: HTMLElement,
  account: Account | null,
  back: () => void,
  upgrade?: () => void,
  deleted?: () => void,
): void {
  const p = account?.profile;
  const rows = TRACKS.map(
    (tr) =>
      `<tr><td>${escape(tr.name[lang])}</td><td>${p?.best[tr.id] ? seconds(p.best[tr.id]!, HZ) : '—'}</td></tr>`,
  ).join('');
  const el = screen(
    host,
    `<div class="panel wide">
       <h2>${escape(account?.runnerName ?? t('Profile', 'Perfil'))}</h2>
       ${
         p
           ? `<div class="stat-row"><div><b>${p.races}</b><small>${t('Races', 'Carreras')}</small></div><div><b>${p.wins}</b><small>${t('Wins', 'Victorias')}</small></div><div><b>${p.coins}</b><small>${t('Coins', 'Monedas')}</small></div></div>
              <table class="records"><thead><tr><th>${t('Circuit', 'Circuito')}</th><th>${t('Best time', 'Mejor tiempo')}</th></tr></thead><tbody>${rows}</tbody></table>`
           : `<p class="hint">${t('Sign in to keep your record.', 'Entra con tu cuenta para guardar tu historial.')}</p>`
       }
       ${
         account?.guest && upgrade
           ? `<div class="notice"><p>${t('As a guest, this record is only on this device and you are not in the global rankings.', 'Como invitado, este historial solo está en este dispositivo y no apareces en las clasificaciones globales.')}</p>
              <button data-upgrade>${t('Save your progress: add email and password', 'Guardar tu progreso: añade email y contraseña')}</button></div>`
           : ''
       }
       <div class="row">
         ${account?.signedIn && deleted ? `<button data-delete class="danger">${t('Delete account', 'Borrar cuenta')}</button>` : ''}
         <button data-back class="main" autofocus>${t('Back', 'Volver')}</button>
       </div>
     </div>`,
  );
  el.querySelector<HTMLButtonElement>('[data-back]')!.onclick = back;
  const up = el.querySelector<HTMLButtonElement>('[data-upgrade]');
  if (up && upgrade) up.onclick = upgrade;
  const del = el.querySelector<HTMLButtonElement>('[data-delete]');
  if (del && account && deleted)
    del.onclick = () =>
      deleteAccountScreen(host, account, () => profileScreen(host, account, back, upgrade, deleted), deleted);
  navigable(el, { back });
}

/**
 * Deleting the account: are you sure? (a full account confirms with its password). Yes deletes it on
 * the hub, says so, and leaves the game for the title screen (`deleted`); No goes `back`.
 */
function deleteAccountScreen(
  host: HTMLElement,
  account: Account,
  back: () => void,
  deleted: () => void,
): void {
  const guest = account.guest;
  const el = screen(
    host,
    `<form class="panel" data-confirm>
       <h2>${t('Delete your account?', '¿Borrar tu cuenta?')}</h2>
       <p class="hint">${t(
         `Your runner ${escape(account.runnerName ?? '')}, your coins, colours and records are deleted for good. This cannot be undone.`,
         `Tu corredor ${escape(account.runnerName ?? '')}, tus monedas, colores y récords se borran para siempre. No se puede deshacer.`,
       )}</p>
       ${guest ? '' : `<label>${t('Your password, to confirm', 'Tu contraseña, para confirmar')} <input name="password" type="password" required autocomplete="current-password"></label>`}
       <p class="error" role="alert"></p>
       <div class="row">
         <button type="button" data-no class="main" autofocus>${t('No, keep it', 'No, mantenerla')}</button>
         <button type="submit" data-yes class="danger">${t('Yes, delete it', 'Sí, borrarla')}</button>
       </div>
     </form>`,
  );
  const form = el.querySelector<HTMLFormElement>('form')!;
  el.querySelector<HTMLButtonElement>('[data-no]')!.onclick = back;
  form.onsubmit = (e) => {
    e.preventDefault();
    const yes = el.querySelector<HTMLButtonElement>('[data-yes]')!;
    yes.disabled = true;
    const password = guest ? undefined : (form.elements.namedItem('password') as HTMLInputElement).value;
    account.deleteAccount(password).then(
      () => {
        const done = screen(
          host,
          `<div class="panel" data-deleted>
             <h2>${t('Account deleted', 'Cuenta borrada')}</h2>
             <p class="hint">${t('Your account was deleted successfully.', 'Tu cuenta se ha borrado con éxito.')}</p>
             <div class="row"><button data-ok class="main" autofocus>${t('OK', 'Aceptar')}</button></div>
           </div>`,
        );
        done.querySelector<HTMLButtonElement>('[data-ok]')!.onclick = deleted;
        navigable(done, { back: deleted });
      },
      (err: unknown) => {
        yes.disabled = false;
        el.querySelector('.error')!.textContent =
          err instanceof HubError && err.code === 'invalid_credentials'
            ? t('Wrong password.', 'Contraseña incorrecta.')
            : explain(err);
      },
    );
  };
  navigable(el, { back });
}

/**
 * The settings: the controls (every key and every gamepad button can be changed; a gamepad works as
 * soon as it is connected), the sound, the language and, on a computer, whether it helps other players
 * connect. Kept on this device.
 */
export function settingsScreen(host: HTMLElement, back: () => void): void {
  const el = screen(
    host,
    `<div class="panel">
       <h2>${t('Settings', 'Ajustes')}</h2>
       <div class="menu">
         <button data-controls autofocus><b>${t('Controls', 'Controles')}</b><small>${t('Change the keys and the gamepad buttons', 'Cambia las teclas y los botones del mando')}</small></button>
         <button data-sound><b>${t('Sound', 'Sonido')}</b><small>${t('Music and sound effects', 'Música y efectos de sonido')}</small></button>
         <button data-lang><b>${t('Language', 'Idioma')}</b><small>${lang === 'es' ? 'Español → English' : 'English → Español'}</small></button>
         ${weaveCanBridge() ? `<button data-bridge><b>${t('Help others connect', 'Ayudar a otros a conectarse')}</b><small></small></button>` : ''}
       </div>
       <p class="hint" data-pad></p>
       <div class="row"><button data-back class="main">${t('Back', 'Volver')}</button></div>
     </div>`,
  );
  el.classList.add('settings');
  const pad = el.querySelector<HTMLElement>('[data-pad]')!;
  const showPad = () => {
    const p = [...(navigator.getGamepads?.() ?? [])].find((g) => g && g.connected);
    pad.textContent = p
      ? t('Gamepad connected.', 'Mando conectado.')
      : t(
          'To play with a gamepad, connect it and press any of its buttons.',
          'Para jugar con mando, conéctalo y pulsa cualquiera de sus botones.',
        );
  };
  showPad();
  window.addEventListener('gamepadconnected', showPad);
  window.addEventListener('gamepaddisconnected', showPad);
  const again = (sel: string) => () => {
    if (el.isConnected) el.querySelector<HTMLButtonElement>(sel)!.focus();
  };
  el.querySelector<HTMLButtonElement>('[data-back]')!.onclick = () => {
    window.removeEventListener('gamepadconnected', showPad);
    window.removeEventListener('gamepaddisconnected', showPad);
    back();
  };
  el.querySelector<HTMLButtonElement>('[data-lang]')!.onclick = () =>
    setLanguage(lang === 'es' ? 'en' : 'es');
  el.querySelector<HTMLButtonElement>('[data-sound]')!.onclick = () => soundScreen(el, again('[data-sound]'));
  // Being a bridge of Weave Relays: two players who cannot connect directly play through this computer.
  const bridge = el.querySelector<HTMLButtonElement>('[data-bridge]');
  const showBridge = () => {
    bridge!.querySelector('small')!.textContent = bridgeAllowed()
      ? t('On: players who cannot connect to each other may play through this computer (a few KB a second)', 'Sí: los jugadores que no pueden conectarse entre sí pueden jugar a través de este ordenador (unos pocos KB por segundo)')
      : t('Off', 'No');
  };
  if (bridge) {
    showBridge();
    bridge.onclick = () => {
      setBridgeAllowed(!bridgeAllowed());
      showBridge();
    };
  }
  el.querySelector<HTMLButtonElement>('[data-controls]')!.onclick = () => {
    const input = createControls(window, 'any');
    controlsScreen(el, input, () => {
      input.destroy();
      again('[data-controls]')();
    });
  };
  navigable(el, { back: () => el.querySelector<HTMLButtonElement>('[data-back]')!.click() });
}
