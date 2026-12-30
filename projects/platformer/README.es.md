# Carrera de plataformas

Un juego de carreras de plataformas de 1 a 8 jugadores por sala, hecho con [Mesh2Play](https://serot-dev.github.io/mesh2play/es/). Desarrollado por Serot.Dev · Licencia MIT · [English](README.md)

Nadie espera a nadie: tu corredor va en tu pantalla al instante, y los demás se predicen exactamente a partir de los botones que envían, de jugador a jugador por WebRTC (la carrera es determinista: enteros a 60 ticks por segundo). El corredor de quien no está (el móvil bloqueado, sin señal) se queda quieto en todas las pantallas y sigue desde ahí; quien cierra o recarga la página vuelve a su carrera; quien se va desaparece de todas las pantallas al instante. El hub guarda las cuentas y las salas con sus plazas, y presenta a los jugadores; nunca ejecuta la carrera.

**Juega online:** [Carrera de plataformas en la documentación](https://serot-dev.github.io/mesh2play/es/games/platform-race#jugar) (carreras online cuando el hub de la demo esté en marcha; la contrarreloj siempre). **En tu ordenador:** [Jugar en tu ordenador](#jugar-en-tu-ordenador).

## Jugar en tu ordenador

Necesitas [Node.js](https://nodejs.org) 22.12 o más reciente. El juego necesita dos programas en marcha a la vez, cada uno en su terminal: el **hub** (cuentas y salas) y el **juego** (la página). En Windows escribe `npm.cmd`; en macOS y Linux, `npm`.

1. **Instalar, una vez.** En la carpeta raíz del repositorio de Mesh2Play (o en esta carpeta, si solo has descargado el juego):
   ```powershell
   npm.cmd install
   ```
2. **Terminal 1, el hub.** Déjalo funcionando; guarda las cuentas en `.hub/` (borra esa carpeta para empezar de cero):
   ```powershell
   cd projects\platformer
   npm.cmd run hub
   ```
   Muestra `hub on http://127.0.0.1:8080/v1/health (data in .hub/)`.
3. **Terminal 2, el juego:**
   ```powershell
   cd projects\platformer
   npm.cmd run dev
   ```
4. **Juega:** abre `http://localhost:5173`, pulsa **Jugar** y crea una cuenta o juega como invitado.

Si el juego dice que no encuentra el hub, la terminal 1 no está en marcha.

### Qué probar

- **Correr contra bots:** Sala privada → Crear sala → elige corredor → elige el nivel y **Añadir bot** → **Listo**. Se abre la votación y empieza la carrera.
- **Correr contra ti mismo:** abre una ventana privada (u otro navegador), crea otra cuenta y entra en la misma sala con su código.
- **En el móvil:** en la misma wifi, abre la dirección que muestra la terminal del juego en *Network*.
- **La tienda:** gana monedas corriendo (contra bots, por ejemplo) y compra colores; queda en el podio en todos los circuitos para los colores de medalla.
- **La contrarreloj:** solo contra el reloj; funciona incluso sin el hub.

Los jugadores de otras redes se conectan gracias a los servidores STUN públicos y gratuitos que reparte el hub; los jugadores cuyas redes no permiten conexión directa (algunas operadoras móviles y routers de casa) juegan a través de otros jugadores con [Weave](https://serot-dev.github.io/mesh2play/es/guide/connection): los ordenadores llevan a otros, algo que se puede quitar en los ajustes (**Ayudar a otros a conectarse**). Como último recurso, arranca el hub con un TURN: `CF_TURN_KEY_ID` y `CF_TURN_API_TOKEN` para el de Cloudflare, o `TURN_URLS` y `TURN_SECRET` para uno propio (coturn). `GOOGLE_CLIENT_ID` añade **continuar con Google**. Para poner el juego online para todos, ver [Publicar la demo](https://serot-dev.github.io/mesh2play/es/games/platform-race#publicar-la-demo). El diseño completo (cómo funciona una sala, la arquitectura, los sistemas de Mesh2Play que usa, las fases) está en la documentación: [Carrera de plataformas](https://serot-dev.github.io/mesh2play/es/games/platform-race).

Las pantallas: **título** → **¿cómo quieres jugar?** (**iniciar sesión**, **crear cuenta** o **jugar como invitado**: solo un nombre de corredor; y **continuar con Google**, si el hub lo tiene) → **menú principal**, y desde ahí:

- **Partida rápida**: eliges corredor y entras directamente en la **sala pública** más llena con sitio (o en una nueva, si todas están llenas).
- **Salas públicas**: las salas públicas con jugadores y cuántos hay en cada una; entra en una o abre una nueva.
- **Sala privada**: **crear sala** (tiene un código de seis caracteres y un enlace de invitación) o **entrar con un código**.
- **Contrarreloj**: eliges corredor y circuito (con tu récord en él) y corres solo contra el reloj. Funciona sin el hub y no tiene monedas ni clasificación.
- **Clasificaciones**: los mejores tiempos de cada circuito y las carreras ganadas, y tu propio puesto. Una carrera cuenta con tres o más jugadores con cuenta que se queden a los resultados: cada tiempo lo confirman dos de los demás, cuyas pantallas vuelven a ejecutar la carrera.
- **Tienda**: colores para tus corredores, comprados con las monedas ganadas corriendo (ver [La tienda](#la-tienda-y-los-colores)).
- **Perfil**: carreras, victorias, monedas y mejores tiempos, y **Borrar cuenta**: tras «¿seguro?» (con la contraseña, si la tiene) la cuenta se borra del hub para siempre, el juego lo dice y vuelve a la pantalla de título.
- **Ajustes**: los **controles** (se puede cambiar cada tecla y cada botón del mando), el **sonido** (música y efectos, cada uno con su volumen y su interruptor) y el idioma. Todo se guarda en el dispositivo.

En cualquier sala esperas en la **sala de espera**: ocho huecos, quién está listo y el código si es privada. Nadie entra listo: pulsa **Listo** cuando lo estés (o antes **Cambiar corredor**). Cuando todos los de la sala están listos (dos corredores como mínimo, contando los bots), la votación se abre sola. Quien llega durante una carrera corre en la siguiente. En una sala caben ocho corredores: el propio hub rechaza al noveno («La sala está llena»).

Todas las pantallas se manejan con el ratón, el dedo, las flechas (Intro para aceptar, Escape para volver) o un mando (A / ✕ para aceptar, B / ○ para volver; en una lista, como el nivel de los bots, A pasa a su siguiente opción).

La sesión se recuerda en cada dispositivo. Tu cuerpo, tu color, carreras, victorias, monedas y mejores tiempos se guardan en tu cuenta, así que te siguen a cualquier dispositivo. El hub lo guarda todo en `.hub/` cada 10 segundos y al pararlo (Ctrl+C), así que al reiniciarlo se conservan todas las cuentas; borra la carpeta para empezar de cero.

Un **invitado** corre en línea como todos (partida rápida, salas públicas y privadas, contrarreloj) solo con un nombre de corredor, que queda reservado como cualquier otro. El hub no guarda nada del progreso de un invitado y un invitado nunca aparece en las clasificaciones: su historial se queda en ese dispositivo. **Guardar tu progreso** (abajo en el menú y en el perfil) añade un email y una contraseña, o una cuenta de Google: el mismo corredor pasa a ser una cuenta completa y el historial del dispositivo sube al hub. Un invitado que no se usa en 7 días se borra y su nombre de corredor queda libre. En un hub sin invitados, jugar como invitado ofrece solo la contrarreloj.

### Bots

Cualquiera en la sala puede llenar los huecos libres con **bots**: **Añadir bot** en la sala de espera, con el nivel elegido justo antes (**Principiante**, **Muy fácil**, **Fácil**, **Normal** o **Difícil**). Cada bot tiene un botón **Nivel** (pasa al siguiente) y **✕** (lo quita), en la pantalla de todos; todos ven los mismos bots, y se quedan aunque se vaya quien los puso. Funciona en salas privadas y públicas. Los bots siempre están listos, así que una persona y un bot ya pueden correr; todos van a por monedas y cajas de objetos (saltando a por las que tienen justo encima), usan sus objetos y ganan monedas y puestos en los resultados como cualquiera; Normal y Difícil además cruzan el barro a saltos. La carrera acaba cuando han llegado todas las personas, sin esperar a los bots que sigan corriendo. Si llega alguien y la sala pasaría de ocho corredores, el último bot se va para dejarle sitio.

Los bots los lleva la pantalla de quien los añade; sus botones salen de su propio estado, así que las demás pantallas los predicen igual, y siguen corriendo si ese jugador se va. Difícil corre a tope y usa cada objeto en cuanto lo tiene; Normal va algo más despacio en terreno despejado y guarda los objetos un momento; Fácil va más despacio aún, se para de vez en cuando y a veces falla un salto; Muy fácil y Principiante son más lentos y torpes aún, para quien empieza. Cerca de agujeros y obstáculos todos corren a máxima velocidad, así que ninguno se queda atascado.

## Publicarlo

Para publicarlo tú (tu dirección, tu hub) y ver cómo va de verdad:

- **Todo en un servidor** (Node.js 22.12+): `npm install` y luego `npm start`. Construye el juego y sirve la página y el hub en `http://127.0.0.1:8080`; pon HTTPS delante (por ejemplo `caddy reverse-proxy --from juego.ejemplo.com --to 127.0.0.1:8080`).
- **La página en GitHub Pages o en cualquier hosting estático:** `PLATFORMER_HUB=https://<tu hub> npm run build` y sube `dist/`. En GitHub, crea la variable del repositorio `PLATFORMER_HUB` y `.github/workflows/pages.yml` lo publica en cada push. El hub tiene que admitir la dirección de la página (`HUB_ORIGINS` con `npm run hub`, o el origen que pide el instalador del hub PHP).

La guía paso a paso, y qué mirar en un hosting gratuito, está en [Publicar la demo](https://serot-dev.github.io/mesh2play/es/games/platform-race#publicar-la-demo).

## Cómo es una carrera

1. Cada uno elige **corredor** (un cuerpo) y **color** y pulsa **Listo**. La parrilla de salida es como acabó la carrera anterior (el ganador delante; los recién llegados a la sala, detrás). Cuando toda la sala está lista, la votación se abre sola. Si alguien deja de estar listo antes de que se cierre (para cambiar de corredor), la carrera espera: nunca empieza sin él.
2. La sala **vota** el circuito durante 15 segundos. Cuantos más votos tiene un circuito, más probable es; el sorteo sale igual en todas las pantallas.
3. El **orden de salida** se sortea en cada carrera. Tres, dos, uno, ¡ya!
4. Recoge **monedas** por el camino y abre **cajas de objetos**. En la meta, cada puesto suma monedas: 10, 8, 6, 5, 4, 3, 2 y 1. Cuando el **podio** está completo (tres corredores en la meta; en una carrera de dos o tres, todos menos el último) empieza la **cuenta final**: los demás tienen un minuto para llegar, en pequeño en una esquina y en grande los diez últimos segundos. Si un minuto después del primero el podio sigue sin completarse (jugadores que han dejado de jugar), la cuenta final empieza igualmente. La carrera acaba cuando han llegado todas las personas (nadie espera a un bot) o se acaba la cuenta final; quien no ha llegado queda clasificado por lo que avanzó.
5. Los **resultados**, solos sobre la carrera terminada (desaparecen los indicadores de la carrera). Las monedas de cada corredor salen en dos partes: las del puesto y luego las recogidas por el camino («5 +12»). **Continuar a la sala** lleva a la **sala de espera**: allí entran y salen jugadores, cualquiera pone o quita bots, cada uno cambia de corredor o de color y, cuando todos han pulsado **Listo**, se abre la siguiente votación (**Resultados** en la sala los muestra otra vez). Los corredores que ya han cruzado la meta se ven transparentes y no estorban a nadie. Cada carrera es independiente. Durante la carrera, **Escape** (o **Start** en el mando) abre el menú de pausa: continuar, los controles, el sonido o abandonar la carrera; los demás siguen corriendo.

## Controles

| Acción | Teclado | Mando |
|---|---|---|
| Correr | ← → o A D | Stick izquierdo o cruceta |
| Saltar (mantén para más alto) | Espacio, ↑ o W | Botón inferior |
| Acción: usar tu primer objeto | E, Mayús o Intro | Botón izquierdo o derecho |
| Pausa | Escape | Start |

Se pueden cambiar en **Ajustes → Controles** (y desde el menú de pausa): cada tecla o botón del mando de una acción es un botón propio: púlsalo y después la tecla o el botón nuevo, y solo cambia ese; **+** añade otro (hasta tres por acción); **Controles por defecto** los deja como al principio. El mando funciona en cuanto está conectado y se pulsa uno de sus botones (la disposición estándar de casi todos los mandos); los menús también se manejan con él (cruceta o stick para moverte, A / ✕ para elegir, B / ○ para volver). Todo se guarda en el dispositivo.

## Cualquier pantalla

El juego ocupa toda la ventana, tenga la forma que tenga: un móvil en vertical o en horizontal, una tableta, un ordenador o un monitor panorámico, y se ve nítido en cualquier pantalla. Los menús se reorganizan según el espacio. En la carrera la imagen mantiene su forma 16:9 (todos ven la misma parte del circuito), tan grande como quepa; en móviles y tabletas los botones en pantalla van donde no tapan nada: debajo de la imagen con el móvil en vertical, a los lados con el móvil en horizontal (encima de las esquinas solo si no hay sitio).

## Sonido

Cada circuito tiene su música y los menús otra; al pasar de una a otra se funden. Efectos de sonido para saltos, monedas, cajas, cada objeto, golpes, explosiones, muelles, caídas, checkpoints, la cuenta atrás y la meta, y para los menús. **Ajustes → Sonido** (también en el menú de pausa) tiene un volumen y un interruptor para la música y otro para los efectos, guardados en el dispositivo. Los navegadores solo dejan sonar una página después del primer toque, clic o tecla, así que la música empieza entonces. La música (`public/music/*.mp3`) es del autor, o se usa con licencia: no está bajo la licencia MIT del código.

## Objetos

Llevas hasta dos, en cola, en el marco **Objetos** de arriba a la derecha: el hueco grande es el que usa el botón de acción (lleva su tecla) y el segundo pasa delante después. Lo que da una caja depende de tu puesto: los últimos reciben los objetos más fuertes.

| Objeto | Qué hace |
|---|---|
| Monedas | +3 monedas |
| Mina | La sueltas detrás y cae desde donde la sueltas sobre lo que haya debajo: el suelo, una plataforma o una plataforma móvil, que la lleva consigo. Mientras cae no puede explotar. Cuando alguien se acerca, explota (tú también, una vez te has alejado de ella): todos los que pilla la explosión salen despedidos, quedan aturdidos y sueltan monedas. Si nadie la toca, explota sola a los 20 segundos |
| Doble salto | Un segundo salto en el aire, durante 10 segundos |
| Bola de fuego | Rueda hacia delante y aturde al primer corredor que encuentra |
| Turbo | Más rápido que tu velocidad máxima durante un momento (su icono: dos flechas) |
| Buscador | Vuela tras el corredor que va justo delante de ti, atravesando paredes, y lo aturde. Nunca para los primeros |
| Escudo | Durante 5 segundos aguanta el siguiente golpe, mortal o no (una criatura, una mina, unos pinchos…). Sobre todo para los primeros, nunca para los últimos. Un agujero te sigue devolviendo al punto de control |
| Cometa | Raro. Tras un aviso de 2 segundos aturde a quien va primero; el primero ve «¡Viene un cometa!» y una marca sobre su cabeza, igual que con el buscador |
| Imán | Durante 8 segundos atrae todas las monedas a cuatro casillas, las de la pista y las que se han soltado |
| Rayo | Para los últimos. Todos los que van delante de ti corren a media velocidad durante 3 segundos (un escudo lo para y se rompe; a una estrella no le hace nada) |
| Intercambio | Cambias el sitio con el corredor que va justo delante: dónde está cada uno, a qué velocidad y el punto de control pasado. Si tu cuerpo no cabe donde estaba el otro (un túnel bajo), quedas justo detrás. Nunca para los tres primeros puestos |
| Estrella | Para los de atrás. Durante 8 segundos vas más rápido, brillas y sueltas destellos, y nada te hace daño: las criaturas que tocas caen, y minas, bolas de fuego, buscadores, cometas, rayos y pinchos no te hacen nada. Un agujero te sigue devolviendo al punto de control |
| Cohete | Para los últimos. Durante 20 segundos vas más rápido y rompes las cajas sea cual sea tu cuerpo |

**Golpes.** Una criatura, una mina, una bola de fuego, un buscador o un cometa te aturden un momento y **sueltas parte de tus monedas** (de 2 a 4): rebotan por el suelo y cualquiera puede cogerlas, tú también pasado un segundo, hasta que desaparecen a los 5 segundos. Caer en un agujero y los pinchos te siguen devolviendo al último punto de control.

## Los cuerpos

| Cuerpo | Velocidad | Salto | Peso | Agilidad | Su camino |
|---|---|---|---|---|---|
| Bajo | 4 | 2 | 2 | 4 | Cabe por huecos bajos |
| Alto | 3 | 4 | 3 | 2 | Llega a plataformas altas |
| Pesado | 3 | 2 | 4 | 3 | Rompe cajas, empuja a los demás |

Cada cuerpo suma 12, y cada circuito tiene un camino para cada uno. Con el corredor automático y sin objetos, los tres terminan cada circuito con menos de un 3 % de diferencia. Los corredores se empujan según su peso, durante un momento: dos que siguen pegados se atraviesan, así que nadie cierra el paso.

## La tienda y los colores

Cada cuerpo tiene **15 colores**, cada uno con su nombre: **3 gratis** desde el principio, **9 a la venta en la tienda** (**Tienda** en el menú y en la sala de espera) con las monedas ganadas corriendo (100, 150, 200, 250, 300, 400, 500, 600 y 800), y **3 colores de medalla** que nunca se venden, dibujados como metal brillante:

- **Bronce**: quedar entre los 3 primeros en todos los circuitos con ese cuerpo.
- **Plata**: quedar entre los 2 primeros en todos los circuitos con ese cuerpo.
- **Oro**: ganar en todos los circuitos con ese cuerpo.

Para las medallas da igual el color que se lleve, solo cuenta el cuerpo; la tienda muestra cuántos circuitos llevas («3/5»), y las tarjetas de circuito (la votación, la contrarreloj) llevan una medalla de oro, plata o bronce con tu mejor puesto allí con el corredor elegido. Cuando una carrera desbloquea un color de medalla, los resultados lo dicen, una línea por color (una carrera puede desbloquear dos o tres a la vez). Un color comprado es del jugador para siempre, para ese cuerpo; comprar pide una segunda pulsación para confirmar y comprueba las monedas con el guardado de la cuenta leído de nuevo, así que dos dispositivos nunca gastan las mismas monedas. Al elegir corredor solo se ofrecen los colores que tienes. Los colores solo cambian el aspecto. Un invitado compra con las monedas guardadas en su dispositivo y conserva lo comprado al guardar su progreso.

## Los circuitos

Unos dos minutos cada uno. Lo que te devuelve al último punto de control siempre se ve: un agujero (no hay suelo y caes) o los pinchos, también los de las **apisonadoras**, bloques con pinchos debajo que suben y bajan (pasa por debajo cuando están arriba; encima de ellas no hay peligro). Las monedas van en grupos de tres como mucho, y las cajas en grupos de tres repartidos (una en la pista, otra de un salto y otra muy arriba), al menos nueve grupos por circuito, así que nadie se las lleva todas.

- **Pista de atletismo**: recta, como una pista de verdad, y llena de obstáculos: vallas, la carrera de obstáculos (una valla con un foso justo detrás), parkour sobre los fosos, camas de pinchos con plataformas por encima, calles de aceleración y colchonetas de salto de altura.
- **Castillo**: sube a las murallas y baja a las mazmorras, con cuestas, colinas y hondonadas. Almenas que saltar, fosos que se cruzan sobre piedras (con lava muy abajo), almenas rotas entre las que saltar, trampas de pinchos, guardias y elevadores.
- **Jungla**: colinas, barrancos que se cruzan sobre troncos, ramas entre las que saltar, setas que te lanzan hacia arriba, criaturas, hondonadas con barro y tramos con un camino alto y otro bajo (un puente más rápido o una hondonada con barro que da monedas).
- **Montaña nevada**: desde el valle hasta la cima y bajada por el otro lado. Hielo, donde sigues deslizándote al soltar o al dar la vuelta; puentes colgantes sobre barrancos a los que les faltan tablas; rocas que saltar, criaturas en la nieve, nieve profunda que frena y bloques de hielo que rompe el corredor pesado.
- **Cuevas de setas**: un bosque de setas gigantes sobre una colina llena de cuevas. Cada cueva tiene dos pasillos que se cruzan, uno encima del otro: las setas te lanzan al de arriba, que es más rápido, y los agujeros de su suelo te devuelven al de abajo, con barro pero con monedas. Los dos salen al final: no hay callejones sin salida.

Los cinco tienen cajas, túneles bajos, pasarelas, un pasadizo secreto y un **paso**: cae encima de su entrada (hace falta saltar) y sales por su salida más adelante, saltándote el barro de en medio; la salida solo sirve para salir. Cada circuito lo dibuja a su manera: una trampilla en la pista, un pozo en el castillo, un tronco hueco en la jungla, una chimenea de hielo en la montaña y una seta hueca en las cuevas. Además de criaturas que caminan, hay unas que **saltan** y otras que **sacan pinchos** (si caes encima entonces, te hacen daño). Cada circuito tiene su propio decorado en tres capas apoyadas en el suelo.

El **barro** reduce tu velocidad a la mitad, y el salto desde él llega a poco más de la mitad de altura. Cada circuito tiene además **aceleradores** en varios sitios y **caminos altos**: plataformas tres casillas por encima, sobre vallas, pinchos o barro, con monedas y un grupo de cajas. Se sube saltando desde suelo firme (desde el barro no llegas); ir por debajo es igual que siempre.

## Código

| Carpeta | Qué hay |
|---|---|
| `src/rules/` | La carrera: cuerpos, objetos, circuitos, el paso determinista, las reglas de la sala (equipamiento, la votación), el corredor automático; una carrera ejecutada otra vez para confirmar su tiempo (`run.ts`) y su resultado (`result.ts`). Sin navegador ni red. |
| `src/tracks/` | Los circuitos, construidos por tramos (`course.ts`). |
| `src/app/` | La página: las pantallas (título, cuenta, menú, elegir corredor, salas, clasificaciones, perfil, ajustes), la sala y sus carreras por la red, la música y los efectos de sonido, la colocación para cualquier pantalla, el dibujo (circuitos, decorado, miniaturas), los controles y la navegación de menús con teclas o mando. |
| `scripts/hub.ts` | El hub para tu red, guardado en `.hub/`. |
| `test/` | Determinismo, física, objetos, elementos de los circuitos, equilibrio, reglas de la sala, 8 jugadores con mala red, las clasificaciones contra juegos modificados; y, en el repositorio de Mesh2Play, una comprobación en Chrome real. |

`?test=N` abre una página oculta con N jugadores lado a lado (cada uno un cliente completo, con un hub dentro de la página): es la que usa la comprobación en el navegador.
