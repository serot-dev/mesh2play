**English** · [Español](README.es.md)

# Mesh2Play hub — PHP edition

The Mesh2Play anchor hub (the anchor of Anchored Mesh) for any low-cost web hosting (cPanel, Plesk, DirectAdmin…). Same HTTP API v1 as `@mesh2play/hub` and verified by the same conformance suite. No Composer, no build step.

Tested with the conformance suite on **MariaDB 10/11, PostgreSQL 16 and SQLite**.

**Requirements**: PHP ≥ 8.3 (8.4+ recommended), extensions `sodium`, `pdo` + a driver (`pdo_mysql`, `pdo_pgsql` or `pdo_sqlite`), `openssl`, `mbstring`. APCu is used for rate limiting when available. With MySQL or MariaDB, a binary log in `STATEMENT` format (not the default in either) does not work: use `ROW` or `MIXED`.

## Install

1. Upload this folder (e.g. as the root of `api.mygame.com`). Prefer pointing the document root at `public/`; otherwise the root `.htaccess` routes requests and blocks `src/`, `data/` and `config.php`.
2. Open `/install.php` (or run `php public/install.php --dsn="mysql:host=localhost;dbname=game;charset=utf8mb4" --db-user=u --db-pass=p --origin=https://mygame.com`).
3. Keep the admin token it prints and **delete `public/install.php`**.
4. `GET /v1/health` must answer `{"ok":true,...}`.

Tested under Apache 2.4 with `mod_php` and the root `.htaccess` (the whole conformance suite and the hostile-input suites pass; `config.php`, `data/`, `src/` and `.htaccess` answer 403). Apache refuses an encoded slash (`%2F`) or broken percent-encoding in a path with its own 404/400 page before PHP runs; `HubClient` reads such pages by their status (`not_found`, `bad_request`). On nginx + PHP-FPM, point the root at `public/` and send every request to `index.php` (a tested server block is in the hub guide); nginx refuses headers over 8 KiB with its own 400 page, which `HubClient` reads as `bad_request`.

To upgrade, upload the new files over the old ones and keep `config.php` (the whole folder, `public/` and `src/Parts/` too): the first request migrates the database (workers take turns). Schema 16 converts MySQL/MariaDB tables to `utf8mb4_bin` once; on a large database, do it at a quiet hour.

## Configuration

Everything is in `config.php`, which the installer writes: `dsn`, `db_user` and `db_pass` (the database), and the options of the hub. **Each one, with its default, is in [Configure the hub](https://serot-dev.github.io/mesh2play/guide/hub-settings)**: the same ones the Node hub has, written `like_this`. The first to look at:

| Key | |
|---|---|
| `secret` | Signs sessions and seals loot. The installer makes it: keep it secret, and do not change it |
| `allowed_origins` | The addresses of your pages, for the browser |
| `room_types` | The rooms people may open: how many, and who gets in |
| `committee_value_per_hour` | What people may win together in an hour. `0`, the default: nothing |
| `trusted_ip_headers` | Behind Cloudflare, `['CF-Connecting-IP']`; behind your own proxy, `['X-Forwarded-For']`. Only when the hub can be reached through it alone |

## Layout

```
public/index.php     front controller
public/install.php   installer (delete after use)
src/App.php          how a request comes in and goes out
src/Parts/           each topic, with its routes: accounts, rooms, receipts, economy…
src/Canonical.php    canonical JSON + Ed25519 (compatible with @mesh2play/core)
src/Db.php           PDO wrapper, schema and automatic migrations (MySQL, PostgreSQL, SQLite)
src/Economy.php      holdings, shop, trades, market, container contents, entitlements, orders (atomic, race-safe)
src/Payments.php     Stripe Checkout + signed webhooks, generic signed webhook
src/Jwt.php          Google ID token verification (RS256)
```

## Test it

```bash
M2P_CONFIG=/tmp/hub/config.php php public/install.php --dsn="sqlite:/tmp/hub/hub.db"
M2P_CONFIG=/tmp/hub/config.php php -S 127.0.0.1:8787 public/index.php
# from the monorepo root:
M2P_PHP_HUB=http://127.0.0.1:8787 M2P_PHP_ADMIN=<token> npx vitest run packages/hub
```

Step by step: [Install the hub](https://serot-dev.github.io/mesh2play/guide/hub). If something fails: [When something fails](https://serot-dev.github.io/mesh2play/guide/troubleshooting).

---

Mesh2Play 0.5.0 · developed by Serot.Dev · MIT License
