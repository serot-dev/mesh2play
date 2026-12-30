---
description: "Cuentas con Mesh2Play: entrar, invitados, sesiones que se renuevan, partidas guardadas, varios personajes por cuenta y volver a tener conexión."
---
# Cuentas y personajes

**Tendrás** gente que entra una vez y sigue dentro, invitados que prueban sin dar un email, una partida guardada que les sigue a otro dispositivo y varios personajes si tu juego los necesita. En una app, el perfil de cada cual.

<Drawing name="account" />

## La sesión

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

## Invitados

Con `guests` activado, un jugador puede pulsar «jugar como invitado» y entrar en línea al momento, sin correo: `game.playAsGuest()`. Un invitado hace en línea todo lo que hace una cuenta (personajes con nombre único, salas, emparejamiento, amigos, grupos, mensajes), pero **el hub no guarda nada de lo que consigue**: el guardado en la nube, la economía (tienda, intercambios, mercado, compras), los espacios compartidos, fundar un gremio y las auditorías responden `403 guest`, y los recibos que nombran a un invitado (por id de cuenta o por clave) se rechazan, así que un invitado nunca entra en una clasificación. El juego guarda el progreso del invitado en el dispositivo.

```ts
await game.playAsGuest();                                   // 400 'guests_disabled' si el hub no los admite
// … más tarde, desde la pantalla de perfil:
await game.upgrade('ana@mail.com', 'a-good-password');      // la misma cuenta y los mismos personajes
// o, con Google: await game.upgradeWithGoogle(response.credential);
await game.save(0, progresoLocal);                          // ahora el hub lo guarda
```

`upgrade` convierte al invitado en una cuenta completa (`409 not_guest` si la cuenta no es de invitado; `409 google_taken` si ese usuario de Google ya tiene una cuenta aquí: que entre con ella). Un invitado que no se usa en `ttlDays` días (7 por defecto) se borra con todo lo que tenía y sus nombres de personaje quedan libres; uno que sigue volviendo nunca se borra. Los invitados nuevos tienen un límite por dirección y hora (`perIpPerHour`, 5 por defecto) y un total (`max`, `503 guests_full`).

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

`world.on('status')` (o, sin `joinWorld`, el `onStatus` de `HubSignaler`) avisa a un juego en marcha del mantenimiento o de una versión nueva del cliente, y `world.published`, de lo que publica tu staff; `needsUpdate(GAME_VERSION, status.clientVersion)` dice si ofrecer recargar. Durante el mantenimiento la sesión se conserva (un `503 maintenance` nunca cierra la sesión del jugador), así que el juego vuelve solo. Mira [El panel y el día a día](/es/guide/operations).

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

## Personajes

Una cuenta, varios personajes: cada uno tiene su propio nombre, único en el hub, y su propio guardado. El tope lo eliges tú (`maxCharacters` en el hub de Node, `max_characters` en el de PHP; 3 por defecto, hasta 100).

### 1. La pantalla de personajes

```ts
const hub: HubClient = game.hub!;
const { characters, max } = await hub.characters();     // del más antiguo al más nuevo
ui.mostrarHuecos(characters, max);                      // p. ej. "2 / 3"

try {
  const heroe = await hub.createCharacter('Aragorn');
  ui.añadirHueco(heroe);
} catch (e) {
  if (e instanceof HubError && e.code === 'name_taken') ui.error('Ese nombre ya existe');
  else if (e instanceof HubError && e.code === 'limit_reached') ui.error('No quedan huecos');
  else throw e;
}
```

Las reglas, iguales en los dos hubs:

- Un nombre son 3–24 letras, dígitos, espacios, `_` o `-`, de cualquier alfabeto, pero sin mezclar latino, griego y cirílico en un mismo nombre ("Аdmin" con una А cirílica pasaría por "Admin"); la regla vale también para los nombres de gremio. Una letra puede llevar hasta 3 marcas combinadas, que necesitan los nombres en hindi, bengalí, tamil o árabe (निखिल, محمّد), pero no una letra latina, griega o cirílica: esas tienen formas precompuestas, y `HubClient` envía los nombres en esa forma (NFC), así que "José" escrito con la tilde aparte es el "José" de siempre. Los nombres son únicos en todo el hub, sin distinguir mayúsculas en ningún alfabeto: si existe "Aragorn", nadie puede crear "ARAGORN", ni "élène" después de "ÉLÈNE". "José" y "Jose" son nombres distintos.
- `renameCharacter(id, nombre)` sigue las mismas reglas. Un cambio solo de mayúsculas ("aragorn" → "Aragorn") siempre funciona.
- `deleteCharacter(id)` borra el personaje y su guardado, y libera su nombre y su hueco.
- Los personajes van en la exportación de datos del jugador y se borran con la cuenta.

### 2. Jugar con un personaje

Cada personaje tiene su propio guardado, con las mismas versiones que el guardado de la cuenta (`load`/`save`):

```ts
const hub: HubClient = game.hub!;
const { version, data } = await hub.loadCharacter<{ level: number; zone: string }>(heroe.id);
mundo.entrar(data ?? { level: 1, zone: 'inicio' });

let v = version;
async function guardar() {
  v = (await hub.saveCharacter(heroe.id, v, mundo.progreso())).version; // 409 `conflict`: otro dispositivo guardó antes
}
```

Otra cuenta que pida el guardado de este personaje recibe `not_found`.

### Lo que se queda en la cuenta

Lo que el hub guarda de una cuenta lo comparten sus personajes: amigos, gremio, grupo, mensajes, oro y objetos (recibos), compras en la tienda. Es como un banco común para todos los personajes de la cuenta. Si tu juego ata cosas a un personaje, hazlo encima:

- **Objetos:** pon el id del personaje en los atributos del objeto (`attrs: { character: heroe.id }`) cuando tu juego lo dé, y enseña a cada personaje solo los suyos. El hub no lo impone: los objetos siguen siendo de la cuenta.
- **Gremio o grupo por personaje:** deja que el jugador elija qué personaje habla por él. Usa su nombre en tu interfaz y en las líneas de chat (`text: '[Aragorn] listo'`), o guarda en un espacio compartido `player:<id>` qué personaje va con qué gremio.
- **Nombres en el mundo:** los demás ven el nombre de personaje que tu juego envía en sus propios mensajes. Para consultarlo después, guárdalo en tu propio espacio compartido (`player:<cuenta>`), que solo el jugador puede escribir.

### Por qué personajes y no varias cuentas

Un tope de cuentas por persona no se puede imponer: un correo nuevo es una cuenta nueva. Un tope de personajes por cuenta sí, y mantiene un solo inicio de sesión, una sola lista de amigos y una sola exportación de datos por persona.

## Pruébalo

<Demo src="/demos/concepts/save.html" title="Guardar y seguir en otro sitio" code="examples/concepts/save/main.ts" />

## Si algo falla, y qué sigue

- `invalid_credentials`, `unauthorized`: mira [los errores](/es/packages/hub-api#errores).
- Sigue con [lo que perdura y se comparte](/es/guide/shared-world) y [la economía](/es/guide/economy).
