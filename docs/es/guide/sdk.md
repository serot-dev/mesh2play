# Cuentas y sesiones

`Mesh2Play` es la sesión del jugador: cuenta, clave del dispositivo, guardados, loot sellado y lo que se juega sin conexión, con valores seguros por defecto. [`joinWorld`](/es/packages/mesh2play) crea una por sí solo con la dirección del hub; crea la tuya para que el jugador entre antes con su cuenta (`joinWorld({ hub: game, … })`), o para un juego sin mundo.

```bash
npm i mesh2play
```

```ts
import { Mesh2Play } from 'mesh2play';

const game = await Mesh2Play.create({
  hubUrl: 'https://api.mijuego.com', // omítelo para un juego totalmente offline
  store: localStorage,               // sesión, clave del dispositivo y registro offline
});

if (!game.account) await game.login('ana@mail.com', 'una-buena-clave');
// Google: await game.loginWithGoogle(response.credential);

const { version, data } = await game.load();
await game.save(version, { ...data, gold: 120 });

const rng = await game.loot('cofre:bosque:17');   // mismo resultado en cada intento…
await game.claimLoot('cofre:bosque:17');           // …hasta reclamarlo
await game.record(tick, { attack: 42 });          // jugando solo/offline
await game.sync();                                 // detección de repeticiones al volver
```

**Varios juegos en un mismo origen** (itch.io sirve todos los juegos HTML desde el mismo): cada uno guarda sus datos con su propio prefijo. El primer juego conserva `m2p`; un juego con otro hub recibe `m2p@<host del hub>` y lo avisa en la consola, así ninguno cierra la sesión del otro ni envía el registro offline del otro a su hub. Pasa `namespace` para elegir el prefijo tú, y `namespace: 'm2p'` si mueves tu hub a otra dirección.

## Sesiones que duran, y volver a conectar

- **La sesión se renueva sola.** Cada vez que el juego arranca con una sesión guardada, y una vez al día mientras sigue abierto, el juego la renueva (`POST /v1/auth/renew`). A quien juega cada pocos días no se le vuelve a pedir la contraseña; una sesión sin usar durante toda su vida (7 días por defecto) sigue caducando, y `logoutEverywhere()` o un cambio de contraseña la terminan al momento.
- **¿Arrancó sin red?** El juego funciona sin conexión con la sesión guardada (`game.account` es `null`, el botín y las acciones van al registro offline). Cuando vuelve la red, llama a `game.reconnect()` (p. ej. en el evento `online` del navegador); `game.sync()` lo hace por ti.

- **Dos pestañas del mismo juego.** Solo una pestaña escribe el registro offline a la vez (`record()` y el `loot()` sin conexión de la otra lanzan "being played … in another tab"; muestra "el juego está abierto en otra ventana"). El bloqueo caduca 15 s después de la última acción de esa pestaña. Dos pestañas jugando sin conexión a la vez son, para el hub, exactamente como un jugador repitiendo un combate en dos ventanas, así que sin esto un jugador honrado quedaba marcado.

```ts
window.addEventListener('online', async () => {
  if (await game.reconnect()) await game.sync(); // la sesión offline se sube, comprobando repeticiones
});
```

## Mantenimiento, avisos y versiones nuevas

`world.on('status')` (o, sin `joinWorld`, el `onStatus` de `HubSignaler`) avisa a un juego en marcha del mantenimiento o de una versión nueva del cliente, y `world.published`, de lo que publica tu staff; `needsUpdate(GAME_VERSION, status.clientVersion)` dice si ofrecer recargar. Durante el mantenimiento la sesión se conserva (un `503 maintenance` nunca cierra la sesión del jugador), así que el juego vuelve solo. Mira [Gestionar el juego](/es/guide/operations).

## Assets con integridad

Genera en el build un manifiesto direccionado por contenido, sirve los ficheros desde un CDN con `Cache-Control: immutable` y cárgalos con comprobación de integridad y espejos de respaldo:

```ts
import { buildManifest, AssetLoader } from 'mesh2play';

// paso de build (Node)
const manifest = buildManifest('1.4.0', { 'sprites/hero.webp': bytes, /* … */ });

// juego
const assets = new AssetLoader({ manifest, bases: ['https://cdn.mijuego.com', 'https://mijuego.com/assets'] });
const hero = await assets.load('sprites/hero.webp'); // rechaza ficheros manipulados y prueba el siguiente espejo
```

Miles de jugadores descargando el día del lanzamiento golpean el CDN, nunca el hub.
