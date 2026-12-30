// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * The drawings of the docs, each written once with its texts in English and in Spanish.
 * In a page: `<Drawing name="mesh" />`. For the READMEs, `scripts/drawings.mjs` writes the few they show
 * to `docs/public/drawings`. One drawing, one idea; fewer than ten boxes.
 */
import { render } from './kit.mjs';
import { understand } from './understand.mjs';
import { build } from './build.mjs';
import { run } from './run.mjs';

export const drawings = { ...understand, ...build, ...run };

/** A drawing as SVG. `alone`: with its own colours, to be a file on its own. */
export function drawing(name, lang, alone = false) {
  const d = drawings[name];
  if (!d) throw new Error(`no drawing called ${name}`);
  return render(name, lang, d, alone);
}
