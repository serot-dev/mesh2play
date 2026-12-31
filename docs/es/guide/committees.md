---
description: "Cómo se lleva una cosa que es de todos: un comité con líder y sustituto, qué pasa cuando uno se va, y los dos árboles que la llevan a una multitud."
---
# Comités y árboles

**Lo que es de todos lo llevan unos pocos de los presentes, no uno solo.** Uno dirige, otro está listo para relevarlo y todos lo comprueban. Así nadie puede cambiarlo por su cuenta, y sigue se vaya quien se vaya: un jefe a mitad del combate, o el tablero de un equipo cuando cierra la página quien lo abrió.

<Drawing name="committee" />

No necesitas esta página para usarlo: [declara la cosa como `shared`](/es/guide/things). Léela para saber qué esperar cuando alguien se va, miente o pierde la red.

## Quién está en él

- **Los que pueden llevarla.** Los jugadores cerca de la cosa que permite el `keep` del juego (cerca y vivos). Los que están más lejos la siguen, pero nunca la llevan.
- **La misma lista en todas las pantallas.** Un hash de la cosa y de cada candidato, ponderado por lo que puede llevar cada uno (un ordenador antes que un móvil; cada uno dice qué es en cuanto se enlaza), así cada pantalla calcula el mismo comité sin votar. Una vez por segundo el líder elige otra vez, así el comité sigue a quien está cerca.
- **Cuántos.** Lo dice `importance`: `normal` dos, `high` tres, `critical` cinco (`committeeSize`). Si hay menos jugadores, juega con los que hay y dice que es `provisional`.
- **No todos en un mismo Wi-Fi.** Los demás miembros son jugadores de otras redes que la del líder mientras haya suficientes, así que si se va la red del líder solo cae el líder.
- **El primer líder.** Los miembros se presentan por turnos, en el orden de la lista, a un lease (1,5 s) de distancia; los votos de la mayoría hacen líder a uno, casi siempre al primero y al momento. Dos que se presentaron en el mismo término lo vuelven a intentar, cada uno tras su propia parte de medio lease. En el mundo abierto, una cosa con pocos jugadores cerca espera a más hasta 4 s.
- **En una multitud nadie ve a todos,** y cada uno calcularía otra lista. Por eso, antes de presentarse, un jugador pregunta a los mejores que conoce a quién conocen *ellos*, una ida y vuelta o dos; quien vota y conoce a uno mejor lo dice y le da su voto a ese, salvo que se le haya pasado el turno; y a quien preguntó se le dice quién dirige en cuanto se sabe.
- **Dos que se encuentran.** Dos grupos lejos el uno del otro pueden empezar cada uno un comité para la misma cosa. Cuando se encuentran, solo los dos líderes deciden cuál sigue, con lo que firmó cada uno: el que leyó con qué [se durmió](#dormir-y-despertar) la cosa, si el otro aún no; si no, el de la cosa más antigua; si no, aquel en el que se quedó la mayoría del comité, el más grande, el del término más alto, el del id más bajo. El otro cede: pasa lo que se hizo con ella (cada acción una vez), y sus miembros y seguidores siguen al que se queda, con su palabra firmada.
- **Quién dirige.** El miembro más cercano a los demás en el Netmap: la dirección pasa a otro miembro cuando está más cerca por 20 ms y una quinta parte, 3 s seguidos, pasados los primeros 10 s del líder, así no cambia de un lado a otro. Un móvil que dirige se la pasa del mismo modo a un ordenador, salvo que esté mucho más lejos. Con `lead` (la pelota), el jugador que dice el estado, así lo que hace no espera a nadie.

## Qué hace cada uno

| Papel | Qué hace |
|---|---|
| **Líder** | Reúne las acciones y los totales enviados a la cosa, corre cada tick (100 ms por defecto) y lo envía a los miembros: sus acciones y el hash del estado tras él. Envía el estado a los jugadores de fuera (o por los árboles). Envía al hub lo que da un tick confirmado |
| **Suplente** | El miembro que va después del líder: corre cada tick como cualquier miembro, y es el primero en tomar el relevo. Mientras los ticks del líder llegan tarde, envía lo que predice a los jugadores de fuera; con una multitud, es la raíz del segundo árbol |
| **Miembros** | También corren cada tick, comprueban el hash y responden. Guardan cada acción enviada a la cosa, así quien dirija después tiene las que el líder nunca corrió |
| **Jugadores de fuera** | Muestran el estado más reciente que les llegó y lo hacen avanzar mientras el siguiente llega tarde; envían lo que hacen al comité (o hacia arriba por los árboles) |
| **Auditores** (opcional) | Máquinas del operador o testigos que reciben cada tick y comprueban su hash; nunca votan, confirman ni dirigen |

## Un tick, paso a paso

1. Un jugador actúa (`act`, `attempt`, `add`): la acción va a cada miembro, con un id y el momento en que se hizo.
2. Cuando el reloj dice que toca el tick, el líder toma las acciones que esperan, las de cada jugador por turnos (uno que inunda no retrasa a nadie más), las ordena por cuándo se hicieron y corre el `step` del juego.
3. Envía el tick a los miembros. Cada uno lo corre desde el mismo estado y responde cuando le sale el mismo hash.
4. Cuando la mayoría del comité tiene el tick, está **confirmado**: quien dirija después lo tiene. El botín, los pasos de misión y cómo fue un intento van solo por ticks confirmados.
5. Los jugadores de fuera reciben el estado: en cada tick mientras cambia, una vez por segundo mientras no.

## Nadie espera

- **Los miembros muestran el tick que toca por el reloj.** Pasado el último tick del líder, un miembro predice el siguiente con las acciones que tiene; el tick del líder sustituye a la predicción cuando llega, y nada de lo mostrado va hacia atrás. Un jugador recién elegido como miembro sigue mostrando lo que veía desde fuera hasta que le llega el estado del líder (puede que antes tenga que abrirse su enlace), y el que deja de ser miembro sigue desde lo último que mostró.
- **Los jugadores de fuera** muestran el estado más reciente que les llegó y lo hacen avanzar solos mientras el siguiente llega tarde; mientras tanto, el suplente envía lo que predice. En el mundo abierto, donde puede que no vean a los que la llevan, preguntan a los jugadores a la vista quién la lleva en cuanto su líder se retrasa.
- **Durante 13 s.** Hasta ahí sigue una pantalla sin noticias de un líder: más de lo que tarda otro en dirigir, se vaya quien se vaya.
- **Medido.** Con ticks de 100 ms, ningún miembro mostró lo mismo más de 170 ms, fallara lo que fallara (líder, suplente, los dos, un miembro; caída, silencio, lentitud, aislado, ido a otro sitio), en mil semillas de cada caso.

## Cuando se va el líder

1. **Tarde.** Un miembro conoce los huecos habituales de cada líder (su media y su desviación, como el temporizador de reenvío de TCP). Con dos ticks de retraso, cada miembro predice, y el suplente envía su predicción a los jugadores de fuera.
2. **Se fue.** Con seis ticks de retraso como mucho (un lease, 1,5 s, como mucho), el suplente se presenta para el siguiente **mandato**; el siguiente miembro se presenta medio lease después, por si el suplente también se fue.
3. **Elegido.** Un miembro solo vota cuando él mismo deja de oír al líder, una vez por mandato, y solo a un miembro que vaya al menos tan adelantado como él, así un miembro con mala conexión no puede tumbar a un líder. Los votos firmados de la mayoría del comité forman el **mandato** del nuevo líder.
4. **Sigue.** El nuevo líder sigue desde lo que predijo, así nada salta hacia atrás. Cada acción se envió a cada miembro, así ninguna se pierde; cuáles corrieron está en el estado, así ninguna corre dos veces.

Un cambio previsto no deja ningún hueco: un líder cuya pestaña pasa a segundo plano, al que el `keep` del juego ya no permite (lo mataron y volvió en otro sitio), al que debe sustituir un miembro más cercano o del que se fue la pelota **pasa la dirección**: el siguiente la toma con los votos del anterior y de los miembros a la vez.

| Qué pasa | Qué ven los jugadores | Medido en los tests |
|---|---|---|
| El líder se cae o se va su red | La cosa sigue moviéndose (predicha), luego los ticks del nuevo líder | Sustituido en menos de un segundo; ningún miembro mostró lo mismo más de 170 ms |
| El líder va lento (sus mensajes, 700 ms tarde) | Sus ticks tardíos se predicen mientras tanto | Sustituido en menos de 3,5 s |
| Se va el suplente | Nada | Otro miembro es el suplente en menos de medio segundo |
| Se va un miembro sin decir nada | Nada | Sale tras dos leases de silencio y se sustituye |
| Se cortan los enlaces de un miembro con los demás, y lo sacan sin que lo sepa | Nada: cuando no le llega nada de su líder durante un lease, sigue con lo que le muestra la multitud (o la sala) | Su pantalla nunca se paró 700 ms |
| La red se parte, o se va la de un jugador | Sigue el lado con la mayoría del comité; en el otro, cada pantalla sigue con su predicción, y a los 10 s sus jugadores siguen por su cuenta | Nunca dos líderes de un mandato; ninguna pantalla se paró 200 ms, ni la del que dirigía y se quedó aislado. Al juntarse sigue el lado mayor, con todo lo que se hizo en cualquiera de los dos, una vez |
| Se encuentran dos comités formados por separado (dos grupos que caminan el uno hacia el otro) | Uno cede, con la misma regla en los dos lados (arriba), y dice a sus jugadores, firmado, a quién seguir | Un comité, seguido por todos, unos 2 s después; ninguna pantalla se paró 700 ms |
| De tres, dos se van en el mismo momento, o los tres | Sigue | El que queda sigue en 0,15 s, y los jugadores de fuera saben de él en 2 s, con su pantalla en marcha mientras tanto; si se van los tres, la toman en unos 3 s los que solo la veían |
| De tres, dos se caen en el mismo momento | Sigue, predicha en todas las pantallas, hasta que el que queda está seguro de que no es él el aislado (10 s) y dirige solo | Ninguna pantalla se paró 200 ms |
| Nadie la corrió durante mucho tiempo (todos los que la llevan con la pantalla apagada) | Sigue desde ahora | Un líder, que se queda |
| El líder falla: a la mayoría del comité un tick le da otra cosa, o no puede enseñar de quién es un total o una acción, o deja fuera a un jugador, o dice que los jugadores están donde no están | Sus miembros eligen a otro; lo que se inventó se deshace; se queda fuera de esa cosa diez minutos. [No le pasa nada más](#nadie-es-un-tramposo-porque-alguien-lo-diga) | Sustituido en un segundo (un hash), tres (una acción), seis (un total), cinco (los sitios) o nueve (un jugador que deja fuera) |

## Mandatos: por qué nadie puede hacerse pasar por líder

Cada líder dirige un **mandato**, un número que solo crece. Lo que lo prueba es ese número con los votos firmados de la mayoría del comité anterior; cada jugador lo comprueba antes de seguir a un líder nuevo (un líder enseña sus mandatos con sus primeros estados de un mandato a los de fuera de su comité, y a quien se los pide). Uno falsificado (votos de jugadores de fuera del comité, votos para otro mandato), uno más antiguo o un rival del mismo mandato se rechazan, así un jugador que no fue elegido no se lleva a nadie con él.

## Un líder que falla

Cada miembro corre él mismo cada tick, así que a un líder que dice que un tick dio otra cosa de la que da se le encuentra al momento: un miembro al que le sale otro hash dice a los demás lo que le salió, y si la mayoría del comité dice lo mismo lo sustituyen (dejan de seguirlo, eligen a otro y lo dejan fuera diez minutos). Un miembro solo en lo que le salió es el que se perdió algo, y pide el estado entero. En un comité al que le faltan miembros un momento (acaban de irse algunos) es la palabra de uno contra la de otro: el miembro espera hasta 5 s a que el siguiente diga quién tiene razón, así un tramposo que se queda solo con el líder no se lleva la dirección. Los totales que cuenta un tick se comprueban por muestreo: cada dos segundos cada miembro pide al líder las firmas de unos pocos que contó; uno del que no tiene firma es un total que se inventó.

## Nadie es un tramposo porque alguien lo diga

Un comité sustituye a su líder por cualquier motivo, porque a un jugador honrado eso no le cuesta nada: el siguiente sigue, y el primero conserva todo lo que tiene. Llamar tramposo a alguien es otra cosa, y mucho de lo que hacen jugadores honrados parece una trampa por un momento. Por eso hay tres pasos, y solo el último quita algo:

1. **Sustituido.** Por su comité, para esta cosa, diez minutos. Sin culpa.
2. **Una pista.** Lo que un líder honrado casi nunca hace (otro hash con el mismo motor de navegador, un total o una acción sin firma) se le dice al hub, igual que lo que un jugador dice de otro desde el menú del juego. Se guarda para el staff y no le quita nada a nadie, por muchos que lo digan.
3. **Un veredicto.** Una persona lo mira y decide, con un motivo que el jugador lee. Puede apelar una vez, y se le devuelve todo si fue un error ([Avisos, veredictos y apelaciones](/es/guide/operations#avisos-veredictos-y-apelaciones)).

| Qué podría parecer una trampa y no lo es | Qué pasa en su lugar |
|---|---|
| Un móvil lento, una mala red: sus respuestas llegan tarde | Se le da el tiempo que tardan sus respuestas; si es demasiado lento para liderar, lidera otro |
| Otro navegador, cuyo `Math.sin` redondea distinto el último dígito | Cada miembro dice qué motor tiene: sigue el estado de la mayoría. `dmath` lo evita ([Determinismo](/es/guide/determinism#los-mismos-digitos-en-todos-los-navegadores)) |
| Una página abierta desde ayer, con las reglas de la versión anterior | Cada versión lleva sus propias cosas compartidas; se avisa al juego (`on('version')`) |
| Un fallo en el paso del juego: cambia el estado que recibió, o da `NaN` | Los estados están congelados y se comprueban: el tick no cambia nada en ninguna pantalla, y la consola dice dónde |
| Una acción que hace fallar el paso, a propósito o no | No corre para nadie; las de los demás sí |
| Un líder que leyó lo que una cosa guardó al dormirse un momento antes que los demás | Lo sustituye uno que tiene la copia más nueva, si la de la mayoría lo es |
| Un líder que tiene la cosa cerca pero no la ha empezado | Se le pregunta antes; con quien no responde no se cuenta |
| Un jugador que señaliza a muchos otros en un momento (una sala con mucha gente) | Se marca como posible ataque solo si como mucho cinco cuentas se lo hicieron a las mismas víctimas |

## Cada acción es de su jugador

Cada jugador firma lo que le hace a una cosa compartida, una vez, y corre al momento: nadie espera a una firma. Las comprobaciones vienen después, fuera del hilo del juego, y solo donde hacen falta:

| Cómo le llegó una acción a un miembro | Qué hace |
|---|---|
| Directamente de su jugador, por su propio enlace | Nada: el enlace ya dice quién es |
| Se la pasó otro jugador, o subió por los árboles de una multitud | Se comprueba su firma antes de tomarla |
| Solo en el tick del líder, y medio segundo después sigue igual | Le pide la firma al líder |

Un líder que no puede enseñar una se la inventó. Se le sustituye como arriba, y lo que se inventó se **deshace**: el nuevo líder corre otra vez los últimos ticks sin ella, así el cofre que cogió en tu nombre vuelve a ser tuyo y se queda cada golpe de verdad. A un líder que nunca corre lo que hace un jugador (lo deja fuera) se le descubre igual: los miembros también tienen esas acciones, las envían otra vez y lo sustituyen. Mientras tanto no se firma ningún botín que diera un tick así.

## Cada sitio tiene la suya

Una cosa compartida es del sitio donde está: el boss del mundo abierto no es el de una sala, aunque el juego pida los dos con el mismo id. Cuando un jugador entra en una sala, su comité del mundo se entera y sigue sin él, y la cosa de la sala empieza allí (o se sigue, si ya la llevan); al volver al mundo, está como la dejaron los que se quedaron. Lo que el juego tiene en la mano sigue a su jugador de un sitio a otro, y lo que la cosa dio un momento antes se firma y se envía igual.

## Cosas quietas

Una puerta que nadie abre no cambia nada tick tras tick. Tras tres ticks así, el líder dice a sus miembros que está quieta y solo les envía un tick cada medio lease; los jugadores de fuera reciben el estado una vez por segundo. La primera acción la despierta al momento. En una sala de seis, una puerta que nadie usó costó de 10 a 12 mensajes por segundo en lugar de 39.

## Dormir y despertar

Una cosa que ya no lleva nadie empezaría otra vez desde `spawn` al volver alguien. Con `sleep`, en el mundo abierto, después de que los jugadores le hagan algo su comité firma su estado y cuándo (cada miembro comprueba la hora con su propio reloj), y su líder lo guarda en el hub. Hacen falta las firmas de dos cuentas, como para su botín: lo que un jugador hizo solo no se guarda.

El siguiente comité que empieza desde `spawn` lo lee del hub, con lo que hacen los jugadores esperando 1,5 s como mucho. Si el hub tarda más, o no contesta, nadie espera: la cosa sigue como recién creada mientras tanto y dice que es `provisional`, sin dar nada, sin contestar a ningún intento y sin guardarse nunca encima de lo que había. Cuando el hub contesta, por tarde que sea, es lo que se guardó, y todo lo que hicieron los jugadores mientras tanto corre sobre ello.

Quién comprueba qué:

| | Quién decide | Cómo se comprueba |
|---|---|---|
| Lo que se guardó | El comité, después de que los jugadores le hagan algo (cuando paran 2 s; cada 30 s si siguen), o tras una semana si alguien vuelve; solo en el mundo abierto | Lo firman dos cuentas, ninguna invitada ni baneada; el hub guarda cada versión una vez, durante 90 días (`committeeKeepDays`) |
| Cuánto durmió | La hora a la que se guardó, firmada con ello | Cada miembro firma solo una hora a menos de 5 s de su propio reloj |
| Lo que el tiempo le hizo (curado, movido, botín desaparecido, ya no válida) | El juego: `wake(state, sleptMs)`, lo que `step` habría dado sin nadie cerca, calculado de una vez | Lo mismo en cada miembro: cada uno lee el hub y la despierta él mismo |
| El estado con el que despierta | El líder, en un tick, con lo que hicieron los jugadores mientras tanto | Cada miembro corre ese tick desde lo que leyó: un líder que la despierta de otra forma obtiene otro hash y es sustituido |
| Desde qué versión despierta | El líder, con lo que leyó | Cada miembro lo leyó también: un líder que se inventa una, o dice que no había nada, es sustituido; a uno que no llega al hub lo sustituye un miembro que sí lo leyó, sin acusarlo |
| Un estado guardado por otra versión del juego | `version` | No se despierta: empieza como recién creada; lo que guardó un juego más nuevo nunca se pisa |

## Multitudes: dos árboles

A un boss de mundo lo siguen cientos; su líder no puede enviar a cada uno, ni oír cada golpe. Con `crowd`, el estado baja por **dos árboles** y lo que suman los jugadores sube por ellos.

- **Dos raíces.** Un árbol tiene su raíz en el líder y el otro en el suplente, que pasa por él el estado del líder, firmado por el líder para que no pueda cambiarlo; mientras el líder llega tarde, lo que predice.
- **Dos caminos hasta cada jugador.** Cada jugador pasa cosas en un árbol y es una hoja en el otro: uno que se va, se atasca o miente está como mucho en uno de los dos caminos de un jugador, así lo que publica la raíz sigue llegando al momento por el otro, y el árbol se repara detrás.
- **Quién pasa las cosas.** Ocho debajo de un ordenador, dos debajo de un móvil, y un ordenador ocupa el sitio de un móvil más cerca de la raíz. Un recién llegado pide sitio a sus vecinos, si no a la raíz, que lo manda hacia abajo hasta donde haya hueco, por los hijos más cercanos a él en el Netmap.
- **Más cerca con el tiempo.** Cada 15 s más o menos, un jugador al que las cosas le llegan más tarde de lo que le llegarían directamente desde la raíz, por 20 ms y una quinta parte como mínimo, manda una búsqueda árbol arriba; la raíz la manda hacia abajo, cada vez al hijo por el que las cosas le llegarían antes a ese jugador, hasta que uno con hueco le ofrece sitio, de vuelta por el árbol (nadie se enlaza con nadie por lo que diga otro). Solo se mueve allí si las cosas le llegan antes por ese margen, una vez por minuto como mucho, y los que tiene debajo van con él; no se pierde nada por el camino. Con jugadores en dos continentes, el uno de cada veinte al que le llegaban más tarde las recibía en 130 ms o más; ahora en 80 ms como mucho. Se movió uno de cada siete jugadores, y uno más en el minuto siguiente.
- **Los totales suben, exactos.** Cada jugador pasa el total más reciente de cada uno de los que tiene debajo, firmado por su jugador; la raíz se queda con el mayor de cada uno, así un golpe que llega dos veces, por los dos árboles, cuenta una vez. En la raíz se comprueba cada total con la clave de su jugador: uno falsificado por el camino nunca cuenta, y un jugador que vuelve a falsificar se queda fuera diez minutos.
- **Un líder nuevo se queda con los árboles.** Enseña su mandato; cada jugador lo comprueba antes de seguirlo. Los árboles se quedan, cada jugador envía otra vez su total, y ningún golpe se pierde ni cuenta dos veces. Un líder nuevo publica cada tick en su primer segundo, así la multitud lo oye al momento.
- **La forma de la multitud.** Con `map`, la raíz cuenta una vez por segundo cuántos hay en cada celda, y todos reciben las cuentas, para dibujar a los que no ven uno a uno.

| Ejemplo del boss de mundo | 60 jugadores | 150 | 300 |
|---|---|---|---|
| Se cae su líder: lo más que esperó una pantalla al boss | 0,20 s | 0,23 s | 0,23 s |
| Toda la multitud sigue al nuevo líder | 1,3 s | 1,4 s | 1,5 s |

Un tema (`world.topic`) usa los mismos árboles con una raíz fija, una persona (las diapositivas de una charla): sus árboles se paran si se va la raíz, así que una cosa que tiene que sobrevivir a quien la ejecuta es una cosa compartida con `crowd`.

Detalle: [Lo que una persona envía a cientos](/es/guide/open-world#lo-que-una-persona-envia-a-cientos-una-charla-una-retransmision), [La sigue una multitud](/es/guide/open-world#la-sigue-una-multitud-un-boss-de-mundo).

<Drawing name="trees" />

## Lo que deben saber todos, de jugador a jugador

1. Algo cambia (un baneo, un evento). El hub firma el documento nuevo y responde al momento a unos pocos de los sondeos que esperan; los demás se enteran de que hay algo más nuevo en su siguiente sondeo.
2. El primer jugador que lo oye se lo pide al hub, antes de 5 s, en un momento al azar.
3. Se lo dice a los jugadores con los que está conectado, en su sala o no (también a sus vecinos de la malla del juego): «tengo este». Quien tiene uno más viejo se lo pide, comprueba la firma del hub y se lo dice a los suyos. De sala en sala, todo el juego lo tiene en segundos, con unas pocas peticiones al hub.
4. Cada jugador se lo pregunta también al hub cada 10 minutos más o menos, por si nadie se lo contó.

Un mentiroso por el camino solo puede callarse: no puede firmar, y lo que es más viejo que lo que tiene un jugador no se acepta.

**El mismo tick para todos.** Un evento o una configuración cambia las reglas, así que empieza, cambia y termina como pronto un minuto después de que lo diga el staff, y cada pantalla lo activa por la hora del tick en el reloj compartido. Lo que dice un documento del próximo minuto no cambia nunca, así que dos miembros de un comité nunca corren un tick con configuraciones distintas. Uno incomunicado más tiempo lo corre con la vieja: su estado sale distinto, pide el bueno y, si era el líder, se le sustituye sin echarle la culpa (`stale`).

Detalle: [Instalar el hub](/es/guide/hub), [Una economía de fiar](/es/guide/economy).

## Sigue

Lo que da una cosa, y quién la vigila, está en [Proof-of-Play](/es/guide/proof-of-play). La clase que hay debajo, para usarla suelta: [`Committee`](/es/packages/verified). Una multitud alrededor de una cosa, en la práctica: [Partidas grandes](/es/guide/big-matches).
