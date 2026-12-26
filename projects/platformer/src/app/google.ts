// Mesh2Play — developed by Serot.Dev — MIT License
// "Sign in with Google", on hubs that have it (`googleClientId`). Google draws its own button, from a
// script that is asked for only when a screen with the button opens; without it (blocked, no
// connection) the screen simply has no button.
import { lang, t } from './i18n';

/** What the game uses of Google's script. */
interface Google {
  accounts: {
    id: {
      initialize(o: { client_id: string; callback: (r: { credential: string }) => void }): void;
      renderButton(el: HTMLElement, o: Record<string, unknown>): void;
    };
  };
}

let script: Promise<Google> | null = null;
const google = (): Promise<Google> =>
  (script ??= new Promise<Google>((resolve, reject) => {
    const el = document.createElement('script');
    el.src = 'https://accounts.google.com/gsi/client';
    el.async = true;
    el.onload = () => resolve((globalThis as unknown as { google: Google }).google);
    el.onerror = () => {
      script = null; // asked for again the next time
      el.remove();
      reject(new Error('no Google button'));
    };
    document.head.appendChild(el);
  }));

/** Adds Google's button to a screen, under a line that says "or"; `done` gets the credential to give the hub. */
export async function googleButton(host: HTMLElement, clientId: string, done: (credential: string) => void): Promise<void> {
  try {
    const { id } = (await google()).accounts;
    if (!host.isConnected) return;
    const box = document.createElement('div');
    box.className = 'google';
    box.innerHTML = `<p class="hint">${t('or', 'o')}</p><div></div>`;
    host.appendChild(box);
    id.initialize({ client_id: clientId, callback: (r) => box.isConnected && done(r.credential) });
    id.renderButton(box.querySelector('div')!, { theme: 'filled_black', shape: 'pill', text: 'continue_with', locale: lang });
  } catch {
    // No button: the other ways in are there.
  }
}
