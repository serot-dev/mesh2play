# Temporary adapter: minimatch 11 for typedoc

**Delete this folder once `typedoc` depends on `minimatch` 11 or newer.** `npm run docs:check` checks it on every run (`scripts/check-overrides.mjs`) and fails, with these steps, on the day it is no longer needed.

- **Why:** `typedoc` 0.28 (its latest version in November 2026) depends on `minimatch` 10, which has a denial-of-service advisory on crafted globs ([GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249)). It only runs in `npm run docs:api`, on our own files, but `npm audit` reported it. `minimatch` 11 fixes it but made `matchOne()` private, and `typedoc` calls it in one place; `index.js` gives it back on top of `minimatch` 11.
- **How it is wired:** `package.json` → `"overrides": { "typedoc": { "minimatch": "file:../../scripts/minimatch-for-typedoc" } }` (the path is relative to `node_modules/typedoc`), plus `minimatch` 11 as a devDependency, which `index.js` imports.
- **To remove:** delete this folder, the `typedoc` entry in `overrides` and (if nothing else needs it) the `minimatch` devDependency; run `npm install`, `npm audit` (0 vulnerabilities) and `npm run docs:api` (the output should not change).

---

# Adaptador temporal: minimatch 11 para typedoc

**Borra esta carpeta cuando `typedoc` dependa de `minimatch` 11 o posterior.** `npm run docs:check` lo comprueba en cada ejecución (`scripts/check-overrides.mjs`) y falla, con estos pasos, el día que ya no haga falta.

- **Por qué:** `typedoc` 0.28 (su última versión en noviembre de 2026) depende de `minimatch` 10, que tiene un aviso de denegación de servicio con patrones manipulados ([GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249)). Solo se ejecuta en `npm run docs:api`, sobre nuestros propios archivos, pero `npm audit` lo avisaba. `minimatch` 11 lo corrige pero hizo privado `matchOne()`, y `typedoc` lo llama en un sitio; `index.js` se lo devuelve sobre `minimatch` 11.
- **Cómo está conectado:** `package.json` → `"overrides": { "typedoc": { "minimatch": "file:../../scripts/minimatch-for-typedoc" } }` (la ruta es relativa a `node_modules/typedoc`), y `minimatch` 11 como devDependency, que importa `index.js`.
- **Para quitarlo:** borra esta carpeta, la entrada `typedoc` de `overrides` y (si nada más la usa) la devDependency `minimatch`; ejecuta `npm install`, `npm audit` (0 vulnerabilidades) y `npm run docs:api` (el resultado no debería cambiar).
