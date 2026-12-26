// Mesh2Play — developed by Serot.Dev — MIT License
// English and Spanish. The page language comes from `?lang=en|es` (the docs always pass it), else
// from the player's choice on the settings screen, else from the browser.
const q = new URLSearchParams(location.search);
const KEY = 'm2p.platformer.lang';
const saved = (() => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
})();
const wanted = q.get('lang') ?? saved;

/** The language of every text on the page. */
export const lang: 'en' | 'es' =
  wanted === 'es' || (wanted !== 'en' && navigator.language.startsWith('es')) ? 'es' : 'en';

/** Changes the language for good (saved on this device) and reloads the page in it. */
export function setLanguage(to: 'en' | 'es'): void {
  try {
    localStorage.setItem(KEY, to);
  } catch {
    // Storage blocked: the language still changes for this visit through the address.
  }
  const url = new URL(location.href);
  url.searchParams.set('lang', to);
  location.replace(url);
}

/** Picks the English or the Spanish text. */
export const t = (en: string, es: string): string => (lang === 'es' ? es : en);

/** Ordinal position: "1st" / "1.º". */
export const ordinal = (n: number): string => {
  if (lang === 'es') return `${n}.º`;
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return `${n}${teen ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;
};

/** Seconds with one decimal (or `decimals`), in the page's style ("29.9 s" / "29,9 s"). */
export const seconds = (ticks: number, hz: number, decimals = 1): string => {
  const s = (ticks / hz).toFixed(decimals);
  return `${lang === 'es' ? s.replace('.', ',') : s} s`;
};
