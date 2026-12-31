[English](README.md) · **Español**

# Hub de Mesh2Play: edición PHP

El hub ancla de Mesh2Play (el ancla de Anchored Mesh) para cualquier hosting web económico (cPanel, Plesk, DirectAdmin…). La misma API HTTP v1 que `@mesh2play/hub`, comprobada con la misma suite de conformidad. Sin Composer y sin nada que compilar.

Probado con la suite de conformidad en **MariaDB 10/11, PostgreSQL 16 y SQLite**.

**Requisitos**: PHP ≥ 8.3 (se recomienda 8.4 o posterior), extensiones `sodium`, `pdo` y un controlador (`pdo_mysql`, `pdo_pgsql` o `pdo_sqlite`), `openssl` y `mbstring`. Si hay APCu, se usa para los límites de peticiones. Con MySQL o MariaDB, un registro binario en formato `STATEMENT` (no es el de serie en ninguno) no sirve: usa `ROW` o `MIXED`.

## Instalar

1. Sube esta carpeta (por ejemplo, como raíz de `api.mijuego.com`). Mejor si la raíz de la web apunta a `public/`; si no, el `.htaccess` de la raíz dirige las peticiones y bloquea `src/`, `data/` y `config.php`.
2. Abre `/install.php` (o ejecuta `php public/install.php --dsn="mysql:host=localhost;dbname=juego;charset=utf8mb4" --db-user=u --db-pass=p --origin=https://mijuego.com`).
3. Guarda el token de administrador que muestra y **borra `public/install.php`**.
4. `GET /v1/health` debe contestar `{"ok":true,...}`.

Probado con Apache 2.4, `mod_php` y el `.htaccess` de la raíz (pasan la suite de conformidad entera y las de entradas hostiles; `config.php`, `data/`, `src/` y `.htaccess` contestan 403). Apache rechaza una barra codificada (`%2F`) o una codificación rota en la ruta con su propia página 404 o 400, antes de que se ejecute PHP; `HubClient` lee esas páginas por su estado (`not_found`, `bad_request`). Con nginx y PHP-FPM, apunta la raíz a `public/` y manda todas las peticiones a `index.php` (en la guía de instalación hay un bloque probado); nginx rechaza las cabeceras de más de 8 KiB con su propia página 400, que `HubClient` lee como `bad_request`.

Para actualizar, sube los archivos nuevos encima de los viejos y conserva `config.php` (la carpeta entera, también `public/` y `src/Parts/`): la primera petición actualiza la base de datos (los procesos se turnan). Antes, haz una copia. El esquema 16 convierte una vez las tablas de MySQL o MariaDB a `utf8mb4_bin`; con una base de datos grande, hazlo a una hora tranquila.

## Configuración

Todo está en `config.php`, que escribe el instalador: `dsn`, `db_user` y `db_pass` (la base de datos) y las opciones del hub. **Cada una, con su valor de serie, está en [Configurar el hub](https://serot-dev.github.io/mesh2play/es/guide/hub-settings)**: son las mismas que en el hub de Node, escritas `asi_con_guiones`. Las primeras que conviene mirar:

| Clave | |
|---|---|
| `secret` | Firma las sesiones y sella el botín. La crea el instalador: mantenla en secreto y no la cambies |
| `allowed_origins` | Las direcciones de tus páginas, para el navegador |
| `room_types` | Las salas que puede abrir la gente: de cuántos, y quién entra |
| `committee_value_per_hour` | Lo que puede ganar la gente en grupo en una hora. `0`, el valor de serie: nada |
| `trusted_ip_headers` | Detrás de Cloudflare, `['CF-Connecting-IP']`; detrás de tu propio proxy, `['X-Forwarded-For']`. Solo si no se puede llegar al hub de otra forma |

## Archivos

```
public/index.php     la entrada
public/install.php   el instalador (bórralo después)
src/App.php          cómo entra y sale una petición
src/Parts/           cada tema, con sus rutas: cuentas, salas, recibos, economía…
src/Canonical.php    JSON canónico + Ed25519 (compatible con @mesh2play/core)
src/Db.php           PDO, esquema y actualizaciones automáticas (MySQL, PostgreSQL, SQLite)
src/Economy.php      lo que tiene cada cual, tienda, intercambios, mercado, contenedores, derechos, pedidos (atómico)
src/Payments.php     Stripe Checkout y webhooks firmados, webhook firmado genérico
src/Jwt.php          comprobación del token de Google (RS256)
```

## Probarlo

```bash
M2P_CONFIG=/tmp/hub/config.php php public/install.php --dsn="sqlite:/tmp/hub/hub.db"
M2P_CONFIG=/tmp/hub/config.php php -S 127.0.0.1:8787 public/index.php
# desde la raíz del repositorio:
M2P_PHP_HUB=http://127.0.0.1:8787 M2P_PHP_ADMIN=<token> npx vitest run packages/hub
```

Paso a paso: [Instalar el hub](https://serot-dev.github.io/mesh2play/es/guide/hub). Si algo falla: [Cuando algo falla](https://serot-dev.github.io/mesh2play/es/guide/troubleshooting).

---

Mesh2Play 0.5.0 · desarrollado por Serot.Dev · Licencia MIT
