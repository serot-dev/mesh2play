[English](RELEASING.md) · **Español**

# Publicar Mesh2Play

Para quien mantiene este repositorio. Para usar la librería, o para mandar un cambio, nada de esto hace falta: mira la [documentación](docs/es/index.md) y [CONTRIBUTING](CONTRIBUTING.md).

## Publicar una versión

El número de versión está en el `package.json` raíz y debe coincidir en cada paquete (y en sus dependencias `@mesh2play/*`), en `VERSION` (que exportan `@mesh2play/core` y `mesh2play`), en `App::VERSION` del hub PHP, en el crate de Rust, en los bindings de C#, en los README y en la entrada más reciente de `CHANGELOG.md`: `npm run docs:check` lista cualquier sitio que no coincida.

1. Cambia el número donde pida `npm run docs:check` y mueve «Unreleased» a la nueva versión en `CHANGELOG.md`.
2. `npm run check` y sube los cambios a `main`.
3. Cuando sus comprobaciones estén en verde, sube la etiqueta de la versión: `git tag v<versión>` y `git push origin v<versión>`. En GitHub no hay que crear nada a mano.

Entonces `.github/workflows/release.yml` comprueba que la etiqueta coincide con la versión, pasa las comprobaciones, publica en npm con procedencia los paquetes que no son `private` y crea la release, con sus notas de `CHANGELOG.md` y adjuntos `mesh2play-hub-php-<versión>.zip` (el hub PHP sin sus tests, listo para subir) y `platform-race-<versión>.zip` (el juego por su cuenta). No necesita ningún token guardado: en npmjs.com cada paquete confía en este repositorio y en `release.yml` (paquete → Settings → Trusted Publisher → GitHub Actions).

**Un paquete nuevo** hay que publicarlo una vez a mano antes de que pueda confiar en el workflow: con la versión subida y las comprobaciones pasadas, `npm login`, `npm run build` y `npm publish -w packages/<nombre> --access public`; después, la etiqueta. Dale su Trusted Publisher justo antes de su siguiente versión, con `npm publish` entre las acciones permitidas: npm quita el que no publica nada en dos días. El workflow no toca lo que npm ya tiene.

**Un paquete que desaparece** se borra de npm cuando ya ha salido la versión sin él: `npm unpublish @mesh2play/<viejo> --force`, primero los que dependen de otros, y también las versiones viejas de un paquete que sigue si lo necesitan (`npm unpublish @mesh2play/hub@<versión>`). npm lo permite si ningún paquete público depende de él, tuvo menos de 300 descargas en la última semana y tiene un solo dueño; si no, `npm deprecate "@mesh2play/<viejo>@*" "It is in @mesh2play/<nuevo> now"`. No se puede deshacer, y una versión borrada no se vuelve a publicar nunca.

## Publicar la documentación

En GitHub, `.github/workflows/docs.yml` publica la web en GitHub Pages, en `https://<dueño>.github.io/<repositorio>/`, con cada push a `main` (se activa una vez: Settings → Pages → Source: GitHub Actions); toma la dirección del repositorio. En otro sitio, `SITE_URL=https://tu-dominio-de-docs npm run docs:build` construye la web en `docs/.vitepress/dist` con un `sitemap.xml`, un `robots.txt`, enlaces canónicos y direcciones completas para la imagen que enseñan los enlaces compartidos. Sin `SITE_URL` la web se construye igual, sin eso. Bajo una subruta, pon también `DOCS_BASE` (por ejemplo `/mesh2play/`).

## Overrides temporales de dependencias

`package.json` → `overrides` guarda arreglos para dependencias que van con retraso. Cada uno está en `scripts/check-overrides.mjs` con por qué está y cuándo puede irse, y `npm run docs:check` falla, con los pasos para quitarlo, en cuanto deja de hacer falta:

- **`typedoc` → `minimatch` 11**, mediante el adaptador de `scripts/minimatch-for-typedoc/` (su README lo explica): hasta que `typedoc` dependa de `minimatch` 11.
- **`vitepress` → `vite` 6**: hasta que `vitepress` dependa de `vite` 6 (el `esbuild` de vite 5 deja que cualquier web lea el servidor de desarrollo).

Añade un override nuevo solo junto con su entrada allí.
