---
description: "Cómo funciona Mesh2Play, sistema a sistema: quién se conecta con quién, los tres tipos de cosas, los comités con su líder y su suplente, los árboles que llevan a una multitud, el hub y los servidores opcionales."
---
# Cómo funciona

Un juego con Mesh2Play se ejecuta en los dispositivos de los jugadores, conectados entre sí. El hub guarda solo lo que tiene que durar y ser neutral: las cuentas, las partidas, la economía y la última palabra sobre cada recibo. Esta página recorre cada sistema en el orden en que se lo encuentra un juego, dice qué hace cada uno y por qué, y enlaza al detalle. `joinWorld` lo monta todo: el juego solo dice cuáles son sus cosas.

<div class="how-it-works">
<svg width="100%" viewBox="0 0 680 420" role="img" aria-labelledby="hiw-p-t hiw-p-d" style="max-width:680px;display:block;margin:1.5rem auto">
  <title id="hiw-p-t">Las piezas de un juego con Mesh2Play</title>
  <desc id="hiw-p-d">Arriba, los dispositivos de los jugadores, conectados entre sí: juegan, llevan juntos las cosas compartidas y pasan cosas a otros. Abajo, el hub guarda cuentas, partidas, la economía y los recibos, y presenta a los jugadores; un hub edge, opcional, lleva la señalización cerca de los jugadores. Los recibos, las partidas y las primeras señales bajan al hub; las presentaciones y los baneos suben.</desc>
  <defs><marker id="hiw-p-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M2 1L8 5L2 9" fill="none" stroke="var(--vp-c-text-2)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>
  <rect x="30" y="20" width="620" height="200" rx="20" fill="var(--vp-c-brand-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1"/>
  <text x="340" y="44" text-anchor="middle" dominant-baseline="central" font-size="16" font-weight="600" fill="var(--vp-c-brand-1)">Los dispositivos de los jugadores</text>
  <text x="340" y="66" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Juegan, llevan juntos las cosas compartidas, pasan cosas a otros</text>
  <line x1="110" y1="130" x2="200" y2="105" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="200" y1="105" x2="290" y2="150" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="290" y1="150" x2="390" y2="110" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="390" y1="110" x2="480" y2="150" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="480" y1="150" x2="570" y2="120" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="200" y1="105" x2="390" y2="110" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="290" y1="150" x2="250" y2="190" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="480" y1="150" x2="440" y2="190" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="250" y1="190" x2="440" y2="190" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="110" y1="130" x2="250" y2="190" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="570" y1="120" x2="440" y2="190" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="390" y1="110" x2="440" y2="190" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <circle cx="110" cy="130" r="13" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <circle cx="200" cy="105" r="13" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <circle cx="290" cy="150" r="13" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <circle cx="390" cy="110" r="13" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <circle cx="480" cy="150" r="13" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <circle cx="570" cy="120" r="13" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <circle cx="250" cy="190" r="13" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <circle cx="440" cy="190" r="13" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <line x1="300" y1="222" x2="300" y2="282" stroke="var(--vp-c-text-2)" stroke-width="1.4" marker-end="url(#hiw-p-arrow)"/>
  <text x="288" y="252" text-anchor="end" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Recibos, partidas, primeras señales</text>
  <line x1="380" y1="282" x2="380" y2="222" stroke="var(--vp-c-text-2)" stroke-width="1.4" marker-end="url(#hiw-p-arrow)"/>
  <text x="392" y="252" text-anchor="start" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Presentaciones, baneos</text>
  <rect x="30" y="286" width="420" height="120" rx="20" fill="var(--vp-c-default-soft)" stroke="var(--vp-c-text-3)" stroke-width="1"/>
  <text x="240" y="312" text-anchor="middle" dominant-baseline="central" font-size="16" font-weight="600" fill="var(--vp-c-text-1)">El hub · PHP o Node</text>
  <text x="240" y="338" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Cuentas, partidas, inventarios, la economía</text>
  <text x="240" y="360" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">La última palabra sobre cada recibo</text>
  <text x="240" y="382" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Presenta a los jugadores; STUN, TURN</text>
  <rect x="470" y="286" width="180" height="120" rx="20" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1" stroke-dasharray="5 4"/>
  <text x="560" y="316" text-anchor="middle" dominant-baseline="central" font-size="14" font-weight="600" fill="var(--vp-c-text-1)">Hub edge</text>
  <text x="560" y="340" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Opcional</text>
  <text x="560" y="362" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Señalización cerca</text>
  <text x="560" y="384" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">de los jugadores</text>
</svg>
</div>

| Pieza | Qué hace | Dónde se ejecuta | Necesaria |
|---|---|---|---|
| **El dispositivo de cada jugador** | Ejecuta sus propias cosas, muestra las de los demás, lleva cosas compartidas con otros jugadores, pasa cosas para otros | El navegador, una app nativa, un bot | Sí |
| **El hub** | Cuentas, partidas, inventarios, la economía, la última palabra sobre cada recibo; presenta a los jugadores (señalización) y reparte STUN y TURN. Nunca está en el bucle del juego: la partida sigue mientras está caído | PHP en cualquier hosting web, o Node, Bun, Deno, Cloudflare Workers | Sí, para todo lo que tiene que durar |
| **Hubs edge** | La señalización cerca de los jugadores: primeras conexiones más rápidas y menos carga en el hub principal | Un servidor Node (o PHP) pequeño por región | No ([cuándo compensa](#servidores-opcionales)) |
| **Anclas** | Jugadores que siempre están: presentan, llevan mensajes y vigilan lo que dan las cosas | Un servidor pequeño tuyo por región | No ([qué aportan](/es/guide/anchors)) |
| **TURN** | Retransmite las pocas parejas que ningún jugador puede llevar | Un proveedor o uno propio | No |

## 1. Los jugadores se conectan entre sí

- **Primero, directo.** Dos jugadores se conectan con WebRTC, directamente, con los servidores STUN del hub para saber la dirección pública de cada uno. Casi siempre basta, y no cuesta nada.
- **Presentaciones.** Las primeras conexiones se señalizan por el hub. Después, una conexión nueva se señaliza a través de un jugador ya conectado con los dos, sellada para que ese jugador no vea nada (el 87 % de las conexiones en la arena, el 98 % en una multitud): unas pocas idas y vueltas en lugar de las consultas al hub.
- **Llevados por otros.** Cuando dos jugadores no pueden conectarse (un router que lo impide, un móvil tras la dirección compartida de su operador), un jugador conectado con los dos lleva sus mensajes, sellados ([Weave](/es/guide/weave)). TURN va al final, para lo que ningún jugador puede llevar; los mensajes de la sala siempre llegan, por el hub si no hay otro camino.
- **El Netmap.** Cada jugador tiene un sitio en un mapa de internet, calculado con unas pocas idas y vueltas, de modo que la distancia entre dos sitios es más o menos la ida y vuelta entre ellos. Con él se eligen los vecinos más cercanos, la entrada más cercana y el miembro del comité más cercano a los demás, sin medir cada pareja.
- **Quién se conecta con quién.** Es un solo sistema para todo: una sala y el mundo abierto son capas sobre las mismas conexiones, y lo único que cambia es con quién se conecta cada jugador. En una sala pequeña, con todos, porque un solo salto es el camino más corto que hay y ocho jugadores pueden mantener ocho conexiones. En el mundo abierto, y en salas de más de 16 plazas, cada jugador solo se conecta con los que tiene cerca: aquellos cuyas celdas tocan la suya y los que están a la vista ([el mundo abierto](/es/guide/open-world#como-se-encuentran-los-jugadores)). En una multitud ve uno a uno a sus 16 más cercanos (10 en un móvil) y al resto a través de sus vecinos, dos veces por segundo. El trabajo de un jugador depende de lo que ve, no de cuántos juegan.

## 2. Tres tipos de cosas

Todo en el juego es una de estas. Elige según quién debe ejecutarla.

| Tipo | Quién la ejecuta | Para | |
|---|---|---|---|
| **Propia** (`own`) | Su dueño, en su propio dispositivo; los demás la predicen con exactitud | Un personaje, un coche, una bala | [abajo](#_3-cosas-propias-un-dueno) |
| **Compartida** (`world.shared`) | Un comité pequeño de los jugadores cercanos | Un boss, la pelota, una puerta, un cofre, un punto de captura; [por turnos](/es/guide/turns), un tablero, una votación | [abajo](#_4-cosas-compartidas-un-comite) |
| **Ambiental** (`world.ambient`) | Nadie: cada pantalla la calcula con el reloj compartido | El día y la noche, el tiempo, la ruta de una patrulla | [abajo](#_6-cosas-ambientales-nadie) |

Y para algo que siguen muchos desde un jugador (un marcador, un documento), un **tema** (`world.topic`): una raíz fija publica por dos árboles ([sección 5](#_5-multitudes-dos-arboles)).

## 3. Cosas propias: un dueño

- **Lo mío, al momento.** Cada jugador ejecuta sus propias cosas con su entrada, en cada tick, y ve el resultado al momento: nada espera a nadie.
- **Los demás, exactos.** Un jugador envía su entrada cuando cambia, y los demás ejecutan el mismo `step` con ella, así que entre cambios lo ven donde está, no una suposición. Un cambio que llega tarde se suaviza en 120 ms en lugar de saltar.
- **Un jugador que se queda callado** sigue como Echo medio segundo (su última entrada) y después se para, y nadie más se detiene; a los 10 s se va.
- **Un jugador que deja su pantalla** (el móvil bloqueado, la página en segundo plano) se para al momento en todas las pantallas, tuviera lo que tuviera pulsado, y su vista dice `away`. Al volver, su cosa está donde la veían los demás. Lo que lleva para todos (un bot) sigue mientras tanto.
- **Un jugador cuya página se cerró o se recargó** vuelve a su sala con `world.rooms.resume()`, conectado otra vez con los demás en uno o dos segundos.
- **Hacer algo a la cosa de otro** (`affect`: un disparo, una curación) va a su dueño, que lo aplica; un disparo se comprueba contra donde estaba el objetivo cuando el tirador lo vio (250 ms hacia atrás como mucho), así es justo para los dos.
- **Qué puede ver cada uno** (`visibleTo`): un dueño solo envía su cosa a quien puede verla (paredes, niebla, una mano de cartas).

Detalle: [@mesh2play/verified](/es/packages/verified), [Ocultar la latencia](/es/guide/latency).

## 4. Cosas compartidas: un comité

Una cosa que no es de nadie se pararía al irse su dueño. Una cosa compartida la lleva en cambio un **comité**: unos pocos jugadores cercanos, uno de los cuales dirige.

<div class="how-it-works">
<svg width="100%" viewBox="0 0 680 310" role="img" aria-labelledby="hiw-c-t hiw-c-d" style="max-width:680px;display:block;margin:1.5rem auto">
  <title id="hiw-c-t">Una cosa compartida que lleva un comité</title>
  <desc id="hiw-c-d">Dentro del comité, el líder envía cada tick (sus acciones y el hash del estado tras él) al suplente y a los miembros, que también lo corren y responden cuando les sale el mismo hash. El líder envía el estado a los jugadores de fuera; mientras el líder llega tarde, el suplente envía lo que predice. Los jugadores de fuera envían sus acciones al comité.</desc>
  <defs><marker id="hiw-c-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M2 1L8 5L2 9" fill="none" stroke="var(--vp-c-text-2)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>
  <rect x="20" y="30" width="360" height="268" rx="20" fill="var(--vp-c-brand-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1"/>
  <text x="200" y="52" text-anchor="middle" dominant-baseline="central" font-size="15" font-weight="600" fill="var(--vp-c-brand-1)">El comité (tres miembros)</text>
  <circle cx="95" cy="130" r="44" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <text x="95" y="122" text-anchor="middle" dominant-baseline="central" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">Líder</text>
  <text x="95" y="141" text-anchor="middle" dominant-baseline="central" font-size="10.5" fill="var(--vp-c-text-2)">corre cada tick</text>
  <circle cx="300" cy="130" r="44" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <text x="300" y="122" text-anchor="middle" dominant-baseline="central" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">Suplente</text>
  <text x="300" y="141" text-anchor="middle" dominant-baseline="central" font-size="10.5" fill="var(--vp-c-text-2)">el siguiente</text>
  <circle cx="197" cy="226" r="46" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <text x="197" y="218" text-anchor="middle" dominant-baseline="central" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">Miembro</text>
  <text x="197" y="237" text-anchor="middle" dominant-baseline="central" font-size="10.5" fill="var(--vp-c-text-2)">también lo corre</text>
  <line x1="141" y1="122" x2="252" y2="122" stroke="var(--vp-c-text-2)" stroke-width="1.4" marker-end="url(#hiw-c-arrow)"/>
  <text x="197" y="106" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">tick: acciones + hash</text>
  <line x1="254" y1="140" x2="143" y2="140" stroke="var(--vp-c-text-2)" stroke-width="1.4" stroke-dasharray="5 4" marker-end="url(#hiw-c-arrow)"/>
  <text x="197" y="156" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">mismo hash</text>
  <line x1="118" y1="168" x2="158" y2="198" stroke="var(--vp-c-text-2)" stroke-width="1.4" marker-end="url(#hiw-c-arrow)"/>
  <line x1="164" y1="210" x2="124" y2="180" stroke="var(--vp-c-text-2)" stroke-width="1.4" stroke-dasharray="5 4" marker-end="url(#hiw-c-arrow)"/>
  <text x="200" y="282" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">Un tick que tiene la mayoría está confirmado</text>
  <circle cx="560" cy="80" r="22" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1.2"/>
  <circle cx="620" cy="160" r="22" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1.2"/>
  <circle cx="560" cy="240" r="22" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1.2"/>
  <text x="590" y="30" text-anchor="middle" dominant-baseline="central" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">Jugadores de fuera</text>
  <line x1="384" y1="95" x2="532" y2="82" stroke="var(--vp-c-text-2)" stroke-width="1.4" marker-end="url(#hiw-c-arrow)"/>
  <text x="458" y="70" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">su estado</text>
  <line x1="344" y1="140" x2="594" y2="158" stroke="var(--vp-c-text-2)" stroke-width="1.4" stroke-dasharray="5 4" marker-end="url(#hiw-c-arrow)"/>
  <text x="470" y="166" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">su predicción, mientras el líder llega tarde</text>
  <line x1="536" y1="250" x2="384" y2="262" stroke="var(--vp-c-text-2)" stroke-width="1.4" stroke-dasharray="5 4" marker-end="url(#hiw-c-arrow)"/>
  <text x="462" y="276" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">acciones, intentos, golpes</text>
</svg>
</div>

### Quién está en él

- **Los que pueden llevarla.** Los jugadores cerca de la cosa que permite el `keep` del juego (cerca y vivos). Los que están más lejos la siguen, pero nunca la llevan.
- **La misma lista en todas las pantallas.** Un hash de la cosa y de cada candidato, ponderado por lo que puede llevar cada uno (un ordenador antes que un móvil; cada uno dice qué es en cuanto se enlaza), así cada pantalla calcula el mismo comité sin votar. Una vez por segundo el líder elige otra vez, así el comité sigue a quien está cerca.
- **Cuántos.** Lo dice `importance`: `normal` dos, `high` tres, `critical` cinco (`committeeSize`). Si hay menos jugadores, juega con los que hay y dice que es `provisional`.
- **No todos en un mismo Wi-Fi.** Los demás miembros son jugadores de otras redes que la del líder mientras haya suficientes, así que si se va la red del líder solo cae el líder.
- **El primer líder.** Los miembros se presentan por turnos, en el orden de la lista, a un lease (1,5 s) de distancia; los votos de la mayoría hacen líder a uno, casi siempre al primero y al momento. Dos que se presentaron en el mismo término lo vuelven a intentar, cada uno tras su propia parte de medio lease. En el mundo abierto, una cosa con pocos jugadores cerca espera a más hasta 4 s.
- **En una multitud nadie ve a todos,** y cada uno calcularía otra lista. Por eso, antes de presentarse, un jugador pregunta a los mejores que conoce a quién conocen *ellos*, una ida y vuelta o dos; quien vota y conoce a uno mejor lo dice y le da su voto a ese, salvo que se le haya pasado el turno; y a quien preguntó se le dice quién dirige en cuanto se sabe.
- **Dos que se encuentran.** Dos grupos lejos el uno del otro pueden empezar cada uno un comité para la misma cosa. Cuando se encuentran, solo los dos líderes deciden cuál sigue, con lo que firmó cada uno: el que leyó con qué [se durmió](#dormir-y-despertar) la cosa, si el otro aún no; si no, el de la cosa más antigua; si no, aquel en el que se quedó la mayoría del comité, el más grande, el del término más alto, el del id más bajo. El otro cede: pasa lo que se hizo con ella (cada acción una vez), y sus miembros y seguidores siguen al que se queda, con su palabra firmada.
- **Quién dirige.** El miembro más cercano a los demás en el Netmap: la dirección pasa a otro miembro cuando está más cerca por 20 ms y una quinta parte, 3 s seguidos, pasados los primeros 10 s del líder, así no cambia de un lado a otro. Un móvil que dirige se la pasa del mismo modo a un ordenador, salvo que esté mucho más lejos. Con `lead` (la pelota), el jugador que dice el estado, así lo que hace no espera a nadie.

### Qué hace cada uno

| Papel | Qué hace |
|---|---|
| **Líder** | Reúne las acciones y los totales enviados a la cosa, corre cada tick (100 ms por defecto) y lo envía a los miembros: sus acciones y el hash del estado tras él. Envía el estado a los jugadores de fuera (o por los árboles). Envía al hub lo que da un tick confirmado |
| **Suplente** | El miembro que va después del líder: corre cada tick como cualquier miembro, y es el primero en tomar el relevo. Mientras los ticks del líder llegan tarde, envía lo que predice a los jugadores de fuera; con una multitud, es la raíz del segundo árbol |
| **Miembros** | También corren cada tick, comprueban el hash y responden. Guardan cada acción enviada a la cosa, así quien dirija después tiene las que el líder nunca corrió |
| **Jugadores de fuera** | Muestran el estado más reciente que les llegó y lo hacen avanzar mientras el siguiente llega tarde; envían lo que hacen al comité (o hacia arriba por los árboles) |
| **Auditores** (opcional) | Máquinas del operador o testigos que reciben cada tick y comprueban su hash; nunca votan, confirman ni dirigen |

### Un tick, paso a paso

1. Un jugador actúa (`act`, `attempt`, `add`): la acción va a cada miembro, con un id y el momento en que se hizo.
2. Cuando el reloj dice que toca el tick, el líder toma las acciones que esperan, las de cada jugador por turnos (uno que inunda no retrasa a nadie más), las ordena por cuándo se hicieron y corre el `step` del juego.
3. Envía el tick a los miembros. Cada uno lo corre desde el mismo estado y responde cuando le sale el mismo hash.
4. Cuando la mayoría del comité tiene el tick, está **confirmado**: quien dirija después lo tiene. El botín, los pasos de misión y cómo fue un intento van solo por ticks confirmados.
5. Los jugadores de fuera reciben el estado: en cada tick mientras cambia, una vez por segundo mientras no.

### Nadie espera

- **Los miembros muestran el tick que toca por el reloj.** Pasado el último tick del líder, un miembro predice el siguiente con las acciones que tiene; el tick del líder sustituye a la predicción cuando llega, y nada de lo mostrado va hacia atrás. Un jugador recién elegido como miembro sigue mostrando lo que veía desde fuera hasta que le llega el estado del líder (puede que antes tenga que abrirse su enlace), y el que deja de ser miembro sigue desde lo último que mostró.
- **Los jugadores de fuera** muestran el estado más reciente que les llegó y lo hacen avanzar solos mientras el siguiente llega tarde; mientras tanto, el suplente envía lo que predice. En el mundo abierto, donde puede que no vean a los que la llevan, preguntan a los jugadores a la vista quién la lleva en cuanto su líder se retrasa.
- **Durante 13 s.** Hasta ahí sigue una pantalla sin noticias de un líder: más de lo que tarda otro en dirigir, se vaya quien se vaya.
- **Medido.** Con ticks de 100 ms, ningún miembro mostró lo mismo más de 170 ms, fallara lo que fallara (líder, suplente, los dos, un miembro; caída, silencio, lentitud, aislado, ido a otro sitio), en mil semillas de cada caso.

### Cuando se va el líder

<div class="how-it-works">
<svg width="100%" viewBox="0 0 720 300" role="img" aria-labelledby="hiw-g-t hiw-g-d" style="max-width:720px;display:block;margin:1.5rem auto">
  <title id="hiw-g-t">Cuando se va el líder</title>
  <desc id="hiw-g-d">El líder envía un tick cada 100 ms y luego se va. Tras dos ticks tarde, el suplente predice y envía su predicción; tras seis como mucho, se presenta y dirige. Las pantallas de los miembros muestran todo el tiempo el tick que toca por el reloj, y también las de los jugadores de fuera: nadie ve pararse la cosa.</desc>
  <defs><marker id="hiw-g-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M2 1L8 5L2 9" fill="none" stroke="var(--vp-c-text-2)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>
  <text x="150" y="50" text-anchor="end" dominant-baseline="central" font-size="12.5" font-weight="600" fill="var(--vp-c-text-1)">Líder</text>
  <text x="150" y="100" text-anchor="end" dominant-baseline="central" font-size="12.5" font-weight="600" fill="var(--vp-c-text-1)">Suplente</text>
  <text x="150" y="150" text-anchor="end" dominant-baseline="central" font-size="12.5" font-weight="600" fill="var(--vp-c-text-1)">Pantallas del comité</text>
  <text x="150" y="200" text-anchor="end" dominant-baseline="central" font-size="12.5" font-weight="600" fill="var(--vp-c-text-1)">Las demás</text>
  <line x1="170.0" y1="40" x2="170.0" y2="60" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
  <line x1="200.0" y1="40" x2="200.0" y2="60" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
  <line x1="230.0" y1="40" x2="230.0" y2="60" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
  <line x1="260.0" y1="40" x2="260.0" y2="60" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
  <line x1="290.0" y1="40" x2="290.0" y2="60" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
  <text x="298.0" y="50" text-anchor="start" dominant-baseline="central" font-size="12" fill="var(--vp-c-text-1)">se va</text>
  <line x1="170.0" y1="92" x2="170.0" y2="108" stroke="var(--vp-c-text-3)" stroke-width="1.5"/>
  <line x1="200.0" y1="92" x2="200.0" y2="108" stroke="var(--vp-c-text-3)" stroke-width="1.5"/>
  <line x1="230.0" y1="92" x2="230.0" y2="108" stroke="var(--vp-c-text-3)" stroke-width="1.5"/>
  <line x1="260.0" y1="92" x2="260.0" y2="108" stroke="var(--vp-c-text-3)" stroke-width="1.5"/>
  <line x1="290.0" y1="92" x2="290.0" y2="108" stroke="var(--vp-c-text-3)" stroke-width="1.5"/>
  <rect x="350.0" y="90" width="120.0" height="20" rx="4" fill="var(--vp-c-default-soft)" stroke="var(--vp-c-text-3)" stroke-width="1"/>
  <text x="410.0" y="100" text-anchor="middle" dominant-baseline="central" font-size="11" fill="var(--vp-c-text-2)">predice y lo envía</text>
  <line x1="500.0" y1="90" x2="500.0" y2="110" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
  <line x1="530.0" y1="90" x2="530.0" y2="110" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
  <line x1="560.0" y1="90" x2="560.0" y2="110" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
  <line x1="590.0" y1="90" x2="590.0" y2="110" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
  <line x1="620.0" y1="90" x2="620.0" y2="110" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
  <line x1="650.0" y1="90" x2="650.0" y2="110" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
  <line x1="680.0" y1="90" x2="680.0" y2="110" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
  <line x1="710.0" y1="90" x2="710.0" y2="110" stroke="var(--vp-c-brand-1)" stroke-width="2"/>
  <text x="485.0" y="76" text-anchor="middle" dominant-baseline="central" font-size="11" fill="var(--vp-c-text-1)">se presenta, elegido</text>
  <rect x="170.0" y="140" width="540.0" height="20" rx="4" fill="var(--vp-c-brand-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1"/>
  <text x="440.0" y="150" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-1)">el tick que toca por el reloj: predicho mientras no llega ninguno</text>
  <rect x="170.0" y="190" width="540.0" height="20" rx="4" fill="var(--vp-c-brand-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1"/>
  <text x="440.0" y="200" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-1)">el estado del líder, luego la predicción del suplente, luego el del nuevo líder</text>
  <line x1="170.0" y1="240" x2="710.0" y2="240" stroke="var(--vp-c-text-2)" stroke-width="1.4" marker-end="url(#hiw-g-arrow)"/>
  <line x1="290.0" y1="236" x2="290.0" y2="244" stroke="var(--vp-c-text-2)" stroke-width="1"/>
  <text x="290.0" y="256" text-anchor="middle" dominant-baseline="central" font-size="11" fill="var(--vp-c-text-2)">0</text>
  <line x1="350.0" y1="236" x2="350.0" y2="244" stroke="var(--vp-c-text-2)" stroke-width="1"/>
  <text x="350.0" y="256" text-anchor="middle" dominant-baseline="central" font-size="11" fill="var(--vp-c-text-2)">200 ms</text>
  <line x1="470.0" y1="236" x2="470.0" y2="244" stroke="var(--vp-c-text-2)" stroke-width="1"/>
  <text x="470.0" y="256" text-anchor="middle" dominant-baseline="central" font-size="11" fill="var(--vp-c-text-2)">600 ms</text>
  <line x1="590.0" y1="236" x2="590.0" y2="244" stroke="var(--vp-c-text-2)" stroke-width="1"/>
  <text x="590.0" y="256" text-anchor="middle" dominant-baseline="central" font-size="11" fill="var(--vp-c-text-2)">1 s</text>
  <text x="350.0" y="272" text-anchor="middle" dominant-baseline="central" font-size="11" fill="var(--vp-c-text-2)">tarde: 2 ticks</text>
  <text x="470.0" y="288" text-anchor="middle" dominant-baseline="central" font-size="11" fill="var(--vp-c-text-2)">se fue: 6 ticks como mucho</text>
</svg>
</div>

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

### Mandatos: por qué nadie puede hacerse pasar por líder

Cada líder dirige un **mandato**, un número que solo crece. Lo que lo prueba es ese número con los votos firmados de la mayoría del comité anterior; cada jugador lo comprueba antes de seguir a un líder nuevo (un líder enseña sus mandatos con sus primeros estados de un mandato a los de fuera de su comité, y a quien se los pide). Uno falsificado (votos de jugadores de fuera del comité, votos para otro mandato), uno más antiguo o un rival del mismo mandato se rechazan, así un jugador que no fue elegido no se lleva a nadie con él.

### Un líder que falla

Cada miembro corre él mismo cada tick, así que a un líder que dice que un tick dio otra cosa de la que da se le encuentra al momento: un miembro al que le sale otro hash dice a los demás lo que le salió, y si la mayoría del comité dice lo mismo lo sustituyen (dejan de seguirlo, eligen a otro y lo dejan fuera diez minutos). Un miembro solo en lo que le salió es el que se perdió algo, y pide el estado entero. En un comité al que le faltan miembros un momento (acaban de irse algunos) es la palabra de uno contra la de otro: el miembro espera hasta 5 s a que el siguiente diga quién tiene razón, así un tramposo que se queda solo con el líder no se lleva la dirección. Los totales que cuenta un tick se comprueban por muestreo: cada dos segundos cada miembro pide al líder las firmas de unos pocos que contó; uno del que no tiene firma es un total que se inventó.

### Nadie es un tramposo porque alguien lo diga

Un comité sustituye a su líder por cualquier motivo, porque a un jugador honrado eso no le cuesta nada: el siguiente sigue, y el primero conserva todo lo que tiene. Llamar tramposo a alguien es otra cosa, y mucho de lo que hacen jugadores honrados parece una trampa por un momento. Por eso hay tres pasos, y solo el último quita algo:

1. **Sustituido.** Por su comité, para esta cosa, diez minutos. Sin culpa.
2. **Una pista.** Lo que un líder honrado casi nunca hace (otro hash con el mismo motor de navegador, un total o una acción sin firma) se le dice al hub, igual que lo que un jugador dice de otro desde el menú del juego. Se guarda para el staff y no le quita nada a nadie, por muchos que lo digan.
3. **Un veredicto.** Una persona lo mira y decide, con un motivo que el jugador lee. Puede apelar una vez, y se le devuelve todo si fue un error ([Avisos, veredictos y apelaciones](/es/guide/hub#avisos-veredictos-y-apelaciones)).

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

### Cada acción es de su jugador

Cada jugador firma lo que le hace a una cosa compartida, una vez, y corre al momento: nadie espera a una firma. Las comprobaciones vienen después, fuera del hilo del juego, y solo donde hacen falta:

| Cómo le llegó una acción a un miembro | Qué hace |
|---|---|
| Directamente de su jugador, por su propio enlace | Nada: el enlace ya dice quién es |
| Se la pasó otro jugador, o subió por los árboles de una multitud | Se comprueba su firma antes de tomarla |
| Solo en el tick del líder, y medio segundo después sigue igual | Le pide la firma al líder |

Un líder que no puede enseñar una se la inventó. Se le sustituye como arriba, y lo que se inventó se **deshace**: el nuevo líder corre otra vez los últimos ticks sin ella, así el cofre que cogió en tu nombre vuelve a ser tuyo y se queda cada golpe de verdad. A un líder que nunca corre lo que hace un jugador (lo deja fuera) se le descubre igual: los miembros también tienen esas acciones, las envían otra vez y lo sustituyen. Mientras tanto no se firma ningún botín que diera un tick así.

### Jugada a jugada

Lo que se juega por turnos (ajedrez, cartas, un concurso, una votación) también es una cosa compartida, con las reglas dadas jugada a jugada: `turns` dice a quién le toca, si una jugada vale, qué deja y cuánto dura un turno. Las jugadas corren de una en una, en el orden en que se hicieron; el jugador ve la suya al momento, y si otro llegó antes se le quita. Ver [Por turnos](/es/guide/turns).

### Cada sitio tiene la suya

Una cosa compartida es del sitio donde está: el boss del mundo abierto no es el de una sala, aunque el juego pida los dos con el mismo id. Cuando un jugador entra en una sala, su comité del mundo se entera y sigue sin él, y la cosa de la sala empieza allí (o se sigue, si ya la llevan); al volver al mundo, está como la dejaron los que se quedaron. Lo que el juego tiene en la mano sigue a su jugador de un sitio a otro, y lo que la cosa dio un momento antes se firma y se envía igual.

### Cosas quietas

Una puerta que nadie abre no cambia nada tick tras tick. Tras tres ticks así, el líder dice a sus miembros que está quieta y solo les envía un tick cada medio lease; los jugadores de fuera reciben el estado una vez por segundo. La primera acción la despierta al momento. En una sala de seis, una puerta que nadie usó costó de 10 a 12 mensajes por segundo en lugar de 39.

### Dormir y despertar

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

### Qué le hacen los jugadores

| | Para | Qué garantiza |
|---|---|---|
| `act(name, data)` | Casi todo: abrir, usar, hablar | Corre una vez, en el siguiente tick de quien dirija |
| `attempt(name, data)` | Lo que puede no salir: coger un cofre al que llegan dos | Se ve al momento; `outcome` dice `confirmed`, `conflict` (el paso lo rechazó con `ctx.refuse`: otro llegó antes) o `undone` (nunca corrió: corre en los 3 s siguientes a hacerse o nunca, así `undone` es definitivo) |
| `add(amount)` | Puntos que tienen que ser exactos: daño, puntuación | El total acumulado de este jugador, firmado por él: cuenta una vez dirija quien dirija, llegue las veces que llegue |

Dentro de un tick las acciones van en el orden en que se hicieron, no en el que llegaron (`fair` hace esperar ese tiempo a cada acción, así un jugador lejos del líder que actuó antes va primero: para cofres disputados, no para combates).

### Lo que da

`gives(before, after, tick)` dice lo que da un tick: botín (`items`, monedas) o una nota en el libro de cuentas del jugador (un paso de una misión). Cuando el tick está confirmado, cada miembro salvo el que lo recibe firma un recibo, y el líder lo envía al hub, que lo guarda una vez, también si el líder se va justo después. El hub lo acepta de jueces con reputación o, con `committeeValuePerHour`, de dos jugadores como mínimo, hasta lo que un jugador puede recibir así por hora; los jugadores sin reputación solo dan y anotan, nunca quitan ni mueven; y solo ponen marcas en las clasificaciones que tú digas (`committeeBoards`: los tiempos de una carrera, firmados por quienes la corrieron).

### Quién vigila al comité

Un comité descubre a un líder que miente, pero no a tres amigos que se ponen de acuerdo en la mentira. Por eso lo que da una cosa puede tener un **testigo**: un jugador lejos de ella, sorteado por el hub entre los conectados, recibe cada tick del líder, lo corre con las reglas del juego y firma lo que da.

1. El líder pide testigos al hub. El hub sortea tres jugadores en un ordenador, según quién pide y cuándo, nunca según la cosa: pedir otra vez, o para otras cosas, da los mismos, así que nadie puede ir probando hasta que salga un amigo.
2. El primero que puede, vigila: el líder le manda cada tick, unos KB por segundo. Nadie de los que están cerca lo espera, y no cambia nada.
3. Solo firma cuando sabe que el estado es cierto: desde que la cosa está como nueva (`fresh`: un jefe por encima de nueve décimas de su vida, un cofre cerrado), con todos los ticks desde entonces corridos por él. Si un tick dio otra cosa, no firma nada hasta que la cosa vuelva a estar como nueva. Sin acusar a nadie: lo que da la cosa simplemente sigue sin testigo.
4. Cada diez minutos lo releva otro, que sabe por el anterior, firmado, que el estado es cierto.

| Quién lo firma | Cuánto puede recibir un jugador por hora | En espera |
|---|---|---|
| Dos jugadores del comité como mínimo | `committeeValuePerHour` | `committeeHoldSeconds` (un minuto) |
| Un jugador del comité como mínimo y un testigo que sorteó el hub | `witnessedValuePerHour` | No |
| Jueces con reputación (los tuyos, o jugadores que se la ganaron) | Sin límite | No |

| | |
|---|---|
| **A favor** | Botín que vale algo sin ningún servidor tuyo en el juego; gratis para ti; los jugadores no notan nada |
| **En contra** | Un jugador que vigila gasta unos KB por segundo y un poco de procesador en cosas de otros (dos a la vez como mucho, solo ordenadores; `witness: false` dice que no). Demuestra que se siguieron las reglas, no que jugara una persona: un bot que juega según las reglas no se descubre. Con pocos jugadores conectados puede no haber a quién sortear, y vale el límite menor |

Es opcional: pon `witnessedValuePerHour` en el hub, y declara la cosa en `things` con `shared` (así los jugadores que están lejos conocen sus reglas).

Detalle: [Una cosa que llevan unos pocos](/es/guide/open-world#una-cosa-que-llevan-unos-pocos-un-boss-la-pelota-una-puerta), [Committee](/es/packages/verified#committee-una-cosa-compartida-que-llevan-unos-pocos).

## 5. Multitudes: dos árboles

A un boss de mundo lo siguen cientos; su líder no puede enviar a cada uno, ni oír cada golpe. Con `crowd`, el estado baja por **dos árboles** y lo que suman los jugadores sube por ellos.

<div class="how-it-works">
<svg width="100%" viewBox="0 0 680 300" role="img" aria-labelledby="hiw-t-t hiw-t-d" style="max-width:680px;display:block;margin:1.5rem auto">
  <title id="hiw-t-t">Dos árboles para una multitud</title>
  <desc id="hiw-t-d">El árbol uno tiene su raíz en el líder y el árbol dos en el suplente. Los jugadores A y B pasan cosas en el árbol uno y son hojas en el dos; C y E pasan cosas en el árbol dos y son hojas en el uno. El estado baja por los dos árboles; los totales de cada jugador suben.</desc>
  <defs><marker id="hiw-t-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M2 1L8 5L2 9" fill="none" stroke="var(--vp-c-text-2)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>
  <text x="170" y="20" text-anchor="middle" dominant-baseline="central" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">Árbol 1</text>
  <text x="510" y="20" text-anchor="middle" dominant-baseline="central" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">Árbol 2</text>
  <line x1="170" y1="88" x2="100" y2="132" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="170" y1="88" x2="240" y2="132" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="100" y1="170" x2="60" y2="222" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="100" y1="170" x2="135" y2="222" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="240" y1="170" x2="205" y2="222" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <line x1="240" y1="170" x2="280" y2="222" stroke="var(--vp-c-brand-1)" stroke-width="1.4"/>
  <circle cx="170" cy="60" r="30" fill="var(--vp-c-brand-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <text x="170" y="60" text-anchor="middle" dominant-baseline="central" font-size="11" font-weight="600" fill="var(--vp-c-text-1)">Líder</text>
  <circle cx="100" cy="150" r="18" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <text x="100" y="150" text-anchor="middle" dominant-baseline="central" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">A</text>
  <circle cx="240" cy="150" r="18" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <text x="240" y="150" text-anchor="middle" dominant-baseline="central" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">B</text>
  <circle cx="60" cy="240" r="16" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1.2"/>
  <text x="60" y="240" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-1)">C</text>
  <circle cx="135" cy="240" r="16" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1.2"/>
  <text x="135" y="240" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-1)">D</text>
  <circle cx="205" cy="240" r="16" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1.2"/>
  <text x="205" y="240" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-1)">E</text>
  <circle cx="280" cy="240" r="16" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1.2"/>
  <text x="280" y="240" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-1)">F</text>
  <line x1="510" y1="88" x2="440" y2="132" stroke="var(--vp-c-brand-1)" stroke-width="1.4" stroke-dasharray="5 4"/>
  <line x1="510" y1="88" x2="580" y2="132" stroke="var(--vp-c-brand-1)" stroke-width="1.4" stroke-dasharray="5 4"/>
  <line x1="440" y1="170" x2="400" y2="222" stroke="var(--vp-c-brand-1)" stroke-width="1.4" stroke-dasharray="5 4"/>
  <line x1="440" y1="170" x2="475" y2="222" stroke="var(--vp-c-brand-1)" stroke-width="1.4" stroke-dasharray="5 4"/>
  <line x1="580" y1="170" x2="545" y2="222" stroke="var(--vp-c-brand-1)" stroke-width="1.4" stroke-dasharray="5 4"/>
  <line x1="580" y1="170" x2="620" y2="222" stroke="var(--vp-c-brand-1)" stroke-width="1.4" stroke-dasharray="5 4"/>
  <circle cx="510" cy="60" r="30" fill="var(--vp-c-brand-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <text x="510" y="60" text-anchor="middle" dominant-baseline="central" font-size="11" font-weight="600" fill="var(--vp-c-text-1)">Suplente</text>
  <circle cx="440" cy="150" r="18" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <text x="440" y="150" text-anchor="middle" dominant-baseline="central" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">C</text>
  <circle cx="580" cy="150" r="18" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.2"/>
  <text x="580" y="150" text-anchor="middle" dominant-baseline="central" font-size="13" font-weight="600" fill="var(--vp-c-text-1)">E</text>
  <circle cx="400" cy="240" r="16" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1.2"/>
  <text x="400" y="240" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-1)">A</text>
  <circle cx="475" cy="240" r="16" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1.2"/>
  <text x="475" y="240" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-1)">B</text>
  <circle cx="545" cy="240" r="16" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1.2"/>
  <text x="545" y="240" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-1)">D</text>
  <circle cx="620" cy="240" r="16" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1.2"/>
  <text x="620" y="240" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-1)">F</text>
  <line x1="340" y1="90" x2="340" y2="230" stroke="var(--vp-c-text-2)" stroke-width="1.4" marker-end="url(#hiw-t-arrow)"/>
  <text x="352" y="160" text-anchor="start" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">estado</text>
  <line x1="326" y1="230" x2="326" y2="90" stroke="var(--vp-c-text-2)" stroke-width="1.4" stroke-dasharray="5 4" marker-end="url(#hiw-t-arrow)"/>
  <text x="314" y="160" text-anchor="end" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">totales</text>
  <text x="340" y="282" text-anchor="middle" dominant-baseline="central" font-size="12" fill="var(--vp-c-text-2)">Cada jugador pasa cosas en un árbol y es una hoja en el otro</text>
</svg>
</div>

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

Un tema (`world.topic`) usa los mismos árboles con una raíz fija (un marcador, un documento): sus árboles se paran si se va la raíz, así que una cosa que tiene que sobrevivir a quien la ejecuta es una cosa compartida con `crowd`.

Detalle: [Algo que siguen muchos](/es/guide/open-world#algo-que-siguen-muchos-un-boss-un-marcador-un-documento), [La sigue una multitud](/es/guide/open-world#la-sigue-una-multitud-un-boss-de-mundo).

## 6. Cosas ambientales: nadie

Lo que solo depende del tiempo no necesita comité ni mensajes: `world.ambient(id, { at(tick, ctx) })` calcula su estado en cada pantalla con el reloj del hub, con los mismos números aleatorios en todas, así todas muestran el mismo tiempo en el mismo momento.

## 7. El hub

- **Qué guarda.** Las cuentas y sus claves de dispositivo, las partidas, los inventarios y saldos, el libro de cuentas de los recibos finales, las clasificaciones, los amigos, los gremios, las salas y sus plazas.
- **Qué decide.** Si un recibo cuenta: quién lo firmó (jueces con reputación, o un comité dentro de su límite por hora), si ya estaba guardado, si rompe las reglas de la economía. El valor nunca sale de lo que dice una pantalla.
- **Qué no hace nunca.** Ejecutar el juego. Si se cae, los jugadores ya conectados siguen jugando; lo que dio un comité se vuelve a enviar cada pocos segundos, durante diez minutos, hasta que el hub lo tiene.
- **Lo que le dice al juego.** Dos documentos que firma: quién no puede jugar, y lo que publicó el staff ([noticias, eventos y configuración](/es/guide/operations#noticias-eventos-y-configuracion)). Abajo, cómo llegan a todos.
- **Dos hubs, el mismo comportamiento.** El hub PHP (hosting compartido, MySQL, PostgreSQL o SQLite) y el hub Node pasan la misma batería de conformidad.

### Lo que deben saber todos, de jugador a jugador

1. Algo cambia (un baneo, un evento). El hub firma el documento nuevo y responde al momento a unos pocos de los sondeos que esperan; los demás se enteran de que hay algo más nuevo en su siguiente sondeo.
2. El primer jugador que lo oye se lo pide al hub, antes de 5 s, en un momento al azar.
3. Se lo dice a los jugadores con los que está conectado, en su sala o no (también a sus vecinos de la malla del juego): «tengo este». Quien tiene uno más viejo se lo pide, comprueba la firma del hub y se lo dice a los suyos. De sala en sala, todo el juego lo tiene en segundos, con unas pocas peticiones al hub.
4. Cada jugador se lo pregunta también al hub cada 10 minutos más o menos, por si nadie se lo contó.

Un mentiroso por el camino solo puede callarse: no puede firmar, y lo que es más viejo que lo que tiene un jugador no se acepta.

**El mismo tick para todos.** Un evento o una configuración cambia las reglas, así que empieza, cambia y termina como pronto un minuto después de que lo diga el staff, y cada pantalla lo activa por la hora del tick en el reloj compartido. Lo que dice un documento del próximo minuto no cambia nunca, así que dos miembros de un comité nunca corren un tick con configuraciones distintas. Uno incomunicado más tiempo lo corre con la vieja: su estado sale distinto, pide el bueno y, si era el líder, se le sustituye sin echarle la culpa (`stale`).

Detalle: [El hub](/es/guide/hub), [Economía fiable](/es/recipes/economy).

## En una mala noche, medido

`examples/storm` juega un mundo abierto entero mientras todo sale mal, y comprueba lo que ve cada jugador honesto. Dos pueblos en dos continentes (30 ms dentro de uno, 110 entre los dos, un 2 % de los mensajes rápidos perdidos), cada uno con un monstruo al que pegan todos, cofres a por los que van muchos a la vez, y puertas. Por turnos: se caen los líderes de los dos monstruos, la red de un pueblo se parte en dos durante 6 s, uno de cada diez jugadores se queda en un fotograma cada 0,9 s, uno de cada diez cierra la página. Uno de cada diez hace trampas todo el rato: su monstruo muere diez veces más rápido, sus cofres son siempre suyos.

| | 40 jugadores, 45 s | 120 jugadores, 60 s | 300 jugadores, 60 s |
|---|---|---|---|
| Lo máximo que un monstruo estuvo quieto en una pantalla (cambia cada 100 ms) | 0,27 s | 0,25 s | 0,27 s |
| Lo mismo en las pantallas que la partición dejó aisladas | 0,2 s | 0,22 s | 0,15 s |
| Un cambio está en las demás pantallas a los: la mitad, el 99 %, la última | 0,1, 0,2, 0,8 s | 0,08, 0,2, 0,8 s | 0,15, 0,4, 1,1 s |
| Golpes contados, de los dados | 3.095 de 3.095 | 13.911 de 13.911 | 35.070 de 35.070 |
| Cofres abiertos; por dos a la vez | 22; ninguno | 92; ninguno | 438; ninguno |
| Jugadores honestos señalados al hub como raros | ninguno | ninguno | ninguno |
| Mensajes que envía cada jugador por segundo | 180 | 270 | 380 |

Con 300, a cada cosa la siguen 150 jugadores y su líder aún envía a cada uno por separado; para eso está `crowd`, y [mil alrededor de un boss](/es/guide/big-matches) ven cada cambio en medio segundo. Pruébalo: `npx tsx examples/storm/run.ts 120 60` (`STORM_SEED=7`: otra noche, la misma cada vez).

## Servidores opcionales

Todo juego funciona solo con el hub principal. Añade servidores solo por lo que aportan:

| | Qué aporta | Qué cuesta | Cuándo |
|---|---|---|---|
| **Hub edge** | Señalización cerca de los jugadores: primeras conexiones en unos cientos de ms en lugar de 1 a 2 s con PHP, y el hub principal libre de consultas (unos 10.000 jugadores por cada edge Node pequeño) | Un servidor que mantener (unos 5 € al mes), con el secreto del hub principal | Cuando lo que te limita son las consultas al hub principal, o las primeras conexiones tienen que abrirse antes ([detalle](/es/guide/hub#con-joinworld-opcional-y-cuando-merece-la-pena)) |
| **[Ancla](/es/guide/anchors)** | Un jugador que siempre está: juego en vivo para quienes están en redes que bloquean UDP, los primeros enlaces al momento, y sin límite para lo que dan las cosas que vigila | Un servidor pequeño tuyo, y el ancho de banda de las parejas que lleva | Cuando algunos de tus jugadores no llegan unos a otros, o lo que dan tus cosas vale más de lo que puede dar un comité ([cuándo no](/es/guide/anchors#cuando-no-la-necesitas)) |
| **TURN** | Juego en vivo para las pocas parejas que ningún jugador puede llevar (redes que bloquean UDP) | Lo que cobre el proveedor, solo por esas parejas | Cuando esos jugadores tienen que jugar en vivo, no solo ver la sala |

## Lo que todavía no hace

- Dónde están los jugadores cerca de una cosa compartida, tal como lo ve su paso (`near`), viene del líder; sus miembros lo comprueban, pero una mentira sobre un jugador entre muchos no se descubre.
- Cuando se encuentran dos comités, lo antigua que es la cosa de cada uno y si leyó con qué se durmió es la palabra de su líder: un tramposo cerca puede decir que la suya es más antigua y quedarse con ella. Lo que dé entonces no tiene testigo (el suyo no vio ese estado) hasta que la cosa vuelva a estar como nueva.
- Dos cuentas que se ponen de acuerdo pueden escribir lo que guardó al dormirse una cosa, sin estar cerca (30 escrituras por minuto cada una como mucho).
- A dos de tres que mienten juntos (el líder y un miembro) no los descubre su comité. Lo que ganan es lo que puede dar un comité sin testigo, o lo deciden jueces con reputación ([Proof-of-Play](/es/guide/proof-of-play)).
- Un jugador que aún no conoce ningún mandato de una cosa toma el primero correcto que le enseñan: uno rodeado solo de tramposos puede recibir uno falso (ve un estado falso; nada falso llega a los demás).
- Cada jugador dice dónde está: un tramposo puede decir que está en otro sitio para ver allí.

La [hoja de ruta](https://github.com/serot-dev/mesh2play/blob/main/ROADMAP.es.md) dice lo que viene.
