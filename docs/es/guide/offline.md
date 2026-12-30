---
description: "Mesh2Play sin red, sin servidor o con poca gente: jugar solo, dos con un código, botín sellado y repeticiones que se detectan."
---
# Sin conexión y con poca gente

**Tendrás** una app que se abre y funciona sin red, y que al volver trae lo que se hizo. Y, si quieres, a dos personas enlazadas sin ningún servidor.

<Drawing name="offline" />

Un sistema P2P suele empeorar con pocos jugadores. Mesh2Play mantiene el juego a velocidad normal con los que haya; lo que cambia es cuánto de lo que tiene valor se puede confirmar al momento.

## 1. Totalmente offline

Sin red: un jugador, o multijugador local en un mismo dispositivo.

```ts
const game = await Mesh2Play.create({ store: localStorage });   // sin hubUrl
const rng = await game.loot('cofre:1');                          // queda encadenado en el registro local de intentos
```

Si más adelante añades un hub, `game.sync()` sube la cadena de intentos y las sesiones repetidas quedan marcadas.

## 2. Dos jugadores sin ninguna infraestructura

WebRTC necesita que los dos navegadores intercambien unos pocos mensajes antes de conectarse. `ManualSignaler` los convierte en un código corto que los jugadores se pasan copiando y pegando, con un QR o por chat. Sin hosting ni cuentas: ideal para game jams, LAN parties o jugar con un amigo.

```ts
import { ManualSignaler, RtcPeer } from '@mesh2play/weave';
import { RollbackSession } from '@mesh2play/verified';

// Quien invita
const sig = new ManualSignaler('ana');
const peer = new RtcPeer({ signaler: sig, remote: 'ben', initiator: true, iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
await sig.settled();
mostrarCodigo(sig.export());          // "m2p1.eyJ0Ijoi…"
sig.import(await pedirRespuesta());   // el código del invitado

// Invitado
const sig = new ManualSignaler('ben');
const peer = new RtcPeer({ signaler: sig, remote: 'ana', initiator: false, iceServers });
sig.import(await pedirCodigoDeQuienInvita());
await sig.settled();
mostrarCodigo(sig.export());

// Los dos: conecta el canal a una sesión de rollback (mira el ejemplo jugable del duelo)
```

Probado con WebRTC real en CI. Detrás de NAT estrictos hace falta un servidor TURN. En la misma Wi-Fi suele funcionar, pero no siempre: algunos routers no dejan que dos aparatos conectados a ellos se conecten entre sí.

## 3. Online con un hub mínimo

Para emparejamiento, cuentas y anti-trampas necesitas *algo* accesible, pero no un servidor de juego. El [hub](/es/guide/hub) es una carpeta PHP que subes a cualquier hosting compartido (unos pocos € al mes), o `createHub` en Node. Nunca ejecuta tu juego: eso lo hacen los jugadores.

```ts
const game = await Mesh2Play.create({ hubUrl: 'https://api.mijuego.com', store: localStorage });
await game.login(email, password);
const signaler = new HubSignaler({ hub: game.hub!, room: 'global:lobby', peer: (await game.deviceKey()).publicKey });
```

## ¿Cuántos jugadores hacen falta?

Cada jugador ejecuta lo que controla, así que el juego nunca espera a otros. Lo que comparten todos (un jefe, una puerta, la pelota) lo lleva un comité de los jugadores que hay ([`world.shared`](/es/guide/things#cosas-compartidas-de-todos)), tan grande como pide su `importance` (dos, tres o cinco) y como jugadores haya:

| Jugadores que hay | Quién lleva una cosa compartida | Lo que tiene valor (botín, una puntuación, una victoria) |
|---|---|---|
| 1 | ese jugador solo | `provisional`: el loot sellado y la cadena de intentos impiden repetir tiradas y partidas |
| 2 | los dos: uno dirige, el otro confirma | lo confirman los dos; `provisional` si su importancia pide más (`high`: tres) |
| tantos como pide su importancia, o más | un comité de ese tamaño | confirmado cuando coincide la mayoría |

`provisional` en una cosa compartida dice que tiene menos miembros de los que pide su importancia: guarda lo que da de valor hasta que los tenga, o deja que decida el hub ([Proof-of-Play](/es/guide/proof-of-play)). El juego en sí nunca espera: con menos jugadores cambia cuánto se confirma, nunca si se puede jugar. Un tick confirmado dice que los miembros coinciden, no que sean honrados: dos amigos, o una persona con dos cuentas, pueden coincidir en cualquier cosa, y por eso lo que tiene valor pasa también por los recibos del hub.

Sin conexión (sin hub): el jugador lo lleva todo, y la cadena de intentos lo registra hasta que se pueda comprobar.

## Loot sellado: sin repetir tiradas

La semilla aleatoria de un cofre, jefe o botín viene del hub, calculada como `HMAC(secreto, cuenta | idCaja | n)`, donde `n` solo aumenta cuando el jugador reclama la tirada. Pedirla otra vez devuelve **la misma semilla**: recargar, reconectar, repetir el combate o simplemente no reclamar una mala tirada da el mismo botín. Usa ids de caja estables, nunca un tick o una hora elegidos por el cliente.

```ts
const rng = await game.loot(`boss:${bossId}`);   // same roll until claimed
// …concede el botín y después:
await game.claimLoot(`boss:${bossId}`);
const item = rng.pick(dropTable);
```

## Cadenas de intentos: se detectan las repeticiones

Jugando solo u offline, cada acción se añade a una cadena de hashes que empieza en el último checkpoint confirmado:

```ts
await game.record(tick, { attack: targetId });
// … más tarde, ya con conexión:
const r = await game.sync();   // { accepted, flagged, branches }
```

Solo se envía el hash de la cabeza. Si un mismo checkpoint produce alguna vez **dos cabezas distintas**, el jugador repitió una sesión —reintentó un jefe hasta que salió buen botín, o restauró una copia de seguridad— y la cuenta queda marcada para revisión. Un juez puede repetir el registro completo para validar los resultados offline, y `AttemptChain.fromJSON` rechaza un registro con eslabones editados.

Registra los momentos que importan (el inicio de un combate, un golpe, un botín), no cada fotograma: el registro se guarda en el almacenamiento del navegador, que tiene un límite (unos 5 MB en `localStorage`), y empieza de nuevo tras cada `sync()` correcto. Se guarda en trozos de 64 entradas, así que cada `record()` reescribe solo el último trozo por larga que sea la sesión. Si el navegador rechaza una escritura (almacenamiento lleno o desactivado), el juego sigue, `game.storageFailed` pasa a `true` y la consola lo avisa una vez: las entradas desde entonces se guardan en memoria y se vuelven a escribir en el siguiente `record()`, pero si se recarga antes se pierden, así que haz `sync()` o avisa al jugador.

### Lo que nunca se toma por una repetición

Una marca debe significar una trampa, así que estos casos honrados están probados para que nunca la generen:

| Caso honrado | Por qué no es una segunda sesión |
|---|---|
| Un segundo dispositivo, o este navegador tras borrar sus datos | Un registro nuevo empieza en su propio punto único, no en un "genesis" compartido |
| Se perdió la respuesta a una sincronización y el jugador siguió jugando | La siguiente sincronización envía las entradas desde entonces: el hub comprueba con los hashes que la cabeza nueva continúa la anterior y deja una sola sesión |
| Dos pestañas del mismo juego | Solo una pestaña escribe a la vez; el almacenamiento se vuelve a leer antes de cada escritura y sincronización |
| Borrar los datos del navegador muchas veces | Cada vez es una clave de dispositivo nueva; pasadas cinco, se retira la más antigua en vez de rechazar el inicio de sesión |

Una copia de seguridad restaurada sigue trayendo su antiguo punto de inicio, y repetir un combate desde ella se sigue marcando. Las marcas son para revisión: el hub nunca expulsa por su cuenta.

::: warning Lo que el modo offline no puede hacer
Un juego offline corre en un hardware que controla el jugador. Los resultados son **provisionales** hasta validarse, y lo que afecta a otros jugadores (comercio, clasificaciones) debería exigir un resultado validado. Es el mismo compromiso que tiene cualquier juego con modo offline; Mesh2Play lo hace explícito y detectable.
:::

## Aleatoriedad pública con drand

Para semillas de sorteo que nadie —ni siquiera tú— pueda sesgar, usa la red drand de la League of Entropy. Los valores se verifican sin conexión con la clave pública de la cadena:

```ts
import { DrandVerifier } from '@mesh2play/proof';
const drand = new DrandVerifier();            // quicknet: un valor cada 3 s
const randomness = drand.verify(round);       // null si es falso
```

## Pruébalo

<Demo src="/demos/concepts/offline.html" title="Sin conexión, y de vuelta" code="examples/concepts/offline/main.ts" />

## Si algo falla, y qué sigue

- `being played … in another tab`: la app está abierta dos veces; dilo.
- Sigue con [cuentas](/es/guide/accounts) y [el hub](/es/guide/hub).
