// ─────────────────────────────────────────────────────────────────────────────────────────────
// TEMPORARY ADAPTER: delete this folder once typedoc depends on minimatch 11 or newer.
// `npm run docs:check` (scripts/check-overrides.mjs) fails with the steps the day that happens.
//
// Why: typedoc 0.28 (its latest version, 2026-11) depends on minimatch 10, which has a denial-of-
// service advisory on crafted globs (GHSA-g3hv-75wg-m249, fixed in minimatch 11.0.1). It only
// affects `npm run docs:api` on our own files, but it made `npm audit` report 4 advisories.
// minimatch 11 made matchOne() private, and typedoc calls it in one place
// (dist/node-utils.js, glob() → shouldRecurse):
//     mini.set.some((row) => mini.matchOne(childPath, row, /* partial */ true))
// which is the same as `mini.match(childPath.join('/'), true)` for the patterns typedoc builds.
//
// How it is wired: package.json → "overrides": { "typedoc": { "minimatch": "file:../../scripts/
// minimatch-for-typedoc" } } (the path is relative to node_modules/typedoc), and this file uses
// the root's own minimatch 11 (a devDependency).
//
// To remove: delete this folder, the "typedoc" entry in "overrides", and the `minimatch`
// devDependency if nothing else needs it; then `npm install`, `npm audit` and
// `npm run docs:api` (the output should not change). See README.md here.
// ─────────────────────────────────────────────────────────────────────────────────────────────
export * from 'minimatch';
import { Minimatch as Base } from 'minimatch';

export class Minimatch extends Base {
  /** The partial match typedoc 0.28 asks for; `_row` is redundant because it tries every row. */
  matchOne(file, _row, partial = false) {
    return this.match(Array.isArray(file) ? file.join('/') : file, partial);
  }
}
