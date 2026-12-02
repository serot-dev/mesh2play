// Mesh2Play — developed by Serot.Dev — MIT License
// English and Spanish. The page language comes from `?lang=en|es` (the docs always pass it), else
// from the browser.
const q = new URLSearchParams(location.search);

/** The language of every text on the page. */
export const lang: 'en' | 'es' =
  q.get('lang') === 'es' || (!q.has('lang') && navigator.language.startsWith('es')) ? 'es' : 'en';

/** Picks the English or the Spanish text. */
export const t = (en: string, es: string): string => (lang === 'es' ? es : en);

/** Ordinal position: "1st" / "1.º". */
export const ordinal = (n: number): string => {
  if (lang === 'es') return `${n}.º`;
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return `${n}${teen ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;
};

/** Seconds with one decimal, in the page's style ("29.9 s" / "29,9 s"). */
export const seconds = (ticks: number, hz: number): string => {
  const s = (ticks / hz).toFixed(1);
  return `${lang === 'es' ? s.replace('.', ',') : s} s`;
};
