---
description: "Instala el hub de Mesh2Play en un hosting PHP normal en cinco minutos, o ejecuta el de Node."
---
# Instalar el hub

**Tendrás** un hub en internet, con su panel, al que tu app llega por una dirección tuya. Son unos cinco minutos en un hosting normal.

<Drawing name="hub" />

## Qué hub

El **hub** es el único servidor de Mesh2Play —el ancla de [Anchored Mesh](/es/guide/anchored-mesh)— y es pequeño a propósito. Nunca ejecuta el juego: eso lo hacen los jugadores. Guarda lo que necesita un sitio de confianza —cuentas, claves de dispositivo, partidas en la nube, recibos, semillas de loot sellado, reputación, clasificaciones, amigos y gremios— y presenta a los jugadores entre sí.

Habla una API HTTP+JSON versionada (`/v1`). Dos implementaciones pasan **la misma suite de conformidad**:

| | Hub PHP (`hub-php/`) | Hub TypeScript (`@mesh2play/hub`) |
|---|---|---|
| Funciona en | Cualquier hosting compartido con PHP ≥ 8.3 de 64 bits (cPanel, Plesk, DirectAdmin) | Node 20+, Bun, Deno, Cloudflare Workers (en un único Durable Object) |
| Base de datos | MySQL/MariaDB, PostgreSQL o SQLite (PDO), con la suite de conformidad pasada en las tres | En memoria, guardado en un archivo ([Conservar los datos](/es/guide/hub-settings#conservar-los-datos-persistencia-en-node-y-archivo-del-libro-de-cuentas)) |
| Espera larga | Opcional, en un VPS (`signal_wait_max`) | Incluida |
| Firmas | libsodium (nativo) | OpenSSL en Node, @noble en navegador/edge |
| Ideal para | Despliegues baratos sin mantenimiento | Tests, desarrollo local, edge hubs, juegos pequeños en un VPS |

**Qué montaje.** Cualquiera de ellos lo hace todo (cuentas, guardados, salas, [Weave](/es/guide/connection)):

- **Solo PHP**, en un hosting compartido: el más barato. Sin espera larga, los jugadores en salas consultan cada 2 s, así que aguanta unos cientos de jugadores a la vez en salas; el hub no puede llevar el juego en directo (mantén un TURN como último recurso).
- **Solo Node**, en un VPS o un hosting web que ejecute Node: espera larga, así que miles de jugadores. Su estado vive en memoria y se guarda en un archivo cada pocos segundos: una caída pierde como mucho esos segundos, y es un solo proceso. Para juegos pequeños y medianos.
- **PHP + edge hubs de Node**: cuentas y guardados en la base de datos de PHP, señalización (salas, puentes, el hub como relay en directo) en [edge hubs](/es/guide/scaling#hubs-que-solo-presentan-edgeonly) con espera larga. Para juegos grandes.

::: tip ¿Por qué HTTP con sondeo y no WebSockets?
Un hosting compartido no puede mantener miles de WebSockets abiertos. El hub solo hace **señalización** (unos pocos mensajes por conexión) y peticiones **poco frecuentes**; el tráfico en tiempo real va de jugador a jugador por WebRTC. Un jugador inactivo cuesta unas 2,4 peticiones por minuto.
:::

## Instalarlo en un hosting PHP

1. **Requisitos**: PHP de 64 bits 8.3 o superior, probado en 8.3, 8.4 y 8.5 (elige 8.4+ en *Select PHP Version*; la 8.2 deja de tener soporte el 31 de diciembre de 2026), extensiones `sodium`, `pdo_mysql` (o `pdo_sqlite`), `openssl`, `mbstring` y `curl` (o `allow_url_fopen`) para pagos, compras en tiendas y el acceso con Google. Con MySQL o MariaDB, un registro binario en formato `STATEMENT` (no es el de serie en ninguno) no sirve: usa `ROW` o `MIXED`.
2. Crea una base de datos MySQL y su usuario en *MySQL® Databases*.
3. Sube la carpeta `hub-php` (por ejemplo a `api.mijuego.com`). Si puedes, apunta la raíz del subdominio a `hub-php/public`; si no, el `.htaccess` raíz enruta todo y bloquea `src/`, `data/` y `config.php`.
4. Abre `https://api.mijuego.com/install.php` **nada más subirlo** (hasta entonces, cualquiera que lo encuentre podría instalarlo; si dice *Already installed* y no fuiste tú, borra `config.php` e instala de nuevo). Con SQLite, usa un archivo en `data/`, como `sqlite:/home/tu/hub-php/data/hub.db` (se rechaza un archivo `.php` o uno dentro de `public/`). Escribe el DSN, p. ej. `mysql:host=localhost;dbname=cpuser_juego;charset=utf8mb4`, el usuario y la contraseña, el origen de tu juego (para CORS) y, si quieres, tu client ID de Google.
5. Apunta el **token de administrador** que aparece y **borra `install.php`**.
6. Comprueba: `https://api.mijuego.com/v1/health` → `{"ok":true,...,"version":"v1"}`.
7. Los jugadores de redes distintas se conectan gracias a servidores STUN: `config.php` ya trae unos públicos y gratuitos. Cámbialos o añade tu propio TURN como explica [Conectar jugadores por internet](/es/guide/turn#que-hace-cada-uno-y-como-ponerlo).

Desde la línea de comandos (VPS, CI):

```bash
php public/install.php --dsn="sqlite:/var/data/hub.db" --origin=https://mijuego.com
```

**nginx + PHP-FPM** (un VPS o una Raspberry Pi; probado con las suites de conformidad, entradas hostiles y tormentas, sin avisos de PHP):

```nginx
server {
  listen 443 ssl;
  server_name api.mijuego.com;
  root /srv/hub-php/public;        # solo se sirve public/: config.php, data/ y src/ quedan fuera
  location / { try_files $uri /index.php$is_args$args; }
  location = /index.php {
    include fastcgi_params;
    fastcgi_param SCRIPT_FILENAME $document_root/index.php;
    fastcgi_pass unix:/run/php/php8.3-fpm.sock;
  }
  location ~ \.php$ { return 404; } # install.php también: instala desde la línea de comandos
}
```

**Dispositivos y pestañas.** Una cuenta juega en línea desde como mucho `maxDevices` dispositivos a la vez (3 por defecto), y como mucho `maxTabsPerDevice` pestañas o ventanas en cada uno (3 por defecto). Un dispositivo es una clave de dispositivo: un navegador o una instalación de la app. Dos navegadores distintos en un mismo ordenador cuentan como dos dispositivos, porque saber que comparten ordenador obligaría a identificar al jugador por huella digital. El límite se comprueba cuando el juego entra en una sala, y cada consulta de señalización mantiene el asiento; una pestaña cerrada lo libera 60 s después de su última consulta. Pasado el límite, `announce` responde 409 `device_limit` o `tab_limit` y `HubSignaler` llama a `onLimit`: muestra "cierra el juego en otro dispositivo". Con edge hubs, cada borde cuenta los asientos de sus propias salas.

**Actualizar:** sube los archivos nuevos encima de los viejos (conserva `config.php`). La primera petición tras actualizar crea las tablas y columnas nuevas; los procesos y servidores que arrancan a la vez se turnan. El esquema 16 (personajes) además convierte todas las tablas de MySQL/MariaDB a comparación byte a byte (`utf8mb4_bin`), lo que reescribe cada tabla una vez: con una base de datos grande, actualiza a una hora tranquila.

![El instalador del hub PHP, en un móvil](/captures/install.png)

## Instalar el hub de Node

En un VPS, o en un hosting que ejecute Node 20 o posterior:

```bash
npm i @mesh2play/hub
```

`examples/server/dev-hub.ts` es uno entero del que partir: escucha por HTTP, guarda su estado en un archivo cada 10 s y al apagarse, y lo vuelve a cargar. Ponlo detrás de un proxy con TLS y dale el `secret` en una variable de entorno, nunca en el repositorio.

## Pruébalo desde tu app

```ts
import { Mesh2Play } from 'mesh2play';

const game = await Mesh2Play.create({ hubUrl: 'https://api.mijuego.com', store: localStorage });
await game.login('ana@mail.com', 'una-buena-clave'); // también registra la clave de este dispositivo
const { version, data } = await game.load();
await game.save(version, { ...data, level: 7 });     // 409 'conflict' si otro dispositivo guardó antes
```

::: warning El guardado en la nube lo escribe el cliente
`PUT /v1/save` guarda lo que envíe el juego, así que trátalo como un almacenamiento local que sigue al jugador: ajustes, cosméticos, marcas de misiones. Todo lo que tenga valor (oro, objetos, clasificación) debe salir de **recibos finales** ([quién los firma](/es/guide/proof-of-play)), nunca del guardado; mira [Una economía de fiar](/es/guide/economy).
:::

O el cliente tipado directamente: `new HubClient({ url })`; cada endpoint tiene su método.

## Si algo falla, y qué sigue

- `/v1/health` no contesta, `Already installed` o un error de CORS en el navegador: [Cuando algo falla](/es/guide/troubleshooting).
- Sigue con [su configuración](/es/guide/hub-settings) y [STUN y TURN](/es/guide/turn). Todos los endpoints están en [la API HTTP](/es/packages/hub-api).
