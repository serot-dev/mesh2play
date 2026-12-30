# Contributing to Mesh2Play

Thanks for helping! The full guide is in [docs/guide/contributing.md](docs/guide/contributing.md) ([Spanish](docs/es/guide/contributing.md)). The essentials:

1. `npm install`
2. Create a branch: `git checkout -b feat/my-improvement`
3. Write code with tests in `packages/<package>/test`.
4. `npm run check` must pass (types, lint, unused code, tests, build, examples).
5. Add your change to `CHANGELOG.md` under "Unreleased".
6. Open a pull request explaining what and why.

Commits follow [Conventional Commits](https://www.conventionalcommits.org/): `feat(hub): …`, `fix(weave): …`, `docs: …`.

Publishing a version, the docs site and the temporary dependency overrides are the maintainers' part: [RELEASING.md](RELEASING.md).
