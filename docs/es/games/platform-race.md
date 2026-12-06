# Carrera de plataformas

Un juego de carreras de plataformas de 1 a 8 jugadores por sala, y el primer proyecto completo hecho con Mesh2Play. Está en el repositorio, en [`projects/platformer/`](https://github.com/serot-dev/mesh2play/tree/main/projects/platformer) (licencia MIT), con su README en [inglés](https://github.com/serot-dev/mesh2play/blob/main/projects/platformer/README.md) y en [español](https://github.com/serot-dev/mesh2play/blob/main/projects/platformer/README.es.md).

Esta página es su documento de diseño: qué es el juego, cómo jugarlo en tu ordenador, cómo está hecho y qué partes de Mesh2Play usa.

> **En desarrollo.** Están hechas las fases 1 a 4 de 6: la carrera, la red, las cuentas y las salas, las monedas y los objetos, cinco circuitos, los bots y la tienda de colores. Faltan un hub publicado y los rankings ([fases](#fases)).

## Jugar

<Demo src="/demos/platformer.html" code="projects/platformer/src/main.ts" title="Carrera de plataformas" :height="560" />

Las carreras online necesitan un hub: la demo publicada usa el de `DEMO_HUB` (ver [Publicar la demo](#publicar-la-demo)); sin él ofrece la contrarreloj. La pantalla completa y abrir en otra pestaña están en la barra de encima del juego.

## Jugar en tu ordenador

El juego necesita dos programas en marcha a la vez, cada uno en su terminal: el **hub** (cuentas y salas) y el **juego** (la página). Hace falta [Node.js](https://nodejs.org) 20 o más reciente.

**1. Instalar, una vez.** En una copia del repositorio de Mesh2Play, en su raíz:

::: code-group

```powershell [Windows]
npm.cmd install
```

```bash [macOS / Linux]
npm install
```

:::

(Si has descargado solo la carpeta del juego, ejecuta el mismo comando dentro de esa carpeta.)

**2. Terminal 1: el hub.** Entra en la carpeta del juego y arráncalo; déjalo funcionando.

::: code-group

```powershell [Windows]
cd projects\platformer
npm.cmd run hub
```

```bash [macOS / Linux]
cd projects/platformer
npm run hub
```

:::

Muestra `hub on http://127.0.0.1:8080/v1/health (data in .hub/)`. Las cuentas se guardan en `.hub/` cada 10 segundos y al pararlo con **Ctrl+C**, así que siguen ahí al reiniciarlo. Borra esa carpeta para empezar de cero.

**3. Terminal 2: el juego.** Abre otra terminal, entra en la misma carpeta y arranca la página:

::: code-group

```powershell [Windows]
cd projects\platformer
npm.cmd run dev
```

```bash [macOS / Linux]
cd projects/platformer
npm run dev
```

:::

**4. Jugar.** Abre `http://localhost:5173`, pulsa **Jugar** y crea una cuenta (o juega como invitado, solo con un nombre de corredor).

- **Otro jugador en el mismo ordenador:** abre una ventana privada (u otro navegador) y crea allí una segunda cuenta. Cada ventana es un jugador.
- **Móviles y otros ordenadores de tu red:** abre `http://<dirección de tu ordenador>:5173` (la terminal del juego la muestra en *Network*). En Windows, deja pasar a Node.js por el cortafuegos la primera vez que lo pida.
- **Correr solo:** en una sala, el anfitrión puede añadir [bots](#bots); la contrarreloj no necesita hub.

Si el juego dice que no encuentra el hub, la terminal 1 no está en marcha. Si el puerto 5173 está ocupado, Vite usa el siguiente y lo muestra.

## Publicar la demo

Para que cualquiera pueda correr desde la documentación sin instalar nada:

1. **El hub.** Sube `hub-php` a cualquier hosting con PHP 8.3+ (por ejemplo `https://api.mijuego.com`) y ejecuta su instalador, como explica [El hub](/es/guide/hub#instalar-en-cpanel-en-5-minutos). Como origen del juego pon la dirección de la documentación, por ejemplo `https://serot-dev.github.io`.
2. **Sus ajustes para el juego**, en `config.php`: invitados activados (`'guests' => ['ttl_days' => 7]`) y carreras de ocho (`'room_limits' => ['pub:platformer:' => 8, 'race-' => 8]`). El STUN ya está (servidores públicos gratuitos); añade un TURN en `'turn'` si tienes uno ([STUN y TURN](/es/guide/hub#conectar-jugadores-por-internet-stun-y-turn)).
3. **Compruébalo:** `https://api.mijuego.com/v1/health` responde `{"ok":true,…}`.
4. **El hub de la demo.** En el repositorio de GitHub: Settings → Secrets and variables → Actions → Variables → **New repository variable** llamada `DEMO_HUB` con la dirección del hub (`https://api.mijuego.com`). El workflow de la documentación compila la demo con ella, así que su enlace no necesita nada más.
5. **Publica:** sube a `main` (o lanza a mano el workflow Docs). La página del juego juega online; `…/demos/platformer.html?hub=<otra dirección>` prueba otro hub.
6. **Pruébalo de verdad:** dos jugadores en redes distintas (un móvil con datos y un ordenador en casa) en la misma sala privada.

Quien se descargue el juego hace lo mismo con su propio hub, o juega en su red con `npm run hub` y `npm run dev`; `TURN_URLS` y `TURN_SECRET` le dan un TURN a ese hub local.

## El juego

- **Para quién:** jugadores que quieren una carrera rápida con amigos en el navegador, en el ordenador o en el móvil; y desarrolladores que quieren ver Mesh2Play en un juego terminado.
- **Qué demuestra:** salas y partidas rápidas, rollback a 60 ticks por segundo con hasta 8 jugadores, objetos aleatorios que salen iguales en todas las pantallas, bots que no necesitan red, cuentas, invitados, guardado en la nube, teclado, mando y controles táctiles, cualquier tamaño de pantalla, y música y sonido.
- **Originalidad:** personajes, gráficos y nombres son propios del proyecto.

### Pantallas

Título → **¿cómo quieres jugar?** (entrar, crear cuenta o jugar como invitado) → menú principal: **partida rápida**, **salas públicas**, **sala privada** (crear una, con un código de seis caracteres y un enlace de invitación, o entrar con un código), **contrarreloj**, **tienda**, **perfil** y **ajustes** (controles, sonido, idioma). Todas las pantallas funcionan con el ratón, con el dedo, con las flechas (Intro, Escape) o con el mando (A / B).

### Una sala

1. Cada uno elige **corredor** (cuerpo y color). Nadie entra listo: cada jugador pulsa **Listo**.
2. Cuando todos los de la sala están listos (dos corredores como mínimo, contando los bots), el anfitrión abre una **votación** de 15 segundos del circuito con el reloj del hub. Más votos hacen un circuito más probable, no seguro; el sorteo sale igual en todas las pantallas. Si alguien deja de estar listo antes de que se cierre (para cambiar de corredor), la carrera le espera.
3. La **parrilla de salida** es como acabó la carrera anterior: el ganador delante y los recién llegados a la sala detrás.
4. La **carrera**. Cuando el podio está completo (tres corredores en la meta; en una carrera de dos o tres, todos menos el último) empieza la **cuenta final**: los demás tienen un minuto, en pequeño en una esquina y en grande los diez últimos segundos (pitidos en los cinco últimos). Si un minuto después del primero el podio sigue sin completarse (jugadores que han dejado de jugar), la cuenta final empieza igualmente. La carrera acaba cuando han llegado todas las personas (nadie espera a un bot) o se acaba la cuenta final; quien no ha llegado queda clasificado por lo que avanzó.
5. Los **resultados**, con monedas por puesto (10, 8, 6, 5, 4, 3, 2, 1) separadas de las recogidas («5 +12»), solos sobre la carrera terminada (sin los indicadores de la carrera). **Continuar a la sala** lleva a la **sala de espera**: entran y salen jugadores, el anfitrión añade bots, cada uno cambia de corredor o de color, y la siguiente votación se abre cuando todos han pulsado **Listo**; desde allí se pueden volver a ver los resultados. Los corredores que ya han llegado se ven transparentes y no estorban a nadie.

Quien llega durante una carrera corre en la siguiente; quien se va desaparece en todas las pantallas y la carrera sigue. En una sala caben ocho corredores: el propio hub rechaza al noveno. El **anfitrión** es la persona con el id más bajo de la sala, la misma respuesta en todas las pantallas; si se va, le sustituye el siguiente.

### Bots

El anfitrión (en salas privadas y públicas) añade bots en la sala de espera con cinco niveles: **Principiante**, **Muy fácil**, **Fácil**, **Normal** y **Difícil**; puede cambiar el nivel de un bot o quitarlo. Los bots siempre están listos, van a por monedas y cajas de objetos (saltando a por las que tienen justo encima si el aterrizaje es seguro), usan sus objetos y ganan monedas y puestos como cualquiera. La carrera acaba sin esperarles y, si llega una persona y la sala pasaría de ocho, se va el último bot.

| Nivel | Cómo corre | Tiempo, comparado con Difícil |
|---|---|---|
| Difícil | A tope, usa cada objeto en cuanto lo tiene; cruza el barro a saltos | — |
| Normal | Algo más despacio en terreno despejado; guarda los objetos un momento; cruza el barro a saltos | un 5 % más lento, aprox. |
| Fácil | Más despacio aún, se para a veces, alguna vez falla un salto y usa los objetos tarde | un 30 % más lento, aprox. |
| Muy fácil | Lento, se para más a menudo, falla más saltos y usa los objetos más tarde | un 40 % más lento, aprox. |
| Principiante | El más lento y torpe: se para a menudo, falla saltos y usa los objetos muy tarde | un 75 % más lento, aprox. |

Cerca de agujeros y obstáculos todos los niveles corren a tope, así que todos terminan todos los circuitos con todos los cuerpos (lo comprueba un test).

### Cuerpos

| Cuerpo | Velocidad | Salto | Peso | Agilidad | Su camino propio |
|---|---|---|---|---|---|
| Bajo | 4 | 2 | 2 | 4 | Cabe por los huecos bajos |
| Alto | 3 | 4 | 3 | 2 | Llega a las plataformas altas |
| Pesado | 3 | 2 | 4 | 3 | Rompe cajas, aparta a los demás |

Todos los cuerpos suman 12 y cada circuito tiene un camino para cada uno. Con el corredor automático y sin objetos, los tres terminan cada circuito con menos de un 3 % de diferencia. Los corredores se empujan según su peso.

### Controles

Cuatro acciones: izquierda, derecha, saltar (mantenido, más alto) y acción (usar el primer objeto), más la pausa. Teclado, mando y botones en pantalla en móviles y tabletas. En **Ajustes → Controles** (también en el menú de pausa) cada tecla y cada botón del mando de una acción se cambia por separado, y se puede añadir otro (hasta tres); el mando funciona en cuanto se conecta (disposición estándar), también en los menús. Se guarda en cada dispositivo.

### Cualquier pantalla

El juego ocupa la ventana de un móvil (en vertical u horizontal), una tableta, un ordenador o un monitor panorámico, nítido en cualquier pantalla; los menús se reorganizan según el espacio. En la carrera la imagen mantiene su forma 16:9, así que todos ven la misma parte del circuito, y en pantallas táctiles los botones van donde no tapan nada: debajo de la imagen en vertical, a los lados en horizontal, encima de las esquinas solo si no hay sitio. Con una imagen pequeña, el marcador se dibuja más grande.

### Sonido

Una música por circuito y otra para los menús, que se funden al cambiar. Los efectos de sonido (saltos, monedas, cajas, cada objeto, golpes, explosiones, muelles, caídas, checkpoints, la cuenta atrás, la meta, los menús) se crean al momento con la Web Audio API, así que los únicos archivos de sonido son la música. **Ajustes → Sonido** (también en el menú de pausa): un volumen y un interruptor para la música y otro para los efectos, guardados en el dispositivo. Los navegadores solo dejan sonar una página tras el primer toque, clic o tecla; la música empieza entonces.

### Objetos y monedas

Las cajas vuelven 3 segundos después de cogerlas. Cada corredor lleva dos objetos en cola; lo que da una caja depende del puesto (los últimos reciben los más fuertes).

| Objeto | Qué hace |
|---|---|
| Monedas | +3 monedas |
| Mina | Se suelta detrás; cae desde donde se suelta hasta quedar en el suelo, una plataforma o una plataforma móvil (que la lleva), y solo entonces puede explotar; explota cuando alguien se acerca (su dueño, cuando ya se ha alejado), o sola a los 20 s |
| Doble salto | Un segundo salto en el aire durante 10 s |
| Bola de fuego | Rueda hacia delante y aturde al primer corredor que encuentra |
| Turbo | Más rápido que la velocidad máxima durante un momento |
| Buscador | Vuela a través de todo hacia el corredor justo delante. Nunca para los primeros |
| Escudo | Para el siguiente golpe, pinchos incluidos, durante 5 s. Sobre todo para los primeros, nunca para los últimos |
| Cometa | Raro: tras un aviso de 2 s (en la pantalla del primero, como con el buscador) aturde al primero |
| Imán | Durante 8 s atrae todas las monedas a cuatro casillas, también las soltadas |
| Rayo | Para los últimos: todos los que van delante corren a media velocidad 3 s (un escudo lo para; a una estrella no le afecta) |
| Intercambio | Cambia el sitio con el corredor justo delante (posición, velocidad, punto de control). Nunca para los tres primeros puestos |
| Estrella | Para los de atrás: 8 s más rápido, brillando y con destellos, y nada le hace daño (las criaturas que toca caen); un agujero sí lo devuelve |
| Cohete | Para los últimos: 20 s más rápido y rompiendo cajas sea cual sea el cuerpo |

Un golpe aturde al corredor y le hace soltar de 2 a 4 monedas, que rebotan en el suelo para quien las coja hasta que desaparecen 5 segundos después. Las monedas de la pista se cogen una vez por corredor. Las monedas sirven para comprar colores en la [tienda](#la-tienda-y-los-colores).

### La tienda y los colores

Cada cuerpo tiene **15 colores**, cada uno con su nombre: **3 gratis** desde el principio, **9 a la venta en la tienda** (**Tienda** en el menú y en la sala de espera) con las monedas ganadas corriendo (100, 150, 200, 250, 300, 400, 500, 600 y 800), y **3 colores de medalla** que nunca se venden, dibujados como metal brillante:

- **Bronce**: quedar entre los 3 primeros en todos los circuitos con ese cuerpo.
- **Plata**: quedar entre los 2 primeros en todos los circuitos con ese cuerpo.
- **Oro**: ganar en todos los circuitos con ese cuerpo.

Para las medallas da igual el color que se lleve, solo cuenta el cuerpo; la tienda muestra cuántos circuitos llevas («3/5»), y las tarjetas de circuito (la votación, la contrarreloj) llevan una medalla de oro, plata o bronce con tu mejor puesto allí con el corredor elegido. Cuando una carrera desbloquea un color de medalla, los resultados lo dicen, una línea por color (una carrera puede desbloquear dos o tres a la vez). Un color comprado es del jugador para siempre, para ese cuerpo; comprar pide una segunda pulsación para confirmar y comprueba las monedas con el guardado de la cuenta leído de nuevo, así que dos dispositivos nunca gastan las mismas monedas. Al elegir corredor solo se ofrecen los colores que tienes. Los colores solo cambian el aspecto. Un invitado compra con las monedas guardadas en su dispositivo y conserva lo comprado al guardar su progreso.

### Circuitos

Cinco circuitos de unos dos minutos: una **pista de atletismo** (llana, llena de vallas y fosos), un **castillo**, una **jungla**, una **montaña nevada** (hielo y puentes de cuerda) y unas **cuevas de setas** (dos pasadizos que se cruzan). Lo que manda atrás siempre se ve: un agujero o pinchos. Comparten sus elementos: muelles, aceleradores, plataformas móviles, aplastadores (por arriba son seguros), criaturas que andan, saltan o sacan pinchos, cajas que solo rompe el pesado, túneles bajos para el bajo, pasarelas para el alto, un pasadizo secreto y un pasaje en el que se entra cayendo encima. El barro reduce la velocidad a la mitad y el salto desde él llega a poco más de la mitad de altura. Cada circuito tiene aceleradores en varios sitios y caminos altos: plataformas tres casillas por encima, sobre vallas, pinchos o barro, con monedas y un grupo de cajas, a las que se sube saltando desde suelo firme (no desde el barro); ir por debajo nunca es más lento que antes. Las monedas van en grupos de tres como mucho y las cajas en grupos de tres repartidas en distancia y altura (al menos nueve grupos por circuito) para que nadie las coja todas.

### Invitados

Un invitado corre online solo con un nombre de corredor. El hub no guarda nada de su progreso (se queda en el dispositivo) y nunca sale en los rankings globales, hasta que **Guarda tu progreso** le añade un email y una contraseña y convierte al mismo corredor en una cuenta completa. Un invitado sin usar se borra a los 7 días.

### Contrarreloj

Solo contra el reloj en cualquier circuito, con el mejor tiempo guardado en el dispositivo. No necesita hub y no da monedas ni ranking (nadie la comprueba).

## Arquitectura

Cada jugador ejecuta la misma carrera en su pantalla. Solo viajan las **entradas**, de jugador a jugador por WebRTC; el hub guarda las cuentas y presenta a los jugadores, y nunca ejecuta una carrera.

```text
 ┌─────────────────────────┐            ┌─────────────────────────┐
 │ Navegador del jugador A │  WebRTC,   │ Navegador del jugador B │
 │ app/   pantallas, sala, │◄─directo──►│ app/   lo mismo         │
 │        dibujo, mandos   │ entradas y │                         │
 │ rules/ RaceSim, 60/s    │  mensajes  │ rules/ el mismo RaceSim │
 └────────────┬────────────┘            └────────────┬────────────┘
              │ HTTPS: cuenta, guardado, presencia,  │
              │ señalización, salas públicas, reloj  │
              └───────────────► Hub ◄────────────────┘
                  (aquí no corre ninguna carrera)
```

### Capas

| Carpeta | Qué hay | Reglas que sigue |
|---|---|---|
| `src/rules/` | La carrera (`RaceSim`): cuerpos, física, objetos, minas y proyectiles, checkpoints, resultados; el corredor automático y los bots; las reglas de la sala (corredores, lista de bots, sorteo de la votación) | Determinista: solo enteros, 60 ticks por segundo, una casilla son 100 unidades; el azar solo sale de la semilla de la carrera. Sin navegador, sin red, sin reloj |
| `src/tracks/` | Los cinco circuitos, hechos por tramos (`course.ts`), y un circuito corto de pruebas | Datos comprobados por tests (pista de atletismo llana, grupos de monedas, cajas repartidas) |
| `src/app/` | La página: pantallas, cuentas, perfil y ajustes, la sala y sus carreras por red, la contrarreloj, la música y los efectos de sonido (`audio.ts`, y `sounds.ts`, que convierte lo que pasa en la carrera en sonidos), la colocación para cualquier pantalla (`layout.ts`), el dibujo (circuitos, decorado, miniaturas), los controles | Todo lo que llega de otro jugador se comprueba antes de usarlo |
| `scripts/hub.ts` | Un hub para tu red, guardado en `.hub/` | Escucha en 127.0.0.1; el servidor del juego le pasa `/v1` |
| `test/` | Determinismo, física, objetos, circuitos, equilibrio, bots, reglas de la sala, el perfil, 8 jugadores con mala red y una prueba en Chrome real | Los ejecuta el CI del repositorio |

### La carrera por la red

- **Rollback.** `Netplay` ejecuta `RaceSim` con un retardo de entrada que elige el anfitrión según la ida y vuelta medida (como mucho 3 ticks, 50 ms). El corredor propio responde al instante; los demás se predicen (se mantiene su última entrada unos ticks y luego se suelta) y se corrigen al llegar la entrada real, volviendo atrás y repitiendo.
- **El mismo estado en todas partes.** La carrera usa solo enteros y la semilla de la partida; los objetos, el sorteo de la parrilla y los «errores» de los bots salen de `Rng` con esa semilla. Los tests comparan el hash del estado de cada pantalla tick a tick, con lag, variaciones y pérdidas.
- **Los bots** se calculan dentro de `RaceSim.step()` a partir del estado y la semilla, así que no necesitan red y se repiten igual en un rollback.
- **Salir.** Si se corta la conexión de un jugador, desaparece en todas las pantallas en el mismo tick y la carrera sigue.

### El protocolo de la sala

Alrededor de las carreras, los jugadores se mandan mensajes pequeños por las mismas conexiones. Cada uno se comprueba al llegar (`parse` en `room.ts`); cualquier otra cosa se ignora.

| Mensaje | De | Qué dice |
|---|---|---|
| `pf.hi` | todos | nombre, cuerpo y color, listo o corriendo |
| `pf.bots` | el anfitrión | los bots de la sala (en cada cambio y a quien llega) |
| `pf.vote` · `pf.cancel` | el anfitrión | se abre una votación, que se cierra a una hora del reloj del hub; o se cancela |
| `pf.pick` | todos | el voto de un jugador |
| `pf.ping` · `pf.pong` | el anfitrión · todos | la ida y vuelta, para elegir el retardo |
| `pf.start` | el anfitrión | id de la partida, circuito, corredores, retardo, parrilla y bots: todas las pantallas empiezan la misma carrera |

### Qué guarda el hub

Las cuentas y los nombres de corredor (uno por cuenta, únicos), la sesión recordada, el perfil en el guardado en la nube (cuerpo, color, carreras, victorias, monedas, mejores tiempos, colores comprados, mejor puesto por cuerpo y circuito; se escribe sobre la versión leída, así que nunca se pierde un cambio hecho desde otro dispositivo), los invitados y quién está ahora en cada sala (las salas públicas se llaman `pub:platformer:<id>`). Nada de las carreras.

## Sistemas de Mesh2Play que usa

| Paquete | Piezas | Para qué las usa el juego |
|---|---|---|
| [`@mesh2play/sdk`](/es/packages/sdk) | `Mesh2Play` | Registro, entrada, sesión recordada, invitados y `upgrade`, el perfil con `load` y `save` |
| [`@mesh2play/hub`](/es/packages/hub) | `createHub`, `HubClock`, `HubError` | El hub local (`scripts/hub.ts`); que la votación se cierre a la vez en todas las pantallas; errores legibles (nombre ocupado, sala llena) |
| Servicios del hub | los servidores STUN/TURN (`iceServers`), presencia y señalización, salas públicas (`quickRoom`, `publicRooms`), límites de sala, salir de una sala, invitados, personajes | Que los jugadores se encuentren entre redes distintas, las salas, la partida rápida, la lista de salas públicas, ocho corredores por sala, los nombres de corredor |
| [`@mesh2play/mesh`](/es/packages/mesh) | `HubSignaler`, `PeerLinks`, `Netplay` | Conexiones WebRTC directas entre los jugadores de una sala; la carrera con rollback |
| [`@mesh2play/sync`](/es/packages/sync) | `RollbackSim` | La forma que sigue `RaceSim` para que `Netplay` pueda guardarla, restaurarla y repetirla |
| [`@mesh2play/core`](/es/packages/core) | `Rng`, `seedFrom`, `hashState` | Azar igual en todas las pantallas; hashes del estado en los tests |
| [`@mesh2play/rules`](/es/packages/rules) | `rollDrops`, `DropTableSchema` | Las tablas de objetos por puesto |
| `@mesh2play/world` | `TileMap` | Las casillas y colisiones de los circuitos |
| [`@mesh2play/client`](/es/packages/client) | `ActionInput` | Teclado, mando y botones táctiles como cuatro acciones, con teclas configurables |

Para saber más: [Determinismo](/es/guide/determinism), [Online como en local](/es/recipes/netplay), [La red de jugadores](/es/guide/mesh-network), [Salas con amigos](/es/recipes/rooms) y [El hub](/es/guide/hub).

## Fases

Seis fases, cada una jugable al terminar.

1. **Motor y controles** *(hecha)*: la carrera de 1 a 8 jugadores, los tres cuerpos, empujones, checkpoints, rollback, dibujo, `ActionInput`.
2. **El juego de verdad** *(hecha)*: cuentas e invitados, el perfil en la nube, salas públicas y privadas, la sala de espera, la votación, jugadores que entran y salen.
3. **Cajas, objetos y monedas** *(hecha)*: los trece objetos, monedas en la pista y por puesto, golpes que hacen soltar monedas.
4. **Circuitos** *(hecha)*: los cinco circuitos y sus elementos, el equilibrio entre cuerpos, los bots y la tienda de colores con sus colores de medalla.
5. **Hub publicado y progresión** *(la siguiente)*: un hub en internet (la demo de la documentación lo usará), entrar con Google, rankings de mejor tiempo y de victorias, resultados firmados por los jugadores (y de ahí las monedas, ver abajo).
6. **Entrega**: una página aquí con el botón **Jugar** a pantalla completa, un zip descargable y la siguiente versión de la librería.

## Decisiones y riesgos

- Un jugador por pantalla, como cualquier juego online; la página con varios jugadores a la vez (`?test=N`) es solo para pruebas y para el CI.
- Cada carrera es independiente; el premio son monedas, que se gastan en colores. Los colores de medalla (bronce, plata, oro) nunca se venden: se ganan en todos los circuitos.
- Hasta la fase 5, las monedas las suma el propio juego de cada jugador a su guardado en la nube, así que un juego modificado podría darse monedas. Los colores solo cambian el aspecto, así que en la carrera no hay nada en juego; con los resultados firmados por los jugadores, las monedas vendrán del hub.
- Ocho jugadores con rollback cargan la simulación: se mantiene ligera, con instantáneas pequeñas, y se mide en los tests con 8 jugadores y mala red.
- Los empujones se ven raros con mucho lag: las correcciones se suavizan en pantalla.
- La contrarreloj no tiene ranking porque nadie la comprueba; los rankings llegan con los resultados firmados por los jugadores (fase 5).
- Esperar a todos deja que un jugador que se va retenga la sala para siempre; acabar poco después del ganador deja fuera a los más nuevos. La cuenta final tras el podio (con un límite de un minuto) evita las dos cosas.
- El sonido nunca toca la carrera: solo lee lo que ha pasado, así que no puede hacer que las pantallas difieran.
