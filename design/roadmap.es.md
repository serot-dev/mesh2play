[English](roadmap.md) · **Español**

# Hoja de ruta: todo lo que falta para la 0.5, y lo que espera a la 0.6

La lista que sigue el trabajo, al día con cada entrega, para que no se olvide nada de lo acordado. [El contrato de diseño](architecture.es.md) dice qué es cada pieza; esta página dice qué está hecho, qué falta y qué puede fallar en cada parte. Lo que la 0.5 quita o sustituye de la 0.4 está al final y se convierte en la guía de migración.

Estado: **hecho**, **en parte** (se dice lo que falta), **por hacer**.

## Reglas que cumple cada pieza

Valen para cada papel que puede tener un jugador (raíz, repetidor u hoja de un árbol; líder o miembro de un comité; quien lleva mensajes de otros; el propio hub), y cada pieza se prueba contra ellas en la red simulada antes de entregarla.

| Regla | Qué significa | Cómo se comprueba |
|---|---|---|
| Un jugador lento no ralentiza a nadie | Cada espera tiene un plazo. Un jugador que contesta tarde en un papel se trata como ido en ese papel y se sustituye; los demás nunca lo esperan. Una cola hacia un jugador nunca retiene los mensajes hacia otro | `SimNet.slow` en cada papel: la latencia de los demás queda como sin él |
| Un jugador que se va no detiene a nadie | Cada papel tiene un sucesor que toma el relevo en un arriendo (unos 2 s), desde el último estado confirmado | `crash`, `vanish` y `split` en cada papel, con varias semillas |
| Nada dos veces | Un líder por turno, una raíz por tanda, un dueño por cosa; cada acción, golpe y mensaje lleva un id y cuenta una vez; el hub da las plazas de una en una | Recuentos exactos después de cada fallo |
| Nada perdido | Lo confirmado está en dos sitios; lo que no, lo vuelve a enviar quien aún lo tiene | Totales exactos después de caídas y particiones |
| Nada falso | Lo que importa lo firma quien puede decirlo y se comprueba antes de contar; a un mentiroso se le encuentra y se le suelta | `SimNet.tamper`: un mentiroso en cada papel |
| Todo acotado | Cada mapa, cola y mensaje tiene un límite; lo que llega de la red se comprueba antes de usarlo | Fuzzing y límites de tamaño en los tests |
| Igual cada vez | Los tests simulados llevan semilla: un fallo encontrado una vez se vuelve a encontrar | `ARENA_SEED`, semillas de `SimNet` |
| Entregado entero | Los dos hubs idénticos (conformidad), documentación en inglés y en español, CHANGELOG, un test que fallaba antes de cada arreglo de código publicado y su fila en AUDIT, la CI completa | Cada entrega |

## 0.5

### 1 · Conexión y malla (Weave)

| Parte | Estado | Qué puede fallar, y cómo se evita |
|---|---|---|
| La red de cada jugador, TURN al final, portadores probados (3a); la malla del juego por latencia, las salas encima (3b); el mundo abierto, las multitudes, lo que puede ver cada uno, señales por la malla (3c-1 a 3c-4) | hecho | |
| Árboles para lo que siguen muchos (3c-5): totales exactos y firmados, valores, cada mensaje en orden, dos árboles, hojas que llevan un árbol que se queda sin repetidores | hecho | Un árbol cuya raíz se va: que lo lleve un comité, ver «Relevo de la raíz»; `world.topic` con una raíz fija sigue parándose con su raíz |
| Árboles por latencia | hecho | `distance` (los viajes de ida y vuelta del Netmap; `World` lo da): un jugador al que las cosas le llegan más tarde que directamente desde la raíz por 20 ms y una quinta parte manda una búsqueda por sus enlaces; la raíz la manda hacia abajo hasta donde le llegarían antes, y uno con hueco allí le ofrece sitio. Solo se mueve si es así de antes, una vez por minuto como mucho, con los que tiene debajo; nadie se enlaza con la raíz para preguntar. Dos continentes, 400 jugadores: la vigésima parte más lenta pasa de 130 ms a 80 ms; se movió uno de cada siete, y uno más en el minuto siguiente; ningún mensaje ni total se pierde mientras se mueven. Dos que se mueven uno bajo el otro a la vez salen del bucle enseguida |
| Jugadores que se han ido, detectados en unos dos segundos (sonda SWIM) | hecho | Una pestaña ocupada que contesta tarde se da por ida: sus conexiones vuelven cuando contesta otra vez |
| Una oferta o respuesta WebRTC perdida por el camino, enviada otra vez | hecho | |
| Un líder o una raíz lentos se sustituyen | hecho | El líder de un comité cuyos ticks se quedan más de medio arriendo por detrás durante un arriendo se sustituye, y un árbol que lleva un comité sigue al nuevo (800 ms tarde: seguido en 2,8 a 4,2 s); a los miembros nunca se les espera |
| Relevo de la raíz (la raíz de un árbol la lleva un comité: `world.shared` con `crowd`) | hecho | La raíz es el líder del comité, demostrado con un mandato firmado por la mayoría del comité anterior; los totales viven en el estado del comité; los árboles se quedan y solo cambia la cima; cada jugador vuelve a enviar su total, así que ninguno cuenta dos veces ni se pierde. Un recién llegado toma el primer mandato correcto que le enseñan: uno rodeado solo de mentirosos puede recibir uno falso (ve un estado falso y sus golpes esperan; nada falso llega a los demás). Un jugador que se perdió más de 8 cambios y lleva 10 s sin oír a su raíz toma una cadena entera que se sostiene, como haría un recién llegado |
| Dos comités empezados por separado se vuelven uno | hecho | Se encuentran directamente o a través de la multitud: un jugador que sigue a uno enseña a su líder el mandato del otro (firmado por su mayoría), y el peor cede; una sonda entre los dos árboles encuentra una partición. Dos comités empezados por separado en una multitud mezclada de 80 eran uno unos 2 s después |
| Un miembro que se va sin decir nada | hecho | Callado dos arriendos: sale y no se le elige en 10 s; a un miembro que sale se le avisa y nunca se presenta solo. Los candidatos también salen de la multitud (`far`), así que una multitud apiñada sigue encontrando un comité entero |
| **Suplente** (los ticks del líder nunca esperan a un líder nuevo) | hecho | El miembro que va después del líder (un ordenador antes que un móvil) es la raíz del segundo árbol y pasa por él el estado del líder, firmado por el líder; mientras los ticks del líder llegan tarde, cada miembro los predice y el suplente envía su predicción por su árbol; el tick del líder siempre gana. Un suplente que se calla se sustituye en medio segundo; el siguiente miembro se presenta medio arriendo después (un segundo suplente). La detección sigue los huecos de cada líder (media y desviación, como el temporizador de retransmisión de TCP; una predicción a los 2 ticks, un líder nuevo a los 6); un miembro solo vota cuando ya no oye él mismo al líder, y el líder nunca vota mientras le contesten sus miembros (lo que PreVote y check-quorum dan a Raft, sin la ronda de más); el elegido sigue desde su predicción; una pestaña que pasa a segundo plano, o un líder al que mataron y volvió en otro sitio (el `keep` del juego dice que no), pasa antes el mando, y un suplente o miembro que se fue a otro sitio sale en el acto; la raíz de un árbol es una hoja en el otro. Una matriz de fallos (líder, suplente, los dos, un miembro; caída, mudo, lento, cortado, ido a otro sitio) en mil semillas de cada uno: nunca dos líderes de un turno, ningún miembro mostrando lo mismo más de 250 ms (330 ms cortado solo de su suplente), cada golpe una vez. Jefe de mundo con 60: la espera más larga tras la caída, unos 0,5 s (unos 3 s antes) |
| El suplente en otra red que la del líder | hecho | `sameNetwork`: la conexión va por la red local, los dos lados se vieron en una misma dirección pública, o 3 ms como mucho; los demás miembros son jugadores de otras redes mientras haya suficientes, el suplente entre ellos |
| Un turno nuevo solo con mandato | hecho | Un miembro solo sigue un turno más alto con un mandato que sigue al que conoce, o (si no conoce ninguno, o uno demasiado viejo) votado por la mayoría de un comité que conoce casi entero, o con la palabra firmada de su propio líder de que cedió ante ese. Un jugador que puede llevar una cosa y dice que dirige un turno más alto (con un tick, un estado entero o de palabra) no se lleva a nadie |
| Saludar sin inundar el hub | hecho | El hub dice cuántos hay en una sala (`announce` da `n`); en una sala grande saludan unos 16 de sus ordenadores (los mismos durante una hora, luego otros), nunca un móvil; el mundo abierto no se vuelve a anunciar cada 15 s pasados 50 jugadores. 2.000 jugadores en un mundo abierto: unas 250 peticiones por segundo en vez de unas 1.400 |
| Menos peticiones al hub para un jugador de un mundo grande | hecho | Una consulta para la sala de malla y la escena (`also`, los dos hubs; `HubSignaler.carry`), y en una malla de más de 50 su presencia leída cada 2 minutos mientras todos los vecinos están conectados: unas 3 peticiones por minuto en lugar de 7 |
| Mensajes grandes en trozos | hecho | Cualquier mensaje WebRTC de más de 16 KiB (el estado entero de un comité, miles de totales) va en trozos numerados por el carril fiable, hasta 8 MiB; los incompletos están acotados y se descartan a los 15 s; `send` nunca lanza (AUDIT #442). El estado de un comité se comprueba con su hash una vez juntado |
| **Anclas** (`@mesh2play/anchor`, opcional: un proceso de Node en un servidor barato) | hecho | Un jugador que siempre está, en la lista del hub, que los jugadores encuentran al entrar: un WebSocket en el que cada lado demuestra su clave (`AnchorDoor`, `AnchorLink`). Abre enlaces (ninguna de sus señales pasa por el hub), lleva a las parejas que no pueden enlazarse (sellado: no puede leerlo), pasa lo que publica el staff y quién está vetado, y se la sortea la primera para vigilar lo que dan las cosas, que el hub acepta entonces sin límite. En Chrome con el UDP bloqueado, dos jugadores juegan 0,6 s después de abrirse la página del segundo. Si una se va: la siguiente, en uno o dos segundos; si no queda ninguna: como si nunca hubiera habido. A los vetados se les suelta; a quien la inunda, se le frena y se le suelta. 1.000 jugadores enlazados: un 3 % de un núcleo; 200 parejas jugando a través de ella: dos tercios. [Qué cuesta y cuándo no usarla](../docs/es/guide/anchors.md). No se hace, porque no aporta nada que no haya ya: miembro de comités (su líder ya es el más cercano, y nadie espera cuando se va), enlaces entre anclas (una pareja se encuentra en la de cualquiera de los dos). Cerca de la raíz de los árboles: 0.6 |
| Subida llena | hecho | Medida, no un presupuesto fijo: cuando algo espera 25 ms, solo sale lo último de cada cosa, primero lo que más ha esperado y antes lo urgente |
| Regiones | hecho | Los jugadores lejanos en el mundo nunca se enlazan (`Areas`); mundos por región (`joinWorld({ world })`); anclas por región, cada jugador en la más cercana, medida |
| El paquete `@mesh2play/weave` | hecho | `net` y `mesh` son uno; ver la tabla del final |
| Escenarios simulados grandes | hecho | `examples/storm`: un mundo abierto de 40 (en la CI) a 300 jugadores en dos continentes con líderes que se caen, una partición, pantallas lentas, tramposos y jugadores que se van; comprueba pantallas paradas, golpes perdidos o contados dos veces y honestos acusados; sus números, en Cómo funciona. `examples/arena` y `examples/worldboss`: mil en un sitio. Un ancla que se va: sus propios tests |

### 2 · Estado (Verified P2P)

| Parte | Estado | Qué puede fallar, y cómo se evita |
|---|---|---|
| `own`, `presence`, Ecos, búfer adaptativo, disparos comprobados contra lo que vio quien disparó (2) | hecho | |
| Comités para las cosas compartidas (3d-1): `world.shared` | hecho | El que se va lo dice y los demás siguen al momento; si la mayoría se va sin decir nada, los que quedan siguen a los 10 s; si se van todos, la toman los que la veían. Dos que se encuentran: sigue la cosa más antigua. Cada sala tiene la suya; un líder que miente (el hash de un tick, un total que nadie firmó) lo sustituye la mayoría de su comité; se rechazan los turnos por encima de 2^40 |
| Orden justo de las acciones | hecho | Dentro de un tick por cuándo se hicieron (el tiempo de cada una, 250 ms hacia atrás como mucho desde que llegó); con `fair`, una acción corre solo cuando ha pasado ese tiempo desde que se hizo, así estar cerca del líder no da ventaja (cada acción espera eso más) |
| El control sigue al contacto (la pelota) | hecho | `lead(state)`: la dirección pasa al jugador que dice el estado (antes entra en el comité), con un segundo entre una y otra como mínimo, nunca dos a la vez; mientras alguien la tiene, la dirección no va a un miembro más cercano |
| Predicción continua (`predict`) | hecho | Un miembro muestra el tick que toca por el reloj, predicho con las acciones que tiene, y lo que una predicción mostró y el tick del líder aún no tomó se sigue mostrando (nada va hacia atrás); una pantalla de fuera del comité muestra el estado más nuevo y lo corre por sí sola mientras el siguiente llega tarde (sin acciones ni posiciones: lo que la cosa hace por sí sola). Un líder que pasa el mando muestra mientras su propia predicción. En mil semillas de cada fallo ningún miembro mostró lo mismo más de 170 ms (250 ms antes); en el boss de mundo ninguna pantalla esperó más de 0,20 a 0,23 s tras caerse su líder (0,47 a 0,63 s antes) |
| Líder por latencia | hecho | Los miembros siguen elegidos por el hash ponderado (cada cosa en otros jugadores); el suplente es el más cercano de los que llevan lo mismo (`latency`: la ida y vuelta media en el Netmap a los jugadores de cerca), y el mando pasa a él, con un traspaso, cuando está más cerca por 20 ms y una quinta parte durante 3 s seguidos, pasados los primeros 10 s de un líder. Un miembro cuyo sitio declarado no encaja con la ida y vuelta que le mide el líder nunca se toma por cercano; un líder que miente sobre su propio sitio conserva el mando que tiene (igualmente podría negarse a pasarlo) |
| Ritmo de ticks según la cosa | hecho | Una guía en [el mundo abierto](../docs/es/guide/open-world.md#cada-cuanto-hace-tick): un combate 50 ms, un boss 100 ms (por defecto), una puerta o un cofre de 250 a 500 ms; menos ticks son menos mensajes, y con la predicción continua nadie los espera |
| Pocos candidatos | hecho | Un primer comité espera a tener tantos como pide (`waitMs`), luego juega con los que haya y dice que es `provisional` (menos de los que pide su importancia, haya quien haya); lo que da de valor queda, como en cualquier comité, dentro del límite bajo y en espera, salvo que lo firme un testigo de fuera |
| Dormir y despertar | hecho | `sleep` (en el mundo abierto): después de que los jugadores le hagan algo, cuando paran 2 s (cada 30 s si siguen; lo que el tiempo solo le hace nunca se guarda), su comité firma su estado y cuándo (cada miembro comprueba la hora con su propio reloj) y su líder lo guarda en el hub (`committeeSpaces`, los dos hubs: firmas de dos cuentas, ninguna invitada, baneada ni de un dispositivo retirado, una versión cada vez, 30 escrituras por minuto como mucho para cada firmante). El siguiente comité que empieza desde `spawn` lo lee, con lo que hacen los jugadores esperando 1,5 s como mucho (si el hub tarda más o está caído, sigue como recién creada mientras tanto, sin dar nada y sin guardarse nunca encima, y todo lo que hicieron los jugadores corre sobre lo que se guardó cuando se lee); lo que el tiempo le hizo es cosa del juego (`wake(state, sleptMs)`: curado, movido, botín desaparecido, o undefined: ya no es válida), lo mismo en cada miembro, que lee el hub y corre él mismo el tick en que despierta el líder (un líder que la despierta de otra forma es sustituido). Guardado por otra `version`: no se despierta. Dos que la despiertan a la vez se encuentran y uno cede; el hub guarda cada versión una vez. Un comité de uno no guarda nada. Caduca a los 90 días sin escribirse (`committeeKeepDays`) |
| Quieto mientras nada cambia | hecho | Tras tres ticks que no cambian nada, el líder de un comité envía a sus miembros un tick solo cada medio arriendo (los de en medio no cambiaron nada) y los demás reciben el estado una vez por segundo; la primera acción lo despierta. Un comité de tres que nadie tocaba: 10 mensajes por segundo en vez de 42; una puerta en una sala de seis: de 10 a 12 en vez de 39. Un líder que se va estando quieto se sustituye en menos de dos arriendos |
| `turns`, en vivo | hecho | Una capa fina sobre una cosa compartida (sin protocolo nuevo): jugadas de una en una en el orden en que se hicieron, cada una comprobada con las reglas sobre lo que dejó la anterior, y solo para el turno en que se hizo; la propia se ve al momento y se quita si se rechaza; tiempo por turno con medio segundo para lo que está en camino; dados iguales sea cual sea el tick en que salen. Una jugada hostil con la que falla el código de las reglas se rechaza sola. Un cliente modificado puede saber su próxima tirada justo antes de jugar (azar sellado cuando importa). Partidas asíncronas, guardadas en el hub: 0.6 |
| Lockstep para la partida (`lockstep(world, …)`) | hecho | Rollback sobre las plazas de una sala, que empieza en un momento del reloj del hub; solo órdenes para estrategia (`maxPrediction: 0`: no se adivina nada ni se hacen copias, salvo las de las comprobaciones). Una pantalla que se para un momento ejecuta lo que se perdió; quien se va queda fuera en el mismo tick para todos. Solo lo carga el juego que lo importa. La niebla de guerra contra un cliente modificado: 0.6 (`secret`) |
| Cosas ambientales (`world.ambient`) | hecho | Sin dueño y sin mensajes: cada pantalla calcula el estado a partir de la hora del hub con `at(tick, ctx)`, con números aleatorios iguales en todas para el mismo tick; una cosa `shared` de importancia `ambient` se rechaza |

### 3 · Confianza (Proof-of-Play, fase 4)

| Parte | Estado | Qué puede fallar, y cómo se evita |
|---|---|---|
| Firmas, cadenas de hashes, árboles de Merkle, recibos, auditorías, tribunales, reputación (de la 0.4) | hecho | Pasan a `@mesh2play/proof` |
| Acciones provisionales con tres resultados (`confirmed`, `conflict`, `undone`) | hecho | `attempt`: corre en los 3 s siguientes a hacerse o nunca, igual en cada miembro, así `undone` es definitivo; `ctx.refuse` da `conflict`; los miembros guardan los intentos de los últimos 6 s, y los de fuera del comité oyen los suyos con el estado (los 64 más recientes por los árboles de una multitud) |
| Testigos: lo que da una cosa, vigilado desde fuera de su comité | hecho | El hub sortea quién vigila (según quién pide y cuándo, así nadie va probando hasta que salga un amigo); el testigo corre cada tick y solo firma lo que sabe que es cierto, desde que la cosa estaba como nueva o por la palabra del anterior; no firmar no acusa a nadie, solo vale el límite menor y la espera. Los dos hubs, también los edge. Demuestra que se siguieron las reglas, no que jugara una persona |
| Deshacer en cadena en el hub | hecho | `POST /v1/admin/undo` (los dos hubs, con vista previa): lo que dio un recibo se sigue por donde haya pasado (regalado, soltado y recogido, vendido las veces que sea), con lo que se hizo con ello; se deshace cada venta y cada comprador recupera todo su dinero, o, si un vendedor ya no lo tiene, el último comprador se queda el objeto y el primer vendedor pierde lo que cobró; lo gastado se debe. Una devolución que dejara al vendedor en negativo crearía dinero (vender a un amigo, pasárselo a otro): no se paga nada que no se le quite a alguien. Lo que dan jugadores sin reputación está en espera un minuto (`committeeHoldSeconds`, opcional), algo más de lo que se tarda en descubrir una trampa; lo usará la auditoría de fuera. 10.500 operaciones al azar contestadas igual por los dos hubs; 360 historias al azar deshechas sin crear dinero |
| Un líder de comité que falla | hecho | Un miembro al que le sale otro hash lo dice a los demás; si la mayoría del comité dice lo mismo, lo sustituyen (no se le sigue en ese mandato, se elige otro al momento, queda fuera diez minutos, se le dice al hub como pista); uno solo pide el estado. Totales: cada 2 s cada miembro pide la firma de uno contado; uno del que el líder no tiene firma, dicho y pedido por los demás, lo sustituye. Dos de tres que mienten juntos: la auditoría de fuera |
| Estados firmados por el comité | hecho | Un jugador de fuera de un comité solo sigue a un líder que muestran sus mandatos (firmados por la mayoría del comité anterior), con multitud o en una sala: el líder los enseña con sus primeros estados de un mandato y a quien se los pide; al que solo dice que dirige no se le sigue. Cada estado es la palabra del propio líder por su conexión (a uno que miente lo destituyen sus miembros); firmar cada estado entre todos se descartó (una firma por miembro y tick) |
| Recibos de los comités (`gives`) | hecho | Lo que da de valor un tick confirmado pasa a un recibo `grant` firmado por el comité menos quien lo recibe, que su líder envía al hub (y el siguiente si se va), guardado una vez. El beneficiario de un recibo puede ser una clave de dispositivo: va a su cuenta (AUDIT #443, #444) |
| El valor que puede dar un comité | hecho | `committeeValuePerHour` (0 por defecto: solo jueces con reputación): los recibos firmados por jugadores sin reputación necesitan dos cuentas firmantes, ninguna invitada, y un jugador recibe así ese valor por hora como mucho, firmando cada uno para los demás hasta 20 veces eso (un boss da a todo un grupo: contado junto, quien firmaba se quedaba sin cupo y los últimos perdían su botín sin aviso; ahora lo ve el equipo) (los dos hubs); un comité de dos cuyo otro miembro recibe el botín no da nada |
| Misiones y drops en comités | hecho | Drops y recompensas: `gives`, solo de ticks confirmados; el paso de una misión (una muerte, una recogida, una entrega) es un regalo con un `kind` y `data`, una nota firmada por el comité en el libro de cuentas del jugador, nunca lo que dice una pantalla; los jugadores sin reputación solo dan y anotan, nunca quitan, mueven ni puntúan (los dos hubs) |
| Acciones firmadas por su jugador | hecho | Firmada una vez por quien la hace y corrida al momento; se comprueba solo donde no llegó directamente de su jugador, fuera del hilo de la página (0,001 ms de él en vez de 0,44 en Chrome). A un líder que corrió una que no puede enseñar, o que deja fuera a un jugador, se le sustituye, y lo que se inventó se deshace (sus últimos 8 s corren otra vez sin ello); no se firma ningún botín de un tick así. Las firmas son de una cosa, un juego y un mundo. Nunca un líder honrado en 16 minutos simulados de caídas, líneas lentas y jugadores que van y vienen |
| Posiciones que da un líder (`near`) | hecho | Cada miembro compara los sitios de los ticks de su líder con los de su propia pantalla: más de la mitad mal durante 3 s, para la mayoría de tres miembros o más, y el líder se sustituye (`places`), sin culpa. Con margen para lo que difieren las pantallas (tarde, redondeado, otros jugadores vistos): en los tests los honrados con 1,2 s de retraso y un quinto de los jugadores sin ver nunca se sustituyeron. Un juego que da a cada pantalla otros sitios cambia de líder una vez cada dos minutos como mucho. Una mentira sobre un jugador entre muchos no se descubre |
| Cada regalo se da una vez, a un solo jugador | hecho | Los dos hubs guardan qué regalos de comités se dieron (el `checkpoint` de un recibo con `sector` -1, o firmado por jugadores sin reputación): dos comités separados uno del otro, o dos jugadores que se ponen de acuerdo, nunca dan un cofre a dos jugadores |
| Avisos, veredictos y apelaciones; listas de baneo firmadas en la malla | hecho | Lo que dice cualquiera es una pista y no quita nada; solo tiene efectos un veredicto del staff, con un motivo que el jugador lee; apela una vez, también baneado, y todo vuelve si fue un error (`restore`). La lista de quién no puede jugar la firma el hub y pasa de jugador a jugador: se sabe en todas partes en segundos. Los dos hubs. En el panel: mira "El panel completo" |
| Que no se tome a nadie honrado por tramposo | hecho | Un comité sustituye a su líder sin culparlo; los navegadores que redondean distinto, las versiones, las líneas lentas, los fallos del paso y lo leído un momento antes se distinguen (`onFault`), y solo lo que un líder honrado casi nunca hace se le dice al hub, como pista; los estados son simples y están congelados, `dmath` da los mismos dígitos en todas partes |

### 4 · El hub y llevar el juego (fase 5)

| Parte | Estado | Qué puede fallar, y cómo se evita |
|---|---|---|
| Cuentas, invitados, salas con plazas, guardados, economía, STUN/TURN, quién está conectado, panel (de la 0.4 y la 0.5) | hecho | |
| Publicaciones: noticias, eventos, configuración y avisos firmados por el hub, con un id, una versión y un calendario | hecho | Un documento firmado que los jugadores se pasan (también de sala en sala, como ahora la lista de baneados); cada pantalla activa cada cosa a su hora con el reloj compartido, sin tareas programadas en el servidor. Lo que dice un documento del próximo minuto no cambia nunca, así que ningún comité corre un tick con dos configuraciones (publicando, cambiando y retirando al azar: nunca dos pantallas distintas); a un líder incomunicado más tiempo se le sustituye como `stale`, sin culparle. Los regalos, una vez por cuenta. Los dos hubs, iguales en 3.600 operaciones al azar |
| El panel completo | hecho | `/admin` en los dos hubs: avisos, veredictos y apelaciones, deshacer y devolver, publicaciones, un jugador, salas, mantenimiento, actividad; cada miembro del staff ve lo que permiten sus roles. Usado entero en Chrome, con pantalla de móvil, contra los dos hubs (telemetría: 0.6) |
| Rankings de suma en los dos hubs | hecho | `sumBoards` (`sum_boards`): cada recibo `score` final suma su puntuación una vez, un número entero de 1 a 10^12; un total nunca pasa de 2^53 − 1; conformidad: un recibo enviado otra vez, cero, negativo, con decimales, demasiado grande o un texto no suman nada |
| Partidas con jugadores de nivel parecido, con `joinWorld` (`world.rooms.match`) | hecho | La cola del hub daba el nombre de una sala de señalización, en la que un juego con `joinWorld` no podía entrar. Ahora el primero de los emparejados que pregunta hace una sala solo para ellos y los demás la encuentran, pregunten cuantos pregunten a la vez (los dos hubs, también con PostgreSQL); una búsqueda sobrevive a un móvil que se duerme, a un hub que se reinicia y a un grupo que cambia |
| Mundos (el selector de servidor) con `joinWorld` | hecho | `joinWorld({ world })`: sus jugadores tienen su propia malla y su propio mundo abierto (`m:<mundo>:<juego>`, `w:<mundo>:<juego>`), contados como jugadores del mundo en los dos hubs |

### 5 · Paquetes, código viejo y documentación

| Parte | Estado |
|---|---|
| Siete paquetes en lugar de catorce (tabla del final) | hecho: un juego solo lleva lo que usa, comprobado antes de cada versión (el juego online más pequeño 333 KiB, 111 comprimido; un inventario 9, de 97) |
| Quitar el código viejo (el modelo de anfitrión de la 0.4: sectores, `CrowdShards`, `WorldLinks`, `TribunalSession` y el resto de la tabla del final), cuando las piezas nuevas lo superen en los mismos tests | hecho: el boss de mundo con 60 a 300 jugadores alrededor, el raid y el boss de la arena sobre comités y árboles |
| Ejemplos reescritos sobre las piezas nuevas (boss del mundo, multitud, raid, fuzzing, benchmarks) | hecho: el boss de mundo (una multitud alrededor de un boss cuyo líder se cae, y una carrera por cofres), el raid (un comité con jueces que lo auditan), el boss de la arena, fuzzing de comités, árboles y mandatos |
| Guía de migración de la 0.4 a la 0.5, en inglés y en español | hecho |
| Documentación completa; ninguna exportación sin documentar, ningún código sin usar; cada sistema explicado en orden (Cómo funciona: conexiones, tipos de cosas, comités, árboles, hub, servidores opcionales), al día con cada parte | hecho: lo que quedaba del modelo con anfitrión (tribunales, sectores, hosts) está fuera de las guías, las recetas y los ejemplos, y de los nombres (`judgeMinReputation`, `canJudge`, `rankByRtt`) |
| Recetas reescritas para comités (drops, economía, gameplay, intercambios, compañeros, personajes), y una que no es un juego: un tablero de tareas con una votación, llevado como una cosa compartida; las guías dan ejemplos de aplicaciones junto a los de juegos | hecho: el código de la receta de botín es un test, el tablero se ejecuta en la CI |

### 6 · Platform Race

| Parte | Estado |
|---|---|
| Fases 1 a 4 (motor, salas, objetos, bots, música, tienda, contrarreloj) | hecho |
| Fase 5: invitaciones e invitados en los dos hubs, el hub publicado con STUN/TURN | hecho |
| Fase 5: entrar con Google en el juego | por hacer |
| Fase 5: un resultado de carrera firmado por el grupo, monedas a oro con un máximo; las monedas de la tienda desde resultados firmados | por hacer |
| Fase 5: rankings de mejor tiempo y de victorias | por hacer |
| Fase 5: el nombre de corredor ligado a la cuenta; la misma cuenta en dos aparatos | por hacer |
| Fase 6: el juego como zip descargable | por hacer |
| Fase 6: nombres genéricos en la receta del kart | hecho |
| La licencia de la música (`projects/platformer/public/music/*.mp3`) | hecho: es del autor, o se usa con licencia; se queda, fuera de la licencia MIT del código (dicho en el README del juego) |

### 7 · Publicación

La 0.5.0 cuando todas las filas de arriba estén hechas, con la CI completa, una prueba en aparatos reales (dos móviles, dos ordenadores) y la versión subida en todas partes.

## 0.6: una red de hubs, documentos y partidas asíncronas

Traído aquí desde la 0.5: funciones nuevas que se pueden añadir después sin cambiar nada de la 0.5 (que se queda con lo que evita parones, baja la latencia y mantiene bien los datos, y con todos los cambios de nombres).

| Parte | Qué puede fallar, y cómo se evita |
|---|---|
| `doc` | Se combina sin conflictos (CRDT), también sin conexión: contador, conjunto, mapa, lista, texto, y un adaptador para una librería probada; papeles firmados por el hub; copias en el hub |
| `secret` | Compromiso y luego revelado; nadie lo lee ni lo cambia antes de tiempo |
| Partidas asíncronas y documentos guardados en el hub (los dos hubs) | Para `turns` y `doc` |
| Crafteos y mejoras que hace el hub por sí solo, con un catálogo de recetas (`hub.craft`) | Hoy lo que quita objetos a un jugador necesita la firma de una máquina del dueño del juego; todo o nada, una vez, igual en los dos hubs |
| Telemetría, y su parte del panel | Voluntaria, sin datos personales |
| Web Push; webhooks de veredictos, baneos y apelaciones | |
| Correo del staff a un jugador (un buzón en el hub) | Lo lee solo esa cuenta; lo que trae se reclama una vez |
| Anclas cerca de la raíz de los árboles de una multitud, y enlaces con ellas por WebTransport (UDP) | Solo en uno de los dos árboles, para que si una se va el otro siga entero; un mentiroso no puede ponerla bajo una raíz falsa |

La red de hubs:

| Parte | Qué puede fallar, y cómo se evita |
|---|---|
| Datos repartidos con hashing de encuentro entre los hubs | Añadir un hub solo mueve su parte |
| Latido a través de la malla | |
| Intercambios entre hubs | Ninguno crea ni pierde valor, aunque un hub caiga a medias |
| Rankings unidos, panel federado, OpenMetrics | El panel muestra los totales de la red |
| Un jefe por partes que dependen unas de otras | Cada parte su comité (las partes independientes ya pueden serlo); lo que una parte hace a otra lo acuerdan las dos en el mismo tick, así ninguna actúa sobre el estado viejo de la otra |
| Una multitud que vuelve a comprobar ticks | Los jugadores que siguen una cosa comprueban una muestra de sus ticks, así un líder y su comité juntos no pueden mentir a la multitud |
| Comités sin líder (opcional) | Cada miembro ordena las acciones igual (por tiempo, dentro del límite de rebobinado), así ningún miembro espera al tick de otro |

## Lo que cambia la 0.5 respecto a la 0.4

Aquí está cada nombre público de la 0.4: se queda, se mueve, cambia de nombre o se quita con lo que lo sustituye. Esto se convierte en la guía de migración.

| Paquete de la 0.4 | En la 0.5 |
|---|---|
| `@mesh2play/core` | `@mesh2play/core` |
| `@mesh2play/net` | `@mesh2play/weave` (`msgpackCodec` en `@mesh2play/weave/msgpack`) |
| `@mesh2play/mesh` | `@mesh2play/weave`, salvo `Netplay` (`@mesh2play/verified`), `ReceiptBatcher` (`@mesh2play/proof`) y el modelo de anfitrión de abajo |
| `@mesh2play/sync` | `@mesh2play/verified` (rollback y lockstep) |
| `@mesh2play/trust` | `@mesh2play/proof` |
| `@mesh2play/hub` | `@mesh2play/hub` para un juego, `@mesh2play/hub/server` para quien monta un hub |
| `@mesh2play/auth` | `@mesh2play/hub/server` |
| `@mesh2play/sdk`, `@mesh2play/client` | `mesh2play` (`createI18n` en `mesh2play/i18n`) |
| `@mesh2play/rules`, `@mesh2play/world`, `@mesh2play/ecs` | `@mesh2play/game` (opcional) |

Se quitan en la 0.5, con lo que los sustituye:

| 0.4 | Lo sustituye |
|---|---|
| `TribunalSession`, `FailoverEvent` (un anfitrión y su suplente) | `world.shared`: un comité, un líder por turno |
| `ElasticSectors`, `ElasticSector`, `ElasticLayout`, `Area` | `Areas` (quién está cerca, Voronoi) y comités por cosa |
| `CrowdShards`, `CrowdLayout` | Árboles (`world.topic`) y comités |
| `TimeDilation` | Nadie va más lento: un jugador lento pierde su papel en su lugar |
| `MeshNode`, `MeshWire`, `MeshTransport`, `MeshStats`, `isMeshWire` (la red superpuesta por rumores) | `Weave`, `GameMesh`, árboles |
| `SimNetwork`, `buildSimMesh`, `SimMesh` | `SimNet` |
| `ModeController`, `chooseMode`, `MeshMode`, `ModeInput`, `ModePolicy` (la escalera de modos), `Game.observe` y `Game.mode` en `@mesh2play/sdk` | Sin escalera: el juego va igual con los jugadores que haya, y un comité con menos de los que pide es `provisional`; jugar sin conexión mantiene su cadena de intentos (`attempts`, `record`) |
| `SectorGrid`, `SectorHandoff`, `RemoteActions` (`@mesh2play/world`) y las funciones nativas de sectores (`m2p_sector_*`, `SectorGrid` en C#) | Nadie es dueño de las cosas de otro: `own` para lo que controla un jugador, `act` sobre una cosa compartida a todo su comité |
| `examples/crowd`, `examples/few`, `npm run bench:sectors` | `examples/worldboss`, `examples/raid`, el boss de la arena |
| `WorldLinks` (añadido después de la 0.4, nunca publicado) | `joinWorld` |
