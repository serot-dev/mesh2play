# Pocos jugadores, solo y offline

Un sistema P2P suele empeorar con pocos jugadores. Mesh2Play mantiene el juego a velocidad normal con los que haya; lo que cambia es cuánto de lo que tiene valor se puede confirmar al momento.

## ¿Cuántos jugadores hacen falta?

Cada jugador ejecuta lo que controla, así que el juego nunca espera a otros. Lo que comparten todos (un jefe, una puerta, la pelota) lo lleva un comité de los jugadores que hay ([`world.shared`](/es/guide/open-world#una-cosa-que-llevan-unos-pocos-un-boss-la-pelota-una-puerta)), tan grande como pide su `importance` (dos, tres o cinco) y como jugadores haya:

| Jugadores que hay | Quién lleva una cosa compartida | Lo que tiene valor (botín, una puntuación, una victoria) |
|---|---|---|
| 1 | ese jugador solo | `provisional`: el loot sellado y la cadena de intentos impiden repetir tiradas y partidas |
| 2 | los dos: uno dirige, el otro confirma | lo confirman los dos; `provisional` si su importancia pide más (`high`: tres) |
| tantos como pide su importancia, o más | un comité de ese tamaño | confirmado cuando coincide la mayoría |

`provisional` en una cosa compartida dice que tiene menos miembros de los que pide su importancia: guarda lo que da de valor hasta que los tenga, o hasta que lo compruebe el hub (Proof-of-Play, que llega en esta versión). El juego en sí nunca espera: con menos jugadores cambia cuánto se confirma, nunca si se puede jugar. Un tick confirmado dice que los miembros coinciden, no que sean honrados: dos amigos, o una persona con dos cuentas, pueden coincidir en cualquier cosa, y por eso lo que tiene valor pasa también por los recibos del hub.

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

Solo se envía el hash de la cabeza. Si un mismo checkpoint produce alguna vez **dos cabezas distintas**, el jugador repitió una sesión —reintentó un jefe hasta que salió buen botín, o restauró una copia de seguridad— y la cuenta queda marcada para revisión. Un tribunal puede repetir el registro completo para validar los resultados offline, y `AttemptChain.fromJSON` rechaza un registro con eslabones editados.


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
import { DrandVerifier } from '@mesh2play/trust';
const drand = new DrandVerifier();            // quicknet: un valor cada 3 s
const randomness = drand.verify(round);       // null si es falso
```
