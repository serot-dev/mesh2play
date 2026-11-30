# Pocos jugadores, solo y offline

Un sistema P2P suele empeorar con pocos jugadores. Mesh2Play baja **un peldaño cada vez** y nunca deja de funcionar.

## La escalera de modos

| Modo | Cuándo | Quién simula | Protección |
|---|---|---|---|
| `tribunal` | ≥ 3 anfitriones elegibles | tribunal elegido por VRF | quórum + auditorías al azar (5 %) |
| `mixed` | 1–2 anfitriones elegibles | los que haya | quórum de lo que hay + 30 % de auditorías + loot sellado; con un solo anfitrión, los resultados quedan provisionales |
| `hub` | varios jugadores, ningún anfitrión elegible | un jugador | todo resultado valioso se audita, provisional |
| `solo` | un jugador, hub accesible | el jugador | loot sellado + cadena de intentos |
| `offline` | sin hub | el jugador | cadena de intentos, validada al volver |

```ts
import { ModeController } from '@mesh2play/mesh';
const modes = new ModeController({ players: 1, eligibleHosts: 0, hubReachable: true });
const changed = modes.update({ players, eligibleHosts, hubReachable }, now);
if (changed) applyPolicy(changed); // { mode, quorum, auditRateBp, sealedLoot, attemptChain, provisional }
```

Para subir de modo espera 5 s de estabilidad (sin parpadeos). Baja de inmediato cuando el modo actual ya no puede funcionar: se ha ido el hub, se han ido todos los anfitriones o quedan menos anfitriones que el quórum.

## ¿Cuántos jugadores hacen falta?

Los anfitriones elegibles de un sector son los jugadores de **fuera** de él (nadie juzga el sector en el que juega). Así que lo que recibe un sector depende de cuántos jugadores hay en otros sitios:

| Jugadores fuera del sector | Modo | Quién valida |
|---|---|---|
| 0, y 1 jugador dentro | `solo` | el hub: loot sellado, cadena de intentos |
| 0, y varios dentro | `hub` | el hub audita todo resultado valioso |
| 1 | `mixed`, **provisional** | ese jugador, y el hub lo confirma |
| 2 | `mixed` | los dos (quórum 2), 30 % auditado |
| 3 o más | `tribunal` | 3 sorteados en privado, quórum 2, 5 % auditado |

El ejemplo `examples/few` comprueba todos los casos de 1 a 6 jugadores, juntos, de dos en dos y cada uno en su sector. En todos **el juego en sí va a velocidad normal**: la validación siempre ocurre por detrás del juego, así que tener pocos jugadores cambia cuánto se comprueba, nunca si se puede jugar.

<Shot src="/frames/few-players.png" alt="De 1 a 6 jugadores: el modo de cada sector y quién lo valida">

**Qué ves:** todas las situaciones de 1 a 6 jugadores conectados: todos juntos, por parejas y cada uno en su propio sector. Cada caja es un sector: qué jugadores tiene, su modo y quién lo valida.

**Leyenda:** morado *solo*, un jugador solo (no hay contra quién validar); naranja *hub*, valida el hub; azul *mixed*, validan otros jugadores con ayuda del hub (*provisional* significa que el hub lo confirma después); verde *tribunal*, valida un tribunal de otros jugadores. Los nombres después del modo son los validadores.

**Fíjate en:** ningún sector lo validan sus propios jugadores, y el juego funciona en todos los casos: con menos jugadores solo cambia quién comprueba, nunca si se puede jugar.

</Shot>

Dos jugadores en dos sectores son el único juez el uno del otro, así que ahí los resultados quedan provisionales hasta que el hub los confirma: dos amigos, o una persona con dos cuentas, no pueden firmarse valor sin control.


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
