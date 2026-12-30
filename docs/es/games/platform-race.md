---
description: "Platform Race, un juego de carreras online gratuito de 1 a 8 jugadores hecho con Mesh2Play: juégalo, descarga su código y ponlo en línea."
---
# Carrera de plataformas

Un juego de carreras de plataformas de 1 a 8 jugadores por sala, y el primer proyecto completo hecho con Mesh2Play. Está en el repositorio, en [`projects/platformer/`](https://github.com/serot-dev/mesh2play/tree/main/projects/platformer) (licencia MIT), con su README en [inglés](https://github.com/serot-dev/mesh2play/blob/main/projects/platformer/README.md) y en [español](https://github.com/serot-dev/mesh2play/blob/main/projects/platformer/README.es.md).

Esta página es su documento de diseño: qué es el juego, cómo jugarlo en tu ordenador, cómo está hecho y qué partes de Mesh2Play usa.

Un juego completo: la carrera y su red, las cuentas y las salas, las monedas y los objetos, cinco circuitos, los bots, la tienda de colores y unas clasificaciones que confirman los propios jugadores ([fases](#fases)).

## Jugar

<Demo src="/demos/platformer.html" code="projects/platformer/src/main.ts" title="Carrera de plataformas" :height="560" />

Las carreras online necesitan un hub: la demo publicada usa el de `PLATFORMER_HUB` (ver [Publicar la demo](#publicar-la-demo)); sin él ofrece la contrarreloj. La pantalla completa y abrir en otra pestaña están en la barra de encima del juego.

## Descárgalo

<a href="../../downloads/platform-race.zip" download>Platform Race (zip, 14 MB)</a>: el juego entero, sus circuitos, su música y su hub, por su cuenta: no hace falta el resto del repositorio. Descomprímelo, `npm install`, y sigue [Jugar en tu ordenador](#jugar-en-tu-ordenador) desde esa carpeta; para ponerlo en línea, [Publicar la demo](#publicar-la-demo). El código es MIT: cámbialo, haz otro juego con él. La música no (es del autor, o se usa con licencia): pon la tuya para publicar el tuyo.

## Jugar en tu ordenador

El juego necesita dos programas en marcha a la vez, cada uno en su terminal: el **hub** (cuentas y salas) y el **juego** (la página). Hace falta [Node.js](https://nodejs.org) 22.12 o más reciente.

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
- **Correr solo:** en una sala, cualquiera puede añadir [bots](#bots); la contrarreloj no necesita hub.

Si el juego dice que no encuentra el hub, la terminal 1 no está en marcha. Si el puerto 5173 está ocupado, Vite usa el siguiente y lo muestra.

## Publicar la demo

Esto es para desarrolladores que quieren publicar el juego ellos mismos y ver de verdad cómo va: en su propia dirección, con su propio hub, para cualquiera que tenga el enlace. Todo lo que sigue funciona con un fork o una copia de este repositorio; nada apunta al nuestro.

**Qué hace falta.** Dos partes:

- **La página:** archivos normales (HTML, JavaScript, música). Los sirve cualquier hosting estático, también los gratuitos (GitHub Pages, por ejemplo). Tiene que ir por **HTTPS**.
- **El hub:** da de alta a los jugadores, guarda sus cuentas y monedas y presenta a los jugadores entre sí; la carrera en sí va de jugador a jugador. Tiene que estar **siempre encendido**, ir por **HTTPS** y **guardar sus datos** entre reinicios.
- **El STUN ya es gratis:** el hub reparte por defecto servidores STUN públicos y gratuitos, y con ellos la mayoría de jugadores se conecta directamente. Algunas redes no permiten la conexión directa entre dos jugadores: algunas operadoras móviles, oficinas e institutos, y también algunos routers de casa, incluso entre dos aparatos de la misma Wi-Fi. El juego usa [Weave](/es/guide/connection): esos jugadores juegan a través de otro jugador conectado a ambos (de la sala, o un vecino de la malla del juego), y los mensajes de la sala van por el hub cuando no funciona nada más. Para las redes a las que no llega ningún jugador (las que bloquean UDP), y por si nadie puede llevarlos, añade un **TURN** con TLS en el puerto 443 (ver [TURN para la demo](#turn-para-la-demo)).

### TURN para la demo

El hub reparte el TURN a los jugadores con sesión iniciada junto con los servidores STUN; los jugadores no hacen nada. Un TURN solo lo usan las parejas que no pueden conectarse directamente, y una carrera envía unos pocos KB por segundo, así que un plan gratuito da para mucho. Dos formas:

- **Usuario y contraseña fijos, de cualquier proveedor.** Por ejemplo Metered: regístrate, abre **TURN Server → TURN Credentials → Add Credential** y copia las direcciones (`turn:…` y `turns:…`), el usuario y la credencial que muestra en `ice_servers` de `config.php`, después de los servidores STUN que ya hay:

  ```php
  'ice_servers' => [
    ['urls' => ['stun:stun.cloudflare.com:3478']],
    ['urls' => ['stun:stun.l.google.com:19302']],
    ['urls' => ['turn:…:80', 'turn:…:80?transport=tcp', 'turn:…:443', 'turns:…:443?transport=tcp'],
     'username' => '…', 'credential' => '…'],
  ],
  ```

  Es lo más sencillo. Todos los jugadores con sesión iniciada ven ese usuario y esa contraseña, así que alguien podría gastar tu cuota: elige un plan que no pueda cobrarte por sorpresa.
- **Contraseñas que caducan, generadas por el hub.** Con Cloudflare Realtime TURN, `'turn_provider' => ['provider' => 'cloudflare', 'key_id' => '…', 'api_token' => '…']` (con `npm run hub` o `npm start`, las variables `CF_TURN_KEY_ID` y `CF_TURN_API_TOKEN`): cada jugador recibe su propia contraseña de vida corta y la clave no sale del hub. Cloudflare pide tarjeta y, en el momento de escribir esto, tiene una cantidad gratuita al mes, cobra por GB a partir de ahí y ofrece avisos de consumo, no un tope de gasto.

Los planes gratuitos y los precios cambian; revísalos antes de contar con uno. No dejes nunca valores de ejemplo (`…`, `TU-TOKEN`) en `config.php`: el hub deja fuera un TURN que parece incorrecto y lo dice en el registro de errores de PHP, así que los jugadores se quedarían sin TURN ([STUN y TURN](/es/guide/turn#que-hace-cada-uno-y-como-ponerlo)).

### Opción A: todo en un servidor (lo más sencillo)

Una sola máquina sirve la página y el hub en la misma dirección, así que no hay nada que configurar entre ellos. Vale cualquier servidor con Node.js 22.12 o más reciente: un VPS pequeño o una máquina virtual gratuita siempre encendida.

1. En el servidor: `git clone` de tu fork, luego `cd projects/platformer` y `npm install`.
2. `npm start`: construye el juego en `dist/` y sirve la página y el hub en `http://127.0.0.1:8080`. Las cuentas se guardan en `.hub/` (con `HUB_DIR` en otra carpeta).
3. HTTPS delante, por ejemplo con [Caddy](https://caddyserver.com) y un dominio que apunte al servidor: `caddy reverse-proxy --from juego.ejemplo.com --to 127.0.0.1:8080` (Caddy consigue y renueva el certificado solo).
4. Que siga funcionando al cerrar la sesión y tras un reinicio (un servicio de systemd, o `pm2 start npm -- start`).
5. Abre `https://juego.ejemplo.com`: cuentas, salas y carreras funcionan.

### Opción B: la página en GitHub Pages y el hub en otro sitio

1. **El hub**, en una dirección propia (por ejemplo `https://api.ejemplo.com`):
   - **PHP** (cualquier hosting con PHP 8.3+): sube `hub-php` y ejecuta su instalador, como explica [El hub](/es/guide/hub#instalarlo-en-un-hosting-php). Cuando pida el origen del juego, da la dirección de la página (`https://tu-usuario.github.io`). Después, en `config.php`: invitados activados (`'guests' => ['ttl_days' => 7]`) y salas de carrera de ocho (`'room_types' => ['race' => ['max' => 8, 'visibility' => ['public', 'private'], 'hold_seconds' => 30]]`); y para las clasificaciones, `'committee_boards' => ['race.*'], 'lower_is_better' => ['race.time.*'], 'sum_boards' => ['race.wins']`.
   - **Node** (cualquier servidor, como en la opción A): `npm run hub` con `HOST=127.0.0.1` detrás de un proxy HTTPS, y `HUB_ORIGINS=https://tu-usuario.github.io` para que la página pueda usarlo.
   - **Uno que ya tienes:** sube el nuevo `hub-php` encima del viejo, conserva tu `config.php` y añádele lo de arriba que le falte. La primera petición actualiza la base de datos.
2. **Compruébalo:** `https://api.ejemplo.com/v1/health` responde `{"ok":true,…}`.
3. **Dile a la página dónde está su hub.** En tu repositorio de GitHub: Settings → Secrets and variables → Actions → Variables → **New repository variable**, llamada **`PLATFORMER_HUB`**, con la dirección del hub. Hay una variable por juego (`<JUEGO>_HUB`), así cada juego puede usar su propio hub o compartir uno.
4. **Publica:** Settings → Pages → Source: **GitHub Actions**, y sube a `main`. En un fork de este repositorio, el workflow de la documentación publica la documentación con el juego dentro; en un repositorio que solo tiene el juego (una copia de `projects/platformer`), su propio `.github/workflows/pages.yml` publica solo el juego.
5. Cualquier otro hosting estático funciona igual: `PLATFORMER_HUB=https://api.ejemplo.com npm run build` en `projects/platformer`, y sube la carpeta `dist/`.

Sin `PLATFORMER_HUB`, la página busca un hub en su propia dirección (opción A), y un enlace puede indicar uno: `…/platformer.html?hub=https://api.ejemplo.com`.

### Entrar con Google (opcional)

Los jugadores pueden continuar con su cuenta de Google, sin otra contraseña que recordar. Hace falta un id de cliente, gratis, de la [consola de Google Cloud](https://console.cloud.google.com/apis/credentials): **Crear credenciales → ID de cliente de OAuth → Aplicación web**, con la dirección de tu página entre los **orígenes de JavaScript autorizados**. Dáselo al hub (`'google_client_id' => '…'` en `config.php`; `GOOGLE_CLIENT_ID=…` con `npm run hub` o `npm start`) y el botón aparece solo: la página se lo pregunta al hub. Sin él todo lo demás funciona igual, y la página no le pide nada a Google.

### Dónde alojar el hub gratis

Los planes gratuitos cambian a menudo; revisa las condiciones antes de contar con uno. Lo que necesita el hub descarta varios tipos:

- **Las máquinas virtuales gratuitas siempre encendidas** sirven: una máquina entera que nunca se duerme y conserva su disco, para la opción A o para el hub de la opción B. Suelen pedir una tarjeta para verificarte, y sus límites pueden cambiar.
- **Las plataformas de apps gratuitas que se duermen** cuando nadie las usa (a menudo tras unos 15 minutos) hacen esperar al primer jugador mientras el hub despierta, y muchas no tienen un disco que sobreviva a un reinicio: se perderían las cuentas. Valen para probar un rato, no para una demo que se quede publicada.
- **Los hostings PHP gratuitos** con una comprobación de navegador delante de cada petición bloquean las llamadas desde una página en otra dirección, así que el hub de la opción B no funciona allí.
- **Lo más seguro:** un hosting PHP barato (unos pocos euros al mes) con el instalador, o un VPS pequeño con la opción A.

### Compruébalo de verdad

Dos jugadores en redes distintas (un móvil con datos y un ordenador en casa) en la misma sala privada: se ven, corren y los resultados coinciden.

### Problemas frecuentes

| Qué ves | Por qué | Qué hacer |
|---|---|---|
| El hub no responde, o da 500, justo después de editar `config.php` | Un error en el propio archivo (una coma o unas comillas que faltan), o unos datos de la base de datos que no puede usar | Lee el registro de errores de PHP del hosting; corrige esa línea. (Un STUN o TURN incorrecto ya no para el hub: se deja fuera y se apunta en ese registro) |
| «Too many requests» al jugar como invitado | Invitados por dirección y hora (`guests` → `per_ip_per_hour`, 5 por defecto); los jugadores de un mismo sitio comparten dirección | Súbelo, por ejemplo a 50 |
| Peticiones rechazadas (429) mientras se juega | `rate_per_minute`: 360 por minuto por jugador con sesión por defecto (el triple de 120). Una sala consulta cada 2 s, los saludos más deprisa, y un ordenador que hace de puente suma las suyas | Súbelo, por ejemplo a 1000, para una demo |
| La página dice que no llega al hub | La dirección de la página no está entre los orígenes permitidos del hub | Añádela (`allowed_origins` en `config.php`, `HUB_ORIGINS` en el hub local) |
| Un jugador de la sala aparece como **No se puede conectar** | Sus redes no les dejan encontrarse y ningún jugador ha podido llevarlos (no hay puentes conectados, o una red bloquea UDP) | Añade un TURN con TLS en el puerto 443 ([TURN para la demo](#turn-para-la-demo)). Para ver por qué, abre `chrome://webrtc-internals` **en el ordenador**: si llegan candidatos del otro lado (`remote-candidate`) pero la conexión acaba en `failed`, son las redes; si no llega ninguno, el hub no está pasando las señales (sus límites y registros) |
| Funcionaba, pero el móvil se cae | En un móvil, cambiar a otra app o pestaña, o bloquearlo, para el juego: su corredor se queda quieto, con el aviso «ausente», mientras la carrera sigue, y continúa desde ahí cuando vuelve el jugador | Nada, si fue un momento. Para mirar la conexión del móvil, conéctalo a un ordenador y abre allí `chrome://inspect`, en vez de cambiar de pestaña en el móvil |

Quien solo quiere probarlo en casa no necesita nada de esto: `npm run hub` y `npm run dev` (ver [Jugar en tu ordenador](#jugar-en-tu-ordenador)).

## El juego

- **Para quién:** jugadores que quieren una carrera rápida con amigos en el navegador, en el ordenador o en el móvil; y desarrolladores que quieren ver Mesh2Play en un juego terminado.
- **Qué demuestra:** salas con plazas y partidas rápidas, hasta 8 jugadores donde nadie espera a nadie (cada corredor va en su propia pantalla y los demás se predicen exactamente a partir de sus botones), jugadores que bloquean el móvil o recargan la página y siguen donde estaban, objetos aleatorios que salen iguales en todas las pantallas, bots, cuentas, invitados, guardado en la nube, teclado, mando y controles táctiles, cualquier tamaño de pantalla, y música y sonido.
- **Originalidad:** personajes, gráficos y nombres son propios del proyecto.

### Pantallas

Título → **¿cómo quieres jugar?** (entrar, crear cuenta, jugar como invitado o continuar con Google si el hub lo tiene) → menú principal: **partida rápida**, **salas públicas**, **sala privada** (crear una, con un código de seis caracteres y un enlace de invitación, o entrar con un código), **contrarreloj**, **clasificaciones**, **tienda**, **perfil** (con **borrar cuenta**: tras «¿seguro?», la cuenta se borra del hub, el juego lo dice y vuelve al título) y **ajustes** (controles, sonido, pantalla completa, idioma y, en un ordenador, **Ayudar a otros a conectarse**: si los jugadores que no pueden conectarse entre sí pueden jugar a través de él). Los ajustes también se abren desde la **ruedecita** de la esquina, en todas las pantallas (también antes de entrar, y en una carrera, donde tu corredor se para mientras están abiertos); en una sala o una carrera no incluyen el idioma, que recarga la página. Todas las pantallas funcionan con el ratón, con el dedo, con las flechas (Intro, Escape) o con el mando (A / B).

### Una sala

1. Cada uno elige **corredor** (cuerpo y color). Nadie entra listo: cada jugador pulsa **Listo**.
2. Cuando todos los de la sala están listos (dos corredores como mínimo, contando los bots), el anfitrión abre una **votación** de 15 segundos del circuito con el reloj del hub. Más votos hacen un circuito más probable, no seguro; el sorteo sale igual en todas las pantallas. Si alguien deja de estar listo antes de que se cierre (para cambiar de corredor), la carrera le espera.
3. La **parrilla de salida** es como acabó la carrera anterior: el ganador delante y los recién llegados a la sala detrás.
4. La **carrera**. Cuando el podio está completo (tres corredores en la meta; en una carrera de dos o tres, todos menos el último) empieza la **cuenta final**: los demás tienen un minuto, en pequeño en una esquina y en grande los diez últimos segundos (pitidos en los cinco últimos). Si un minuto después del primero el podio sigue sin completarse (jugadores que han dejado de jugar), la cuenta final empieza igualmente. La carrera acaba cuando han llegado todas las personas (nadie espera a un bot) o se acaba la cuenta final; quien no ha llegado queda clasificado por lo que avanzó.
5. Los **resultados**, con monedas por puesto (10, 8, 6, 5, 4, 3, 2, 1) separadas de las recogidas («5 +12»), solos sobre la carrera terminada (sin los indicadores de la carrera). **Continuar a la sala** lleva a la **sala de espera**: entran y salen jugadores, cualquiera pone o quita bots, cada uno cambia de corredor o de color, y la siguiente votación se abre cuando todos han pulsado **Listo**; desde allí se pueden volver a ver los resultados. Los corredores que ya han llegado se ven transparentes y no estorban a nadie.

Quien llega durante una carrera corre en la siguiente. Quien se va desaparece de todas las pantallas al instante y la carrera sigue. **Nadie corre por quien no está:** el corredor de un móvil bloqueado, o de una página en segundo plano, se queda quieto en todas las pantallas con el aviso «ausente», y el de quien pierde la señal frena y se queda quieto con el aviso «sin señal»; los dos siguen desde ahí cuando vuelve su jugador. Quien cierra o recarga la página vuelve a su sala, y a la carrera en el punto donde estaba su corredor. Los bots siguen aunque se vaya la pantalla que los llevaba. En una sala caben ocho corredores: el hub reparte las plazas, así que un noveno espera en la cola. Quien está más de 30 s sin señal pierde su plaza, y vuelve a entrar solo si hay sitio. El **anfitrión** abre las votaciones y da la salida (la carrera en sí no lo necesita): un ordenador antes que un móvil o una tablet, que se duermen y cambian de red, y luego el id más bajo; la misma respuesta en todas las pantallas. Si se va, le sustituye el siguiente.

### Bots

Cualquiera en la sala (privada o pública) añade bots en la sala de espera con cinco niveles: **Principiante**, **Muy fácil**, **Fácil**, **Normal** y **Difícil**, y cualquiera puede cambiar el nivel de un bot o quitarlo. Cada pantalla guarda todos los cambios y gana el último de cada bot (con el reloj del hub), así que todos ven los mismos bots, y se quedan aunque se vaya quien los puso. Los bots siempre están listos, van a por monedas y cajas de objetos (saltando a por las que tienen justo encima si el aterrizaje es seguro), usan sus objetos y ganan monedas y puestos como cualquiera. La carrera acaba sin esperarles y, si llega una persona y la sala pasaría de ocho, se va el último bot.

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

Todos los cuerpos suman 12 y cada circuito tiene un camino para cada uno. Con el corredor automático y sin objetos, los tres terminan cada circuito con menos de un 3 % de diferencia. Los corredores se empujan según su peso, durante un momento: dos que siguen pegados se atraviesan, así que nadie cierra el paso.

### Controles

Cuatro acciones: izquierda, derecha, saltar (mantenido, más alto) y acción (usar el primer objeto), más la pausa (Escape, o Start en el mando, que también la cierra). Teclado, mando y botones en pantalla en móviles y tabletas. En **Ajustes → Controles** (también en el menú de pausa) cada tecla y cada botón del mando de una acción se cambia por separado, y se puede añadir otro (hasta tres); el mando funciona en cuanto se conecta (disposición estándar), también en los menús (en una lista, como el nivel de los bots, A pasa a su siguiente opción). Se guarda en cada dispositivo.

### Cualquier pantalla

El juego ocupa la ventana de un móvil (en vertical u horizontal), una tableta, un ordenador o un monitor panorámico, nítido en cualquier pantalla; los menús se reorganizan según el espacio. En la carrera la imagen mantiene su forma 16:9, así que todos ven la misma parte del circuito, y en pantallas táctiles los botones van donde no tapan nada: debajo de la imagen en vertical, a los lados en horizontal, encima de las esquinas solo si no hay sitio. Con una imagen pequeña, el marcador se dibuja más grande.

### Sonido

Una música por circuito y otra para los menús, que se funden al cambiar. Los efectos de sonido (saltos, monedas, cajas, cada objeto, golpes, explosiones, muelles, caídas, checkpoints, la cuenta atrás, la meta, los menús) se crean al momento con la Web Audio API, así que los únicos archivos de sonido son la música. **Ajustes → Sonido** (también en el menú de pausa): un volumen y un interruptor para la música y otro para los efectos, guardados en el dispositivo. Los navegadores solo dejan sonar una página tras el primer toque, clic o tecla (el mando no cuenta): hasta entonces la esquina muestra un altavoz tachado que lo activa, y la música empieza con el siguiente, también si antes se rechazó (al entrar con un enlace de invitación).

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
| Intercambio | Cambia el sitio con el corredor con señal justo delante (posición, velocidad, punto de control); un cuerpo que no cabe donde estaba el otro, como en un túnel bajo, queda justo detrás. Nunca para los tres primeros puestos |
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

Un invitado corre online solo con un nombre de corredor. El hub no guarda nada de su progreso (se queda en el dispositivo) y nunca sale en las clasificaciones, hasta que **Guarda tu progreso** le añade un email y una contraseña, o una cuenta de Google, y convierte al mismo corredor en una cuenta completa. Un invitado sin usar se borra a los 7 días.

### Contrarreloj

Solo contra el reloj en cualquier circuito, con el mejor tiempo guardado en el dispositivo. No necesita hub y no da monedas ni clasificación (nadie la comprueba).

### Clasificaciones

El mejor tiempo de cada circuito y las carreras ganadas, con los nombres de los mejores y tu propio puesto. Una carrera cuenta cuando la corren tres o más jugadores con cuenta y se quedan a los resultados: la palabra de uno no basta, así que los demás confirman cada tiempo.

1. Una carrera es solo sus reglas, sus botones y lo que te hicieron los demás. Cuando acaba, la pantalla de cada corredor pasa a los demás ese registro (de 5 a 20 KB).
2. Cada uno de los demás la vuelve a ejecutar, unos milisegundos por fotograma. Confirma el tiempo si el registro da, tick a tick, lo que esa pantalla vio llegar durante la carrera, y si nadie empujó al corredor hacia delante ni cambió el sitio con él salvo corredores que estaban allí. Una pantalla que perdió su propia señal solo responde de lo que puede explicar.
3. Lo que dos de ellos dicen igual lo firman quienes corrieron como una marca, y el hub la pone en su clasificación, una vez (`committeeBoards`).

Un juego modificado que corre más, salta hacia delante o dice otro tiempo no se confirma. Solo se queda fuera de las clasificaciones: a nadie se le llama tramposo por ello. Lo que esto no distingue: un programa que pulsa los botones justos, y tres amigos que se ponen de acuerdo en una mentira; por eso los puestos no dan nada más que el puesto.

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
| `test/` | Determinismo, física, objetos, circuitos, equilibrio, bots, reglas de la sala, el perfil, la carrera en línea (cuatro pantallas y un bot con mala red, una pantalla cortada, uno que se va; lo que se hacen los corredores) y una prueba en Chrome real | Los ejecuta el CI del repositorio |

### La carrera por la red

Nadie espera a nadie ([Verified P2P](/es/packages/verified), con `joinWorld` de [`mesh2play`](/es/packages/mesh2play)):

- **Cada corredor es una carrera propia** (`soloStart`): su pantalla la ejecuta al instante con sus botones, a 60 ticks por segundo desde una hora de salida del reloj del hub, así que los ticks de todas las pantallas coinciden. Los demás se predicen exactamente a partir de los botones que envía (manda su estado cuando cambian, dos veces, y cada cuarto de segundo); una corrección que llega tarde se difumina en vez de saltar.
- **Lo que los corredores se hacen** lo decide la pantalla de a quien le pasa, con lo que ve (`contacts` en `online.ts`): una bola de fuego, un buscador o una mina que alcanza a su corredor, un empujón (el más ligero se mueve más), una moneda caída (se pide a su dueño, así que dos corredores nunca se la llevan a la vez). Los objetos que necesitan a los demás (rayo, intercambio, buscador, cometa) los apunta la pantalla de quien los usa, con el orden que ve. La entrada lleva el puesto del corredor, así que las cajas dan el mismo objeto en todas las pantallas.
- **Los bots** también son corredores, llevados por la pantalla del anfitrión; sus botones salen de su propio estado, así que los demás los predicen igual, y siguen corriendo si el anfitrión se va.
- **El final y los resultados** salen de cada corredor tal como lo envió su propia pantalla por última vez (`last` en la vista), nunca de una predicción, así que todas las pantallas muestran los mismos tiempos y puestos (`ending` en `online.ts`). Cuando acaba la carrera (se agota el último aviso, o han llegado todas las personas), cada pantalla para donde están a sus corredores sin terminar, y los resultados aparecen cuando todos han llegado o se han parado (a un corredor sin señal no se le espera más de 3 s).
- **Jugadores que no están.** Un corredor cuyo jugador dejó su pantalla no tiene nada pulsado desde ese momento (`away` en la vista): frena, resbala si está en hielo, y un enemigo todavía puede golpearlo. Uno del que no llega nada en 0,6 s frena y se queda quieto (`echo`). Un móvil que durmió ejecuta igual lo que se perdió al despertar, así que su corredor está donde lo veían los demás. Nadie choca con él, se sube encima ni le cambia el sitio, y al volver atraviesa a quien tenga encima hasta que se separan. Nada se para: la lectura de red (`?net`) siempre marca `waits 0`.
- **Lo que se perdió un jugador.** Una pantalla que estuvo fuera (el móvil dormido, sin señal, la página cerrada) no sabe qué pasó mientras tanto, así que no dice nada del final hasta preguntarlo a los demás (`pf.how`, `pf.known`): las llegadas que se perdió, o cómo acabó la carrera. Si todos se han ido, dice que no se sabe el resultado y la carrera no cuenta. Un corredor que llega a la meta cuando la carrera ya había acabado no la terminó, en ninguna pantalla.
- **Página cerrada o recargada.** El juego vuelve a la sala (`rooms.resume`) y pregunta por su carrera (`pf.back`); cualquiera de los demás contesta con cómo empezó y con el corredor tal como lo tenían, y el jugador sigue desde ahí. Su tiempo no cuenta para las clasificaciones: a su registro le falta una parte de la carrera.
- **Bots sin su pantalla.** Un bot corre en la pantalla de quien dio la salida. Si se va, o está ausente o sin señal 3 s, el primero de los jugadores que están sigue con él desde donde estaba (`keepBots`); si lo llevan los dos por un momento, uno cede (`onePerRunner`).
- **Abandonar la carrera** (el menú de pausa): los demás quitan a este corredor al instante; de vuelta en la sala, sin estar listo, hasta que el jugador pulse Listo para la siguiente. Solo empiezan una carrera los jugadores que contestan a los pings del anfitrión.

### El protocolo de la sala

Alrededor de las carreras, los jugadores se mandan mensajes pequeños por las mismas conexiones. Cada uno se comprueba al llegar (`parse` en `room.ts`); cualquier otra cosa se ignora.

| Mensaje | De | Qué dice |
|---|---|---|
| `pf.hi` | todos | nombre, cuerpo y color, listo o corriendo, ordenador o no |
| `pf.bots` | cualquiera | cada cambio a los bots de la sala, gana el último de cada uno (en cada cambio y a quien llega) |
| `pf.vote` · `pf.cancel` | el anfitrión | se abre una votación, que se cierra a una hora del reloj del hub; o se cancela |
| `pf.pick` | todos | el voto de un jugador |
| `pf.ping` · `pf.pong` | el anfitrión · todos | quién contesta: solo ellos corren |
| `pf.start` | el anfitrión | id de la partida, circuito, corredores, la hora del hub de la salida, parrilla y bots: todas las pantallas empiezan la misma carrera en el mismo momento |
| `pf.run` | todos, al acabar la carrera | el registro del corredor, para que lo comprueben los demás ([Clasificaciones](#clasificaciones)) |

### Qué guarda el hub

Las cuentas y los nombres de corredor (uno por cuenta, únicos), la sesión recordada, el perfil en el guardado en la nube (cuerpo, color, carreras, victorias, monedas, mejores tiempos, colores comprados, mejor puesto por cuerpo y circuito; se escribe sobre la versión leída, así que nunca se pierde un cambio hecho desde otro dispositivo), los invitados las salas con sus plazas (tipo `race`: ocho sitios, pública o privada, una plaza guardada 30 s para quien pierde la señal) y las clasificaciones. Nada más de las carreras.

## Sistemas de Mesh2Play que usa

| Paquete | Piezas | Para qué las usa el juego |
|---|---|---|
| [`mesh2play`](/es/packages/mesh2play) | `joinWorld`, `own`, `connectWeb` | El mundo de este jugador: salas con plazas (carrera rápida, lista pública, salas privadas con código y enlace de invitación, la cola de una sala llena), la vuelta tras recargar, las conexiones con los demás (WebRTC con el STUN del hub, a través de otro jugador o de un puente si no hay enlace directo), cada corredor como cosa `own`, quién está ausente, la lectura de red |
| [`mesh2play`](/es/packages/mesh2play) | `shared` | El resultado de cada carrera: quién confirmó el tiempo de quién, llevado por quienes corrieron, cuyas firmas lo ponen en las clasificaciones del hub |
| [`mesh2play`](/es/packages/mesh2play) | `Mesh2Play` | Registro, entrada (también con Google), sesión recordada, invitados y `upgrade`, el perfil con `load` y `save` |
| [`@mesh2play/hub`](/es/packages/hub) | `createHub`, `HubError` | El hub local (`scripts/hub.ts`, con el tipo de sala `race`); errores legibles (nombre ocupado, sala llena, enlace caducado) |
| Servicios del hub | salas con plazas firmadas por el hub (`roomTypes`), STUN/TURN (`iceServers`), señalización, invitados, personajes | Que los jugadores se encuentren entre redes distintas, salas, ocho corredores por sala, nombres de corredor |
| [`@mesh2play/weave`](/es/packages/weave) | `canCarry` | Si este aparato es un ordenador: los ordenadores llevan las votaciones antes que los móviles, y llevan a otros |
| [`@mesh2play/core`](/es/packages/core) | `Rng`, `seedFrom`, `hashState` | Azar igual en todas las pantallas; hashes del estado en los tests |
| [`@mesh2play/core`](/es/packages/core) | `rollDrops`, `DropTable` | Las tablas de objetos por puesto |
| [`mesh2play`](/es/packages/mesh2play) | `ActionInput` | Teclado, mando y botones táctiles como cuatro acciones, con teclas configurables |

Para saber más: [Determinismo y azar](/es/guide/determinism), [`mesh2play`](/es/packages/mesh2play), [Verified P2P](/es/packages/verified), [Salas y emparejamiento](/es/guide/rooms) y [Instalar el hub](/es/guide/hub).

## Fases

Seis fases, cada una jugable al terminar.

1. **Motor y controles** *(hecha)*: la carrera de 1 a 8 jugadores, los tres cuerpos, empujones, checkpoints, dibujo, `ActionInput`; en línea sin que nadie espere (Mesh2Play 0.5).
2. **El juego de verdad** *(hecha)*: cuentas e invitados, el perfil en la nube, salas públicas y privadas, la sala de espera, la votación, jugadores que entran y salen.
3. **Cajas, objetos y monedas** *(hecha)*: los trece objetos, monedas en la pista y por puesto, golpes que hacen soltar monedas.
4. **Circuitos** *(hecha)*: los cinco circuitos y sus elementos, el equilibrio entre cuerpos, los bots y la tienda de colores con sus colores de medalla.
5. **Hub publicado y progresión** *(hecha)*: un hub en internet (la demo de la documentación juega en él), entrar con Google, resultados firmados por los jugadores y clasificaciones de mejor tiempo y de victorias.
6. **Entrega** *(hecha)*: esta página con el botón **Jugar** a pantalla completa y el juego en un [zip](#descargalo), con Mesh2Play 0.5.

## Decisiones y riesgos

- Un jugador por pantalla, como cualquier juego online; la página con varios jugadores a la vez (`?test=N`) es solo para pruebas y para el CI.
- Cada carrera es independiente; el premio son monedas, que se gastan en colores. Los colores de medalla (bronce, plata, oro) nunca se venden: se ganan en todos los circuitos.
- Las monedas las suma el propio juego de cada jugador a su guardado en la nube, así que un juego modificado podría darse monedas. Se queda así a propósito: solo compran colores, y unas monedas firmadas por otros se perderían en las carreras que más se juegan (solo con bots, o dos amigos), donde nadie más puede firmar. Un juego cuyas monedas valgan algo las da con [`gives`](/es/guide/things#lo-que-da), como aquí las clasificaciones.
- Cada pantalla predice hasta siete corredores más en cada tick: la carrera de un corredor es pequeña (un corredor y lo que ha lanzado), y los tests miden cuatro pantallas y un bot con mala red.
- Los empujones y los golpes los decide la pantalla de quien los recibe, con lo que ve: con mucho lag dos pantallas pueden ver distinto un roce. Las correcciones se suavizan en pantalla, y las monedas solo las da su dueño.
- La contrarreloj no tiene clasificación porque nadie la comprueba.
- Esperar a todos deja que un jugador que se va retenga la sala para siempre; acabar poco después del ganador deja fuera a los más nuevos. La cuenta final tras el podio (con un límite de un minuto) evita las dos cosas.
- El sonido nunca toca la carrera: solo lee lo que ha pasado, así que no puede hacer que las pantallas difieran.
