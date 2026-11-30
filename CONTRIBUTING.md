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

The release number lives in the root `package.json` and must match every package (and its `@mesh2play/*` dependencies), `VERSION` in `packages/core/src/version.ts`, `App::VERSION` in the PHP hub, the Rust crate, the C# bindings, the READMEs and the newest `CHANGELOG.md` entry: `npm run docs:check` lists any place that differs.

1. Change the number everywhere `npm run docs:check` asks, and move "Unreleased" to the new version in `CHANGELOG.md`.
2. `npm run check`, then push to `main`.
3. On GitHub, create a release with the tag `v<version>` (e.g. `v0.3.1`) and publish it.

`.github/workflows/release.yml` then checks that the tag matches the version, runs the checks, publishes the 12 packages on npm with provenance and attaches `mesh2play-hub-php-<version>.zip` (the PHP hub without its tests, ready to upload) to the release. It needs no stored token: on npmjs.com, each package trusts this repository and `release.yml` (package → Settings → Trusted Publisher → GitHub Actions). A new package must be published once by hand (`npm publish -w packages/<name> --access public`) before it can trust the workflow.

## Temporary dependency overrides

`package.json` → `overrides` holds fixes for dependencies that are behind. Each one is listed in `scripts/check-overrides.mjs` with why it is there and when it can go, and `npm run docs:check` fails, with the steps to remove it, as soon as one is no longer needed. Today:

- **`typedoc` → `minimatch` 11**, through the adapter in `scripts/minimatch-for-typedoc/` (see its README): until `typedoc` depends on `minimatch` 11.
- **`vitepress` → `vite` 6**: until `vitepress` depends on `vite` 6 (vite 5's `esbuild` lets any website read the dev server).

Add a new override only together with its entry there.

