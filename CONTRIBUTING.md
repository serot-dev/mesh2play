# Contributing to Mesh2Play

Thanks for helping! The full guide is in `docs/guide/contributing.md` (Spanish: `docs/es/guide/contributing.md`). The essentials:

1. `npm install`
2. Create a branch: `git checkout -b feat/my-improvement`
3. Write code with tests in `packages/<package>/test`.
4. `npm run check` must pass (types, lint, tests, build, examples).
5. Add your change to `CHANGELOG.md` under "Unreleased".
6. Open a pull request explaining what and why.

Commits follow [Conventional Commits](https://www.conventionalcommits.org/): `feat(rules): …`, `fix(net): …`, `docs: …`.

## Publishing the docs

On GitHub, `.github/workflows/docs.yml` publishes the site on GitHub Pages at `https://<owner>.github.io/<repository>/` on every push to `main` (turn it on once: Settings → Pages → Source: GitHub Actions); it takes the address from the repository. Elsewhere, `SITE_URL=https://your-docs-domain npm run docs:build` builds the site into `docs/.vitepress/dist` with a `sitemap.xml`, a `robots.txt`, canonical links and full addresses for the image shared links show. Without `SITE_URL` the site builds the same, without those. Under a sub-path, also set `DOCS_BASE` (e.g. `/mesh2play/`).

## Releasing a version

The release number lives in the root `package.json` and must match every package (and its `@mesh2play/*` dependencies), `VERSION` in `packages/core/src/version.ts`, `App::VERSION` in the PHP hub, `native/core/Cargo.toml`, the C# bindings, the READMEs and the newest `CHANGELOG.md` entry. `npm run docs:check` lists any place that differs (`scripts/check-version.mjs`); each bundle gets the number in its header from `tsup.config.mjs`.

## Temporary dependency overrides

`package.json` → `overrides` holds fixes for dependencies that are behind. Each one is listed in `scripts/check-overrides.mjs` with why it is there and when it can go, and `npm run docs:check` fails, with the steps to remove it, as soon as one is no longer needed. Today:

- **`typedoc` → `minimatch` 11**, through the adapter in `scripts/minimatch-for-typedoc/` (see its README): until `typedoc` depends on `minimatch` 11.
- **`vitepress` → `vite` 6**: until `vitepress` depends on `vite` 6 (vite 5's `esbuild` lets any website read the dev server).

Add a new override only together with its entry there.

