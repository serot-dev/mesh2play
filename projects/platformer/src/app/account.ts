// Mesh2Play — developed by Serot.Dev — MIT License
// The player's account on the hub: signing up and in (the session is remembered on this device),
// the runner name (the account's one character, unique on the hub) and the profile in the cloud save.
// A guest plays online the same way, but the hub keeps nothing it earns: its profile stays on this
// device until it adds an email and a password, or its Google account, and is then uploaded to the
// cloud save.
import { Mesh2Play, MemoryStore } from 'mesh2play';
import { HubError } from '@mesh2play/hub';
import { addRace, merge, readProfile, type Profile, type RaceOutcome } from './profile';
import { t } from './i18n';

/** How the page reaches a hub: its URL, and a `fetch` when the hub runs inside the page. */
export interface HubAccess {
  url: string;
  fetch?: typeof fetch;
}

/** Where a guest's profile is kept on this device: localStorage, or memory on the test page. */
interface LocalStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

/** A signed-in player, or the steps to become one. */
export class Account {
  /** The runner name, once the account has one (a new account picks it right after signing up). */
  runnerName: string | null = null;
  profile: Profile = readProfile(null);
  /** The client id for Google's button, on a hub that signs players in with Google. */
  google: string | null = null;

  private constructor(
    readonly game: Mesh2Play,
    /** Where a guest's profile is kept: this device (or memory, on the test page). */
    private readonly local: LocalStore,
  ) {}

  /**
   * Opens the account kept on this device, if any. `remember` keeps the session in localStorage;
   * without it (several players on one test page) it lives in memory only.
   */
  static async open(hub: HubAccess, remember: boolean): Promise<Account> {
    const kept = remember ? storage() : null;
    const local: LocalStore = kept ? webStore(kept) : new MemoryStore();
    const game = await Mesh2Play.create({
      hubUrl: hub.url,
      ...(hub.fetch ? { fetch: hub.fetch } : {}),
      store: kept ?? local,
    });
    const account = new Account(game, local);
    const status = game.hub!.status().then((s) => void (account.google = s.signIn?.google ?? null), () => {});
    if (game.account || (await game.reconnect().catch(() => false))) await account.loadName();
    await status;
    return account;
  }

  get signedIn(): boolean {
    return !!this.game.account;
  }

  /** Signed in as a guest: online play, but nothing kept on the hub until `upgrade`. */
  get guest(): boolean {
    return this.game.account?.guest === true;
  }

  /**
   * Plays as a guest with this runner name. Fails with `guests_disabled` on a hub without guests. If
   * the name is taken, the guest stays signed in with no runner name yet, as after signing up.
   */
  async playAsGuest(name: string): Promise<void> {
    await this.game.playAsGuest();
    this.profile = this.readLocal();
    await this.chooseName(name);
  }

  /**
   * Adds an email and a password to this guest: the same account and runner name, now a full one. The
   * profile kept on this device goes up to the cloud save, added to whatever is there.
   */
  upgrade(email: string, password: string): Promise<void> {
    return this.becomeFull(() => this.game.upgrade(email.trim(), password));
  }

  /** As `upgrade`, with a Google account. Fails with `google_taken` if that one already has a runner here. */
  upgradeWithGoogle(credential: string): Promise<void> {
    return this.becomeFull(() => this.game.upgradeWithGoogle(credential));
  }

  private async becomeFull(upgrade: () => Promise<unknown>): Promise<void> {
    const kept = this.readLocal();
    await upgrade();
    await this.update((p) => merge(p, kept));
    this.local.remove(this.localKey());
  }

  /** Signs in with Google; a new account has no runner name yet. */
  async loginWithGoogle(credential: string): Promise<void> {
    await this.game.loginWithGoogle(credential);
    await this.loadName();
  }

  /** Creates the account and its runner name. If the name is taken, the account stays signed in with no runner name yet. */
  async register(email: string, password: string, name: string): Promise<void> {
    await this.game.register(email.trim(), password);
    await this.chooseName(name);
  }

  async login(email: string, password: string): Promise<void> {
    await this.game.login(email.trim(), password);
    await this.loadName();
  }

  async logout(): Promise<void> {
    if (this.guest) this.local.remove(this.localKey()); // a guest who leaves can never come back
    await this.game.logout();
    this.runnerName = null;
    this.profile = readProfile(null);
  }

  /**
   * Deletes this account on the hub for good (its runner name, coins, colours and records; a full
   * account with a password confirms with it), then signs out and forgets it on this device.
   */
  async deleteAccount(password?: string): Promise<void> {
    await this.game.hub!.deleteMe(password);
    await this.logout();
  }

  /** Gives the account its runner name (names are unique on the hub, whatever the case). */
  async chooseName(name: string): Promise<void> {
    const made = await this.game.hub!.createCharacter(name.trim());
    this.runnerName = made.name;
  }

  /** Reads the runner name and the profile of the signed-in account. */
  private async loadName(): Promise<void> {
    const guest = this.guest;
    const [{ characters }, save] = await Promise.all([
      this.game.hub!.characters(),
      guest ? null : this.game.load(),
    ]);
    this.runnerName = characters[0]?.name ?? null;
    this.profile = save ? readProfile(save.data) : this.readLocal();
  }

  /**
   * Changes the profile and saves it. The save only goes through over the version read, so a change
   * made meanwhile on another device is read again and this change applied on top, never lost.
   */
  async update(change: (p: Profile) => Profile): Promise<void> {
    if (this.guest) {
      this.profile = change(this.readLocal());
      this.local.set(this.localKey(), JSON.stringify(this.profile));
      return;
    }
    for (let attempt = 0; ; attempt++) {
      const save = await this.game.load();
      const next = change(readProfile(save.data));
      try {
        await this.game.save(save.version, next);
        this.profile = next;
        return;
      } catch (e) {
        if (!(e instanceof HubError && e.code === 'conflict') || attempt >= 3) throw e;
      }
    }
  }

  /** Adds a finished race to the profile. */
  recordRace(r: RaceOutcome): Promise<void> {
    return this.update((p) => addRace(p, r));
  }

  /** The guest's profile on this device, one per guest account. */
  private localKey(): string {
    return `platformer.guest.${this.game.account?.id ?? ''}`;
  }

  private readLocal(): Profile {
    try {
      return readProfile(JSON.parse(this.local.get(this.localKey()) ?? 'null'));
    } catch {
      return readProfile(null);
    }
  }
}

/** localStorage, or null where the browser refuses even to give it (a page inside another with no permissions). */
function storage(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

/** localStorage as a key-value store; a browser that refuses it (private mode) keeps nothing. */
function webStore(s: Storage): LocalStore {
  return {
    get: (k) => {
      try {
        return s.getItem(k);
      } catch {
        return null;
      }
    },
    set: (k, v) => {
      try {
        s.setItem(k, v);
      } catch {
        /* nothing kept */
      }
    },
    remove: (k) => {
      try {
        s.removeItem(k);
      } catch {
        /* nothing to remove */
      }
    },
  };
}

/** A hub error as a sentence for the player. */
export function explain(e: unknown): string {
  const code = e instanceof HubError ? e.code : '';
  const texts: Record<string, () => string> = {
    invalid_credentials: () => t('Wrong email or password.', 'Email o contraseña incorrectos.'),
    email_taken: () =>
      t(
        'There is already an account with that email. Sign in instead.',
        'Ya hay una cuenta con ese email. Entra con ella.',
      ),
    google_invalid: () => t('Google did not confirm it. Try again.', 'Google no lo ha confirmado. Inténtalo de nuevo.'),
    google_taken: () =>
      t(
        'That Google account already has a runner here. To play with it, sign out and continue with Google.',
        'Esa cuenta de Google ya tiene un corredor aquí. Para jugar con él, sal de la cuenta y continúa con Google.',
      ),
    invalid_email: () => t('That email does not look right.', 'Ese email no parece correcto.'),
    too_short: () =>
      t('The password needs at least 8 characters.', 'La contraseña necesita al menos 8 caracteres.'),
    too_long: () => t('That password is too long.', 'Esa contraseña es demasiado larga.'),
    name_taken: () =>
      t('That runner name is taken. Choose another one.', 'Ese nombre de corredor ya existe. Elige otro.'),
    bad_request: () =>
      t(
        'Runner names have 3 to 24 letters, digits, spaces, _ or -.',
        'Los nombres de corredor tienen de 3 a 24 letras, cifras, espacios, _ o -.',
      ),
    locked: () => t('Too many attempts. Wait a few minutes.', 'Demasiados intentos. Espera unos minutos.'),
    rate_limited: () => t('Too many requests. Wait a moment.', 'Demasiadas peticiones. Espera un momento.'),
    room_full: () =>
      t(
        'The room is full. Try another one, or a quick race.',
        'La sala está llena. Prueba otra, o una partida rápida.',
      ),
    room_locked: () => t('The room is closed to newcomers.', 'La sala no admite a nadie más.'),
    room_banned: () => t('You cannot enter that room.', 'No puedes entrar en esa sala.'),
    expired: () => t('That invite link has expired.', 'Ese enlace de invitación ha caducado.'),
    limit_reached: () => t('That invite link has been used up.', 'Ese enlace de invitación ya se ha usado.'),
    not_found: () => t('That room does not exist (any more).', 'Esa sala no existe (o ya no).'),
    hub_outdated: () =>
      t(
        'The game server is out of date: online races need it updated. The time trial still works.',
        'El servidor del juego está desactualizado: las carreras online necesitan que se actualice. La contrarreloj sigue funcionando.',
      ),
    guests_disabled: () =>
      t(
        'This hub does not take guests. Create an account or sign in.',
        'Este hub no admite invitados. Crea una cuenta o inicia sesión.',
      ),
    guests_full: () =>
      t(
        'There is no room for more guests right now. Create an account, or try later.',
        'Ahora no caben más invitados. Crea una cuenta o prueba más tarde.',
      ),
    not_guest: () =>
      t('This account already has an email. Sign in with it.', 'Esta cuenta ya tiene email. Entra con ella.'),
    guest: () =>
      t('Save your progress first (an email, or Google) to keep this.', 'Guarda antes tu progreso (un email, o Google) para conservar esto.'),
    maintenance: () =>
      t('The hub is under maintenance. Try again later.', 'El hub está en mantenimiento. Prueba más tarde.'),
  };
  if (texts[code]) return texts[code]!();
  return e instanceof TypeError
    ? t(
        'Cannot reach the hub. Check the connection.',
        'No se puede contactar con el hub. Revisa la conexión.',
      )
    : t('Something went wrong. Try again.', 'Algo ha fallado. Inténtalo de nuevo.');
}
