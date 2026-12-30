---
description: "Weave, la red de Mesh2Play: cómo se enlazan dos personas, directas, llevadas por otro jugador, por un edge hub o por TURN, y qué pasa cuando falla un enlace."
---
# Weave: la conexión

**Dos personas se enlazan directamente entre sí. Si no pueden, las lleva otra de las presentes, sin poder leer lo que pasa.** `joinWorld` lo hace todo; esta página cuenta qué ocurre. La parte de la librería que lo hace se llama **Weave**.

<Drawing name="connection" />

## Cómo se abre una conexión

| | Camino | Qué cuesta | Se usa cuando |
|---|---|---|---|
| 1 | **Directo** (WebRTC, con los STUN del hub para que cada jugador sepa su dirección pública) | Nada | Casi siempre |
| 2 | **Por un jugador conectado a ambos**: un tercero de la sala, o un vecino de la malla del juego presentado para la pareja | Nada; ese jugador envía unos KB/s más | No hay conexión directa; la directa va por TURN; o es mucho más lenta que pasar por ese jugador (un desvío) |
| 3 | **Un [edge hub](https://github.com/serot-dev/mesh2play/tree/main/packages/edge)** (opcional, un servidor pequeño tuyo) | Ese servidor | Tienes uno, y ningún jugador igual de cercano puede llevar a la pareja |
| 4 | **TURN** (opcional, de un proveedor o propio) | Lo que cobre el proveedor, solo por esas parejas | Lo has configurado, y nadie puede llevar a la pareja |
| 5 | **El hub**, para los mensajes de la sala: sin juego en directo | Las peticiones del hub | Nada de lo anterior funcionó |
| 6 | **Un mensaje claro** | — | Nada de lo anterior fue posible |

- **Los mensajes de la sala** (quién está, listo, corredor, votos, chat) **llegan siempre**, por el hub si no hay otra cosa, así que dos jugadores que no pueden conectarse se siguen viendo y saben por qué no pueden jugar juntos.
- **Lo que ningún jugador puede llevar.** Algunas redes (algunas oficinas, colegios y wifis públicas) solo dejan salir tráfico web, por TCP en el puerto 443. Las conexiones entre navegadores necesitan UDP, así que ahí solo pasa algo que esté en el 443: un edge hub, o un TURN con TLS en el 443 (`turns:…:443`). Lo mismo para dos jugadores solos en redes difíciles sin nadie más conectado.

| Montaje | Quién se conecta para jugar en directo |
|---|---|
| Directo + los jugadores | La gran mayoría |
| + un edge hub, o un TURN con TLS en el 443 | Prácticamente todos |
| Ninguno de los dos | Todos menos las redes que bloquean UDP y las parejas que nadie puede llevar, que siguen compartiendo la sala y saben por qué no pueden correr |

Una carrera envía unos 15 KB/s por pareja de jugadores (los mandos, no vídeo), así que un ordenador lleva unas cuantas parejas sin que su jugador lo note.

## Cómo se entra

1. El jugador inicia sesión en el [hub](/es/guide/hub) y registra una clave de dispositivo.
2. `HubSignaler` lo anuncia en la sala de la malla del juego (`m:<app>`) y en su sala, si está en una, y recibe una muestra de los jugadores que ya están.
3. Los saludos WebRTC pasan por la API HTTP del hub: consulta rápido mientras hay uno en marcha, cada 25 s en reposo, cada 5 s en los ordenadores (reciben a los que llegan).
4. Una vez enlazado un jugador, **las nuevas presentaciones viajan por la malla**: un jugador enlazado con los dos pasa las señales, selladas (`SignalRelay`). Solo se pregunta al hub cuando nadie está enlazado con ambos o no volvió nada en 1,5 s.

```ts
import { joinWorld } from 'mesh2play';

const world = await joinWorld({ hub: session, app: { id: 'my-game', version: '1' }, things: { hero }, sight: 300 });
```

`joinWorld` hace todo esto. Las piezas de debajo (`PeerLinks`, `Weave`, `Areas`, `DualTopic`) están en [@mesh2play/weave](/es/packages/weave), para un juego que quiera las suyas.

## Enlaces, porteadores y quién sigue ahí

- **Cada jugador llega a todos los demás de su sala** (`Weave`): directamente, a través de un jugador enlazado con los dos (de la sala, o un vecino de la malla del juego), o por el hub para los mensajes de la sala. Lo que pasa por otro va sellado de extremo a extremo. Ver [Weave](/es/guide/connection).
- **A un jugador que se va sin decir nada se le nota en unos dos segundos** (como hace SWIM): a un enlace callado un segundo se le envían pings, y sin respuesta se pide a dos jugadores enlazados con ambos que también le hagan ping. WebRTC solo tarda de varios segundos a treinta. Un enlace que pierde un tercio de sus mensajes nunca se da por caído.
- **Los ordenadores llevan, los móviles son llevados**: un ordenador mantiene más vecinos y pasa más; una pareja cuyo enlace directo va por TURN la lleva un ordenador enlazado con los dos, si hay uno cerca.
- **Resistencia al eclipse**: `PeerLinks` guarda una cuarta parte de sus plazas para los enlaces que abre el propio jugador, así que unos desconocidos que llaman no pueden quedarse con todos.
- **Los viajes de ida y vuelta los mide la pila WebRTC del propio jugador**, nunca se toman de lo que un par dice de sí mismo.

## Conexiones abiertas por la malla

Una conexión WebRTC necesita unas pocas señales antes de abrirse (una llamada, una oferta, una respuesta, las direcciones). Por el hub, cada una espera a una consulta: un segundo o dos en total, y unas ocho peticiones que paga el hub. Cuando una de las conexiones del jugador ya llega al otro (un vecino de la malla, un jugador de la sala, un vecino de zona), las señales van a través de ese jugador:

- **Una clave firmada una vez.** Cada jugador firma su clave de sellado una vez por página con la clave de su aparato (su id es su clave pública), y la clave llega al otro a través del que está en medio. Quien la recibe comprueba la firma: nadie por el camino puede poner su propia clave en su lugar.
- **Señales selladas.** Después, las señales van selladas, como todo lo que se lleva: contienen las direcciones de red de cada jugador, y el que está en medio no ve ni las señales ni las direcciones.
- **Unas pocas idas y vueltas.** En la [arena](/es/guide/open-world), el 87 % de las conexiones se abren así (el 98 % en una aglomeración); en Chrome, un jugador que se acerca a otros tres abre la conexión que le faltaba sin ninguna señal por el hub.
- **El hub cuando hace falta.** Si nadie está conectado a los dos, las señales van por el hub como antes. Si la clave del otro no vuelve por este camino en 1,5 s, o una conexión señalizada así falló, esa pareja usa el hub durante un minuto, y un jugador al que le llegan señales por el hub responde por el mismo camino.
- **También los móviles.** Pasan las señales de otros jugadores (unos cientos de bytes para abrir una conexión), salvo que el jugador haya desactivado ayudar a otros.

## La malla del juego

Cada jugador de un juego, esté en la sala que esté, está en la sala de malla del hub `m:<app>`. Su presencia da la **nota pública** de cada jugador: dispositivo, red y lugar en el Netmap (el resto de la nota queda para el staff). Con ella, cada jugador mantiene **vecinos** (`GameMesh`):

- **Los más cercanos en el Netmap, primero ordenadores**: cuatro en un ordenador, dos en un móvil o una tablet, y uno elegido al azar, para que la malla nunca se parta en islas.
- **Con calma**: cada 30 s el vecino más lejano se cambia por uno al menos un 30 % más cercano, de uno en uno, nunca uno que lleve o sea llevado; a un vecino que cierra la conexión se le deja en paz 10 minutos; las conexiones con jugadores de fuera de la sala que nadie usa se cierran al minuto; pasado `maxLinks` (tres veces los vecinos) se cierran primero las menos útiles.

**Los relevos salen de la malla.** Un jugador de una sala que lleva 6 s sin un camino en directo hasta otro (o solo por TURN) le presenta hasta dos de sus propios vecinos: ordenadores sin saturar, que le llegan sin TURN y los más cercanos a ambos en el Netmap, primero los relevos probados (los que ya conectan sin TURN con un jugador de red difícil). El otro jugador se conecta a ellos por la sala de malla, y ellos llevan a la pareja. Un relevo que ya está conectado a ambos y es mucho más rápido que el camino directo también la lleva: las rutas de internet a menudo no son las más cortas, y un vecino en medio puede ganarles (un **desvío**: al menos 20 ms y una quinta parte más corto, mantenido mientras siga siendo 5 ms más corto).

**Las escenas son una capa por encima.** Hay un solo sistema para cualquier juego, pequeño o enorme: `joinWorld` abre las conexiones del juego una vez, y el jugador está en una escena cada vez. La escena solo dice con quién conectarse: en una sala de hasta 16 plazas, todos con todos (un solo salto, el menor retraso posible); en una sala más grande y en el [mundo abierto](/es/guide/open-world), cada uno con los jugadores cercanos. En cualquiera de ellas, dos que no pueden conectarse directamente van a través de otro jugador. Los mensajes de una escena van solo a sus jugadores: un vecino de la malla lleva bytes sellados y nunca los recibe, y lo que envíe como si fuera de la escena se descarta.

## El Netmap

Cada jugador tiene un lugar en el **Netmap** (coordenadas de red de Vivaldi, con alturas), de modo que la ida y vuelta entre dos jugadores cualesquiera es aproximadamente la distancia entre sus lugares, sin medirla nunca. Cada ida y vuelta medida en una conexión mueve un poco al jugador, como un muelle que tira hasta su longitud:

`x ← x + 0.25 · w · (rtt − ‖x − xⱼ‖) · u(x − xⱼ)`, con `w = e / (e + eⱼ)`

donde `e` es lo que se han equivocado sus predicciones (se fía más del más seguro de los dos), y una mediana de las cinco últimas muestras evita que un paquete tardío mueva nada. La altura es la parte de su propia conexión de acceso (un móvil con datos está más alto que un ordenador con fibra). En un internet simulado de 40 jugadores en cinco ciudades, la pareja mediana se predice con un 2 % de error. El lugar viaja en la nota de presencia (`g=x,y,h`) y en los mensajes de los vecinos.

## El TURN el último, y la red de cada jugador

- **El TURN solo lleva lo que ningún jugador puede.** Cada 3 s cada jugador mira cómo van sus conexiones; mientras un ordenador conectado a ambos les llegue sin TURN, lleve menos de cuatro parejas y no sea más de 40 ms más lento, lleva él a la pareja (y la sigue llevando mientras no sea más de 80 ms más lento, para que el camino no cambie a cada momento), y la conexión por TURN queda de reserva. `turn: 'direct'` usa siempre la conexión directa.
- **La red de cada jugador.** `probeNat` pregunta una vez a los STUN del hub, sin enviar nada a nadie más: un NAT **fácil** mantiene un solo puerto público para todos los destinos (la mayoría de routers de casa), uno **difícil** abre un puerto nuevo para cada uno (habitual con datos móviles); también dice si el UDP está bloqueado y si hay IPv6. `reachesHard` marca a un relevo probado. La lectura `?net` y el panel de staff lo muestran.
- **Menos reintentos.** Una pareja que no consigue conectar lo vuelve a intentar a los 15 s, luego el doble cada vez, hasta 5 minutos, y al momento si el otro llama, si cambia la red o con `retryNow()`.
- **Lo que un navegador no puede hacer.** Los navegadores no pueden abrir puertos propios, así que los trucos nativos (muchos puertos a la vez, adivinar el siguiente puerto) no están a su alcance.

## Dos carriles: fiable y rápido

Cada `send` acepta un carril:

```ts
conn.send({ t: 'buy', item: 'potion' });                // fiable: llega y en orden
conn.send({ t: 'pos', x, y }, { reliable: false });    // no fiable: puede perderse, nunca espera
```

En TCP un solo paquete perdido congela todo lo que viene detrás (*head-of-line blocking*). En el carril no fiable, una posición perdida simplemente se sustituye por la siguiente. Regla práctica: **estado que se reenvía igualmente → no fiable; acciones y valor → fiable.** Los transportes sin carril no fiable lo entregan de forma fiable, así que tu código no cambia.

## Cuando la subida de un jugador está llena

Lo que envía un jugador sale una vez por cada uno de los demás, así que lo primero que se agota es su subida: un móvil con poca cobertura, una línea de casa con una videollamada. El navegador pone en cola lo que no cabe y nunca lo tira: cada estado llega entonces detrás de todos los anteriores, cada vez más tarde. En Chrome, en una línea donde cabe un tercio de lo que se envía, los estados tenían 9 s a los 12 s, y seguían creciendo.

`PeerLinks` mira cuánto ha esperado lo que dio a cada conexión, no un presupuesto fijo, así que vale para cualquier línea y cambia con ella:

- **Solo espera lo último.** Cuando algo ha esperado 25 ms, el estado más nuevo de cada cosa ocupa el sitio del anterior, y sale primero lo que más ha esperado: ninguna cosa se queda olvidada. La misma línea y la misma prueba: 80 ms en el caso medio, y tantos estados como caben.
- **Lo que debe llegar sale siempre** (`reliable`), y lo urgente va antes que el resto: el resultado de un golpe, una entrada que cambió, un ping.
- **Cada conexión por su cuenta.** Un jugador con mala conexión recibe más de tarde en tarde lo que los demás reciben entero.
- **Pide menos.** Los jugadores que miran a otro lado reciben dos actualizaciones por segundo en vez de cinco, y este no hace de relevo para más parejas.

Di de qué es cada mensaje con `key`, para que uno más nuevo lo sustituya (`send(peer, state, { reliable: false, key: 'door' })`): un mensaje no fiable sin `key` se tira mientras no hay sitio. `joinWorld` los nombra todos. `links.full`, `weave.full` y `world.net().full` dicen cuándo pasa. No hay nada que configurar.

## Se cura solo

1. Un relevo que se va: la pareja toma al momento a otro jugador conectado a ambos, o el hub; 6 s después se le presentan relevos nuevos.
2. Un vecino que se va: la siguiente revisión se conecta al siguiente más cercano.
3. Una conexión directa que se rinde (un móvil que cambió de red o se durmió) se cierra por los dos lados, y el que la perdió abre otra al momento, señalizada a través de un jugador unido a ambos (unos 0,1 s en Chrome en un mismo ordenador) o del hub; mientras tanto los mensajes van por un relevo. Una que se pierde una y otra vez se vuelve a abrir una vez cada 10 s, y cuando cambia la red todas las parejas lo intentan de nuevo al momento. Una que el otro lado cerró a propósito (se fue, o no la necesita) no se vuelve a abrir.

Aunque desaparecieran todos los relevos a la vez, las partidas siguen un paso más abajo y vuelven a subir en cuanto los jugadores se conectan de nuevo. Nadie tiene que reiniciar nada: el hub no guarda ninguna lista de relevos, solo la presencia de la sala de malla, que caduca como cualquier sala.

## Qué hace un relevo

Reenvía bytes entre dos jugadores conectados a él, y nunca los lee: los mensajes que pasan por otro van sellados de extremo a extremo (ECDH sobre P-256 y AES-GCM, con el remitente y el destinatario atados a cada mensaje, así que un relevo no puede leerlos, cambiarlos, repetirlos ni falsificarlos). Las claves públicas viajan por el hub, que garantiza quién envió cada señal, o por la malla, firmadas con la clave del aparato de su jugador. Un mensaje fiable llega en orden, se confirma de extremo a extremo y se reenvía hasta que lo está: un relevo que se va, o el cambio a otro camino, no pierde nada. Cada relevo lleva como mucho 64.000 bytes por segundo por pareja y el presupuesto de cuatro parejas en total; pasadas cuatro parejas dice que está ocupado, y las nuevas buscan en otro sitio.

## No solo juegos

Nada en Weave es de juegos: lleva mensajes entre navegadores. Chats, pizarras y editores colaborativos pueden usarlo igual. Está hecho para mensajes pequeños (64 KB/s por pareja llevada: no para vídeo ni archivos grandes); los relevos son otros usuarios, así que una aplicación con poca gente conectada se apoya más en el hub o en un TURN; y un relevo no puede leer los mensajes pero sí ve quién habla con quién, cuándo y cuánto: una aplicación con datos sensibles debería decirlo, o dejar que cada usuario desactive lo de llevar a otros.

## Lo aprendido de otras redes entre usuarios

Las redes que se apoyan en los ordenadores de sus usuarios ya han fallado antes: un error que tiró muchos a la vez, y cuya carga pasó a los demás hasta tirarlos también. Qué riesgo era cada uno, y por qué aquí no pasa:

| Riesgo | Cómo lo evita Weave |
|---|---|
| Una versión con un fallo tumba los nodos a la vez | Un relevo solo reenvía bytes sellados entre dos jugadores conectados a él, así que nada dentro de un mensaje puede tumbarlo |
| La sobrecarga se contagia de nodo en nodo | Un relevo avisa cuando está ocupado, cada pareja tiene un presupuesto de bytes, y lo que lo supera se descarta en vez de acumularse; las conexiones pasado `maxLinks` se cierran. Peor servicio, nunca un hundimiento |
| Todos se reconectan a la vez tras un fallo | Las conexiones fallidas esperan 15 s, luego el doble cada vez; los sondeos esperan más con algo de azar |
| La red no funciona sin ellos | Los relevos son una capa más: las conexiones directas, el hub y el TURN funcionan sin ellos |
| Los móviles no pueden ser nodos | Nunca llevan a nadie y mantienen dos vecinos |
| Un nodo usado como proxy gratis | Un relevo solo reenvía este protocolo, entre dos jugadores conectados a él, dentro de un presupuesto de bytes |
| Un nodo que lee, falsifica o retrasa | Sellado de extremo a extremo; uno que se va se sustituye al momento. Uno que solo retrasa aún no se mide |

## El registro y los interruptores

`onRoute` informa de cada cambio de camino hacia cada jugador: mándalo a tus registros. Para ver los caminos de cada jugador desde el hub, envía `describeConnections` con `HubSignaler.setInfo`: mira [Quién está conectado](/es/guide/operations#quien-esta-conectado). Para apagar la malla del juego sin publicar nada, limita su sala a un jugador: `roomLimits: { 'm:': 1 }` en Node, `'room_limits' => ['m:' => 1]` en PHP; las salas llevan entonces solo entre sus propios jugadores.

## Si algo falla, y qué sigue

- Dos personas no se ven: [Cuando algo falla](/es/guide/troubleshooting) dice cómo saber por qué vía están enlazadas.
- Parte de tu gente está en redes que lo bloquean todo menos la web: [STUN y TURN](/es/guide/turn).
- Sin `joinWorld`, pieza a pieza: [@mesh2play/weave](/es/packages/weave).
