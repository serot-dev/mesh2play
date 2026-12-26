// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * `mesh2play/i18n`: the texts of a page in several languages, on top of i18next (`npm i i18next`).
 * Apart, so that only pages that use it carry i18next.
 * @packageDocumentation
 */
import i18next, { type i18n as I18nInstance, type Resource } from 'i18next';

/** Options for `createI18n`. */
export interface I18nOptions {
  /** Translations: `{ en: { translation: {...} }, es: { translation: {...} } }`. */
  resources: Resource;
  /** Fallback language when a key is missing (default: the first in `resources`). */
  fallback?: string;
  /** Initial language. If omitted, detected from `localStorage` or the browser. */
  language?: string;
  /** `localStorage` key to remember the choice (default 'mesh2play.lang'). */
  storageKey?: string;
}

/** Picks the best supported language from the browser's preferences. */
export function detectLanguage(
  supported: readonly string[],
  preferred: readonly string[] = globalThis.navigator?.languages ?? [],
): string | undefined {
  for (const p of preferred) {
    const lang = p.toLowerCase();
    const exact = supported.find((s) => s.toLowerCase() === lang);
    if (exact) return exact;
    const base = supported.find((s) => s.toLowerCase() === lang.split('-')[0]);
    if (base) return base;
  }
  return undefined;
}

/**
 * Ready-to-use translation system (on top of i18next).
 * The server sends KEYS (`'loot.picked'`) and the client translates them, so
 * the whole game is multilingual without touching game logic.
 *
 * @example
 * ```ts
 * const i18n = await createI18n({ resources: { en: { translation: en }, es: { translation: es } } });
 * i18n.t('loot.picked', { item: i18n.t('item.sword') });
 * await setLanguage(i18n, 'es');
 * ```
 */
export async function createI18n(o: I18nOptions): Promise<I18nInstance> {
  const supported = Object.keys(o.resources);
  const key = o.storageKey ?? 'mesh2play.lang';
  let stored: string | undefined;
  try {
    stored = globalThis.localStorage?.getItem(key) ?? undefined;
  } catch {
    stored = undefined;
  }
  const lng =
    o.language ?? (stored && supported.includes(stored) ? stored : detectLanguage(supported)) ?? o.fallback ?? supported[0];
  const inst = i18next.createInstance();
  await inst.init({
    resources: o.resources,
    lng,
    fallbackLng: o.fallback ?? supported[0],
    interpolation: { escapeValue: false }, // rendering uses textContent, not HTML
    returnNull: false,
  });
  inst.on('languageChanged', (l) => {
    try {
      globalThis.localStorage?.setItem(key, l);
    } catch {
      /* storage unavailable */
    }
    setPageLanguage(inst, l);
  });
  // The page's language from the start, not only after a change (screen readers, hyphenation).
  if (inst.language) setPageLanguage(inst, inst.language);
  return inst;
}

/**
 * `<html lang>` for screen readers and hyphenation, and `<html dir>`: Arabic, Hebrew, Persian and
 * Urdu pages are laid out right to left (they stayed left to right).
 */
function setPageLanguage(inst: I18nInstance, l: string): void {
  if (!globalThis.document) return;
  document.documentElement.lang = l;
  document.documentElement.dir = inst.dir(l);
}

/** Switches language (and remembers it). */
export const setLanguage = (i18n: I18nInstance, lang: string): Promise<unknown> => i18n.changeLanguage(lang);

/**
 * Translates every element with `data-i18n="key"` inside `root`, and the attributes named by
 * `data-i18n-placeholder`, `data-i18n-aria-label`, `data-i18n-title` and `data-i18n-alt`: what a
 * screen reader says for an icon button stayed in the original language.
 * Handy for HTML menus (login, settings…).
 */
export function translateDom(i18n: I18nInstance, root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
    el.textContent = i18n.t(el.dataset.i18n!);
  });
  for (const [data, attr] of [['i18nPlaceholder', 'placeholder'], ['i18nAriaLabel', 'aria-label'], ['i18nTitle', 'title'], ['i18nAlt', 'alt']] as const) {
    const sel = `[data-${data.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}]`;
    root.querySelectorAll<HTMLElement>(sel).forEach((el) => el.setAttribute(attr, i18n.t(el.dataset[data]!)));
  }
}
