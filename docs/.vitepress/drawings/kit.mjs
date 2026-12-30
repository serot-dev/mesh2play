// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * What the drawings of the docs are made with. Every drawing is 360 wide, so its letters read on a
 * phone, and says the same with the same colour: people (blue), trust — signatures and the anchor
 * hub — (amber), what goes wrong (red), and what is optional with a dashed line.
 *
 * Every text is `[English, Spanish]`. One that does not fit where it goes throws, so a longer
 * translation is seen when the docs are built and not on somebody's phone.
 */
export const WIDTH = 360;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** About how wide a text is: enough to tell one that does not fit. */
const wide = (s, size, bold) => s.length * size * (bold ? 0.56 : 0.52);

/** The pens for one language. */
export function pens(lang) {
  const say = (t) => (Array.isArray(t) ? (lang === 'es' && t[1]) || t[0] : t);

  /** A line of text; `max` is the width it has. */
  const text = (x, y, t, { size = 12, k = 'soft', bold = false, anchor = 'middle', max } = {}) => {
    const s = say(t);
    const room = max ?? (anchor === 'middle' ? 2 * Math.min(x, WIDTH - x) : anchor === 'start' ? WIDTH - x : x);
    if (wide(s, size, bold) > room) throw new Error(`drawing: "${s}" (${Math.round(wide(s, size, bold))}) does not fit in ${Math.round(room)}`);
    return `<text x="${x}" y="${y}" class="t-${k}" text-anchor="${anchor}" font-size="${size}"${bold ? ' font-weight="600"' : ''}>${esc(s)}</text>`;
  };

  /** A box with a title and up to three lines under it. */
  const box = (x, y, w, h, title, lines = [], { k = 'plain', dashed = false } = {}) => {
    const all = lines.length ? (Array.isArray(lines[0]) ? lines : [lines]) : [];
    const top = y + h / 2 - (all.length * 15) / 2 + 4.5;
    return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" class="b-${k}${dashed ? ' dashed' : ''}"/>`
      + text(x + w / 2, top, title, { size: 13, k: k === 'plain' ? 'strong' : k, bold: true, max: w - 6 })
      + all.map((l, i) => text(x + w / 2, top + 16 + i * 15, l, { size: 11.5, max: w - 6 })).join('');
  };

  /** A group with its name on top. */
  const area = (x, y, w, h, title, { k = 'player', dashed = false } = {}) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="14" class="a-${k}${dashed ? ' dashed' : ''}"/>` + text(x + w / 2, y + 19, title, { size: 13, k, bold: true, max: w - 10 });

  /** A person (a player, whoever uses the app), with a name under it. */
  const person = (x, y, name, { k = 'player', r = 15, dashed = false, inside = '' } = {}) =>
    `<circle cx="${x}" cy="${y}" r="${r}" class="b-${k}${dashed ? ' dashed' : ''}"/>`
    + (inside ? `<text x="${x}" y="${y + 4.5}" class="t-${k}" text-anchor="middle" font-size="13" font-weight="600">${esc(say(inside))}</text>` : `<circle cx="${x}" cy="${y - r * 0.25}" r="${r * 0.27}" class="f-${k}"/><path d="M${x - r * 0.48} ${y + r * 0.55}a${r * 0.48} ${r * 0.42} 0 0 1 ${r * 0.96} 0z" class="f-${k}"/>`)
    + (name ? text(x, y + r + 14, name, { size: 11.5 }) : '');

  /** A line, with a head at its end unless `head: false`. */
  const arrow = (x1, y1, x2, y2, { k = 'soft', dashed = false, head = true, both = false } = {}) =>
    `<path d="M${x1} ${y1}L${x2} ${y2}" class="l-${k}${dashed ? ' dashed' : ''}"${head ? ` marker-end="url(#ID-${k})"` : ''}${both ? ` marker-start="url(#ID-${k})"` : ''}/>`;
  const line = (x1, y1, x2, y2, o = {}) => arrow(x1, y1, x2, y2, { ...o, head: false });

  /** A cross over what is cut or gone. */
  const cross = (x, y, r = 8) => `<path d="M${x - r} ${y - r}L${x + r} ${y + r}M${x + r} ${y - r}L${x - r} ${y + r}" class="l-bad thick"/>`;
  const dot = (x, y, r = 4, k = 'player') => `<circle cx="${x}" cy="${y}" r="${r}" class="f-${k}"/>`;
  const ring = (x, y, r, k = 'player') => `<circle cx="${x}" cy="${y}" r="${r}" class="l-${k} dashed"/>`;
  /** A step: its number in a circle, what happens, and a line of detail. */
  const step = (y, n, title, detail, { k = 'player' } = {}) =>
    `<circle cx="24" cy="${y}" r="13" class="b-${k}"/><text x="24" y="${y + 4.5}" class="t-${k}" text-anchor="middle" font-size="13" font-weight="600">${n}</text>`
    + text(48, y - 2, title, { size: 13, k: 'strong', bold: true, anchor: 'start' }) + (detail ? text(48, y + 14, detail, { size: 11.5, anchor: 'start' }) : '');
  /** `n` steps down the page, each joined to the next. */
  const steps = (y, list) => list.map(([title, detail, k], i) => (i < list.length - 1 ? arrow(24, y + i * 50 + 15, 24, y + (i + 1) * 50 - 15) : '') + step(y + i * 50, i + 1, title, detail, { k })).join('');

  return { say, text, box, area, person, arrow, line, cross, dot, ring, step, steps };
}

const KINDS = ['soft', 'player', 'trust', 'bad'];
/** The colours, by the theme's variables on the web and by the system's theme in a file on its own. */
const LIGHT = { player: '#135e96', trust: '#8a5200', bad: '#b3261e', strong: '#1f2328', soft: '#59616b', bg: '#ffffff', player2: '#e8f1f8', trust2: '#fbf0dd', bad2: '#fbe9e7', plain: '#aab2bc' };
const DARK = { player: '#5ed6f0', trust: '#f2bd64', bad: '#ff8a80', strong: '#e9edf2', soft: '#a7b0bb', bg: '#1b1b1f', player2: '#16303a', trust2: '#3a2e17', bad2: '#3f211f', plain: '#5b6470' };
const vars = (c) => Object.entries(c).map(([k, v]) => `--d-${k}:${v}`).join(';');
export const COLORS = { light: vars(LIGHT), dark: vars(DARK) };

/** How each class is drawn, inside `at` (the drawing). */
export const styles = (at) => [
  `${at} text{font-family:Inter,ui-sans-serif,system-ui,sans-serif}`,
  ...['strong', 'soft', 'player', 'trust', 'bad'].map((k) => `${at} .t-${k}{fill:var(--d-${k})}`),
  `${at} .t-plain{fill:var(--d-strong)}`,
  `${at} .b-soft{fill:var(--d-bg);stroke:var(--d-plain);stroke-width:1.4}`,
  ...['player', 'trust', 'bad'].flatMap((k) => [`${at} .b-${k}{fill:var(--d-bg);stroke:var(--d-${k});stroke-width:1.4}`, `${at} .a-${k}{fill:var(--d-${k}2);stroke:var(--d-${k});stroke-width:1}`, `${at} .f-${k}{fill:var(--d-${k})}`]),
  `${at} .b-plain,${at} .a-plain{fill:var(--d-bg);stroke:var(--d-plain);stroke-width:1.2}`,
  `${at} .f-soft{fill:var(--d-plain)}`,
  ...KINDS.map((k) => `${at} .l-${k}{fill:none;stroke:var(--d-${k});stroke-width:1.5}`),
  `${at} .thick{stroke-width:3;stroke-linecap:round}`,
  `${at} .dashed{stroke-dasharray:5 4}`,
].join('');

/** The whole SVG. `alone`: with its own colours, for a file (a README); else the page's. */
export function render(name, lang, d, alone) {
  const p = pens(lang);
  const id = `d-${name}`;
  const at = `.${id}`;
  const heads = KINDS.map((k) => `<marker id="${id}-${k}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M2 1L8 5L2 9" class="l-${k}"/></marker>`).join('');
  const style = alone ? `<style>${at}{${COLORS.light}}@media(prefers-color-scheme:dark){${at}{${COLORS.dark}}}${styles(at)}</style><rect width="${WIDTH}" height="${d.h}" rx="12" style="fill:var(--d-bg)"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" class="${id}" viewBox="0 0 ${WIDTH} ${d.h}" role="img" aria-labelledby="${id}-t ${id}-x"${alone ? ` width="${Math.round(WIDTH * 1.4)}"` : ''}><title id="${id}-t">${esc(p.say(d.title))}</title><desc id="${id}-x">${esc(p.say(d.says))}</desc>${style}<defs>${heads}</defs>${d.draw(p).replaceAll('#ID-', `#${id}-`)}</svg>`;
}
