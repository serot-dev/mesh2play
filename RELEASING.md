**English** · [Español](RELEASING.es.md)

# Releasing Mesh2Play

For whoever maintains this repository. To use the library, or to send a change, none of this is needed: see the [docs](docs/index.md) and [CONTRIBUTING](CONTRIBUTING.md).

## Releasing a version

The release number lives in the root `package.json` and must match every package (and its `@mesh2play/*` dependencies), `VERSION` in `packages/core/src/version.ts`, `App::VERSION` in the PHP hub, the Rust crate, the C# bindings, the READMEs and the newest `CHANGELOG.md` entry: `npm run docs:check` lists any place that differs.

1. Change the number everywhere `npm run docs:check` asks, and move "Unreleased" to the new version in `CHANGELOG.md`.
2. `npm run check`, then push to `main`.
3. When its checks are green, push the version's tag: `git tag v<version>`, then `git push origin v<version>`. There is nothing to create by hand on GitHub.

`.github/workflows/release.yml` then checks that the tag matches the version, runs the checks, publishes the packages that are not `private` on npm with provenance and creates the release, with its notes from `CHANGELOG.md` and `mesh2play-hub-php-<version>.zip` (the PHP hub without its tests, ready to upload) and `platform-race-<version>.zip` (the game on its own) attached. It needs no stored token: on npmjs.com, each package trusts this repository and `release.yml` (package → Settings → Trusted Publisher → GitHub Actions).

**A new package** must be published once by hand before it can trust the workflow: with the version raised and the checks passed, `npm login`, `npm run build` and `npm publish -w packages/<name> --access public`; then the tag. Give it its Trusted Publisher right before its next release, with `npm publish` among the allowed actions: npm drops one that publishes nothing within two days. The workflow leaves alone what npm has already.

**A package that goes** is deleted from npm once the version without it is out: `npm unpublish @mesh2play/<old> --force`, first those that depend on others, and also the old versions of a package that stays if they need it (`npm unpublish @mesh2play/hub@<version>`). npm allows it when no public package depends on it, it had fewer than 300 downloads in the last week and it has one owner; otherwise, `npm deprecate "@mesh2play/<old>@*" "It is in @mesh2play/<new> now"`. It cannot be undone, and a version deleted is never published again.

## Publishing the docs

On GitHub, `.github/workflows/docs.yml` publishes the site on GitHub Pages at `https://<owner>.github.io/<repository>/` on every push to `main` (turn it on once: Settings → Pages → Source: GitHub Actions); it takes the address from the repository. Elsewhere, `SITE_URL=https://your-docs-domain npm run docs:build` builds the site into `docs/.vitepress/dist` with a `sitemap.xml`, a `robots.txt`, canonical links and full addresses for the image shared links show. Without `SITE_URL` the site builds the same, without those. Under a sub-path, also set `DOCS_BASE` (e.g. `/mesh2play/`).

## Temporary dependency overrides

`package.json` → `overrides` holds fixes for dependencies that are behind. Each one is listed in `scripts/check-overrides.mjs` with why it is there and when it can go, and `npm run docs:check` fails, with the steps to remove it, as soon as one is no longer needed. Today:

- **`typedoc` → `minimatch` 11**, through the adapter in `scripts/minimatch-for-typedoc/` (see its README): until `typedoc` depends on `minimatch` 11.
- **`vitepress` → `vite` 6**: until `vitepress` depends on `vite` 6 (vite 5's `esbuild` lets any website read the dev server).

Add a new override only together with its entry there.
