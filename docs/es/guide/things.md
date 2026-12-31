---
description: "Los tres tipos de cosas de Mesh2Play, propias, compartidas y ambientales: quién lleva cada una, cómo se declara, qué hacen sus opciones y qué hacer cuando la siguen cientos."
---
# Tipos de cosas

**Una cosa es lo que hay ahora en tu app: un personaje, un cofre, un cursor.** Hay tres tipos, y los distingue una sola pregunta: **¿quién la cambia?** Una persona, varias o nadie. Respóndela y la librería hace el resto: quién la lleva, a quién se le manda y qué pasa cuando alguien se va.

<Drawing name="things" />

| Tipo | Quién la cambia | Quién la lleva | Ejemplos |
|---|---|---|---|
| **1. Propia** (`own`, `presence`, `topic`) | Una persona | Esa persona, en su dispositivo, al momento | Un personaje, un coche, un cursor, las diapositivas de una charla |
| **2. Compartida** (`shared`, `turns`) | Varias | Unos pocos de los presentes, uno de los cuales dirige | Un jefe, un cofre, una puerta, una mesa de cartas, un tablero, una votación |
| **3. Ambiental** (`world.ambient`) | Nadie | Nadie: cada pantalla la calcula con el reloj común | El día y la noche, la ruta de una patrulla, una cuenta atrás |

- **Quién la ve no cuenta.** A tu personaje lo ven todos, y sigue siendo tuyo: es propio.
- **Que otro te dispare no la hace compartida.** El otro lo pide y tu dispositivo lo aplica: tu vida sigue siendo tuya. La vida de un jefe no es de nadie en particular, así que es compartida.
- **No todo es una cosa.** Una línea de chat pasa y se acaba, y una partida guardada tiene que estar mañana: tienen su sitio en [el mapa completo](#el-mapa-completo).

## Cosas propias: un dueño

### `own`, `presence` o `topic`

Las tres son de una sola persona, y nadie más las cambia. Las distinguen dos preguntas: ¿tiene **reglas**?, y ¿la siguen **cientos**?

| | `own` | `presence` | `topic` |
|---|---|---|---|
| Qué es | Algo que se mueve con reglas: velocidad, paredes, vida | Un dato que solo importa ahora | Un dato que siguen cientos |
| Qué se envía | Lo que pulsa su dueño, cuando cambia | El dato, como mucho `rate` veces por segundo (10 si no dices otra cosa) | Lo que publica su dueño, y lo van pasando entre todos |
| Qué hacen los demás | Ejecutan las mismas reglas, así se mueve suave entre mensajes | Muestran el último que llegó | Muestran el último que llegó |
| Otros pueden hacerle algo | Sí, con `affect`: un disparo, una curación | No | Pueden responder con `add`: aplausos |
| Para | Un personaje, un coche, un avatar que camina | Un cursor, quién está escribiendo, una mano levantada, un gesto | Las diapositivas de una charla, una retransmisión |

```ts
// own: cómo empieza y cómo se mueve
const hero = own<{ x: number }, number>({
  idle: 0,
  spawn: () => ({ x: 0 }),
  step: (h, dir) => ({ x: h.x + dir * 4 }),
});
// presence: solo qué dato es
const cursor = presence<{ x: number; y: number }>();
// topic: quién lo publica, y qué hace cada uno con él
const slides: WorldTopic<{ page: number }> = world.topic('slides', { root: speaker });
if (slides.isRoot) slides.publish({ page: 3 });
slides.onData((s) => show(s.page));
```

**Por qué no basta una.** Un personaje enviado como un simple dato iría a saltos en las pantallas de los demás, de un mensaje al siguiente. Un cursor no tiene reglas que ejecutar: nadie puede calcular adónde moverá la mano el ratón. Si le escribirías un `step`, es `own`; si basta con decir «ahora está así», es `presence`; y si tienen que saberlo cientos, es `topic`.

### Cómo se comporta una cosa `own`

- **Lo mío, al momento.** Cada jugador ejecuta sus propias cosas con su entrada, en cada tick, y ve el resultado al momento: nada espera a nadie.
- **Los demás, exactos.** Un jugador envía su entrada cuando cambia, y los demás ejecutan el mismo `step` con ella, así que entre cambios lo ven donde está, no una suposición. Un cambio que llega tarde se suaviza en 120 ms en lugar de saltar.
- **Un jugador que se queda callado** sigue como [Echo](#echo) medio segundo (su última entrada) y después se para, y nadie más se detiene; a los 10 s se va.
- **Un jugador que deja su pantalla** (el móvil bloqueado, la página en segundo plano) se para al momento en todas las pantallas, tuviera lo que tuviera pulsado, y su vista dice `away`. Al volver, su cosa está donde la veían los demás. Lo que lleva para todos (un bot) sigue mientras tanto.
- **Un jugador cuya página se cerró o se recargó** vuelve a su sala con `world.rooms.resume()`, conectado otra vez con los demás en uno o dos segundos.
- **Hacer algo a la cosa de otro** (`affect`: un disparo, una curación) va a su dueño, que lo aplica; un disparo se comprueba contra donde estaba el objetivo cuando el tirador lo vio (250 ms hacia atrás como mucho), así es justo para los dos.
- **Qué puede ver cada uno** (`visibleTo`): un dueño solo envía su cosa a quien puede verla (paredes, niebla, una mano de cartas).

### Echo

Un **Echo** es lo que deja un jugador en las pantallas de los demás cuando pierde la señal: su cosa sigue un momento con la última entrada que envió, así un corte breve no se nota. La vista lo dice con `echo`, por si quieres dibujarlo distinto. Si su dueño vuelve a tiempo, la retoma y la diferencia se suaviza; si no, la cosa se queda quieta hasta que vuelva o se vaya. Un Echo solo rellena la pantalla: lo que pasó de verdad lo dice su dueño.

Detalle: [@mesh2play/verified](/es/packages/verified), [Esconder la latencia](/es/guide/latency).

## Cosas compartidas: de todos

Aquí también hay dos formas: `shared`, donde cualquiera actúa cuando quiere (un cofre, un tablero), y [`turns`](/es/guide/turns), donde se juega uno detrás de otro (ajedrez, un concurso de preguntas). Lo que sigue es `shared`.

`step` son las reglas: recibe el estado y lo que hizo la gente desde el último tick, y devuelve el estado nuevo. Debe ser [determinista](/es/guide/determinism), porque lo ejecutan varios dispositivos.

```ts
type Chest = { owner: string | null };
const chest: WorldShared<Chest, null> = world.shared('chest-3', {
  spawn: () => ({ owner: null }),
  step: (c: Chest, picks: readonly Action<null>[], _near, ctx) => {
    for (const p of picks) {
      if (c.owner) ctx.refuse(p); // otra persona llegó antes
      else c = { owner: p.by };
    }
    return c;
  },
});
const { outcome } = chest.attempt('pick', null);
if ((await outcome) === 'conflict') toast('Alguien lo cogió antes');
chest.onState((c, _tick, confirmed) => draw(c, confirmed)); // no des nada de valor hasta que esté confirmado
```

Nadie espera a la red para dibujarla: cada pantalla sigue por su cuenta mientras el siguiente estado llega tarde. Quién la lleva, y qué pasa cuando se va, está en [Comités y árboles](/es/guide/committees).

### Qué le hacen los jugadores

| | Para | Qué garantiza |
|---|---|---|
| `act(name, data)` | Casi todo: abrir, usar, hablar | Corre una vez, en el siguiente tick de quien dirija |
| `attempt(name, data)` | Lo que puede no salir: coger un cofre al que llegan dos | Se ve al momento; `outcome` dice `confirmed`, `conflict` (el paso lo rechazó con `ctx.refuse`: otro llegó antes) o `undone` (nunca corrió: corre en los 3 s siguientes a hacerse o nunca, así `undone` es definitivo) |
| `add(amount)` | Puntos que tienen que ser exactos: daño, puntuación | El total acumulado de este jugador, firmado por él: cuenta una vez dirija quien dirija, llegue las veces que llegue |

Dentro de un tick las acciones van en el orden en que se hicieron, no en el que llegaron (`fair` hace esperar ese tiempo a cada acción, así un jugador lejos del líder que actuó antes va primero: para cofres disputados, no para combates).

### Lo que da

`gives(before, after, tick)` dice lo que da un tick: botín (`items`, monedas) o una nota en el libro de cuentas del jugador (un paso de una misión). Cuando el tick está confirmado, cada miembro salvo el que lo recibe firma un recibo, y el líder lo envía al hub, que lo guarda una vez, también si el líder se va justo después. El hub lo acepta de jueces con reputación o, con `committeeValuePerHour`, de dos jugadores como mínimo, hasta lo que un jugador puede recibir así por hora; los jugadores sin reputación solo dan y anotan, nunca quitan ni mueven; y solo ponen marcas en las clasificaciones que tú digas (`committeeBoards`: los tiempos de una carrera, firmados por quienes la corrieron).

### Sus opciones

| Opción | Qué hace | Para qué |
|---|---|---|
| `importance` | Cuántos la llevan: `normal` dos, `high` tres, `critical` cinco | Más, cuanto más dolería perderla |
| `tickMs` | Cada cuánto da un paso (100 por defecto) | [Más abajo](#cada-cuanto-hace-tick) |
| `keep` | Quién puede llevarla: cerca de ella, vivo | Un jefe con guarida |
| `lead` | La dirige quien diga el estado, así lo que hace no espera a nadie | El balón, quien tiene el lápiz |
| `fair` | Las acciones esperan estos ms y se aplican en el orden en que se hicieron | Lo que se disputa, carreras a una meta. No para un combate |
| `sleep` | El hub la guarda mientras no hay nadie cerca; `wake` dice qué le hizo el tiempo | Un jefe muerto o un cofre abierto, en mundo abierto |
| `crowd` | Llega a todos por árboles | Más de unos treinta siguiéndola |
| `gives` | Qué da un tick: botín, un paso de una misión | Lo que debe guardar el hub |
| `fresh` | Si está como nueva, para que un testigo pueda empezar a mirarla | Con `witnessedValuePerHour` |
| `predict: 'late'` | Quienes la llevan muestran el tick más nuevo, no el que toca por el reloj | Cosas en las que quedaría feo deshacer una predicción |

### Cada cuánto hace tick

`tickMs` (100 por defecto) es lo que espera una acción al tick siguiente (la mitad de media) y cuántos mensajes cuesta: cada tick va del líder a cada miembro y vuelve, y a cada jugador que la sigue (por los árboles, con `crowd`). Con la predicción continua ninguna pantalla espera a los ticks, así que un tick solo tiene que ser tan corto como cambia la cosa.

| Tipo de cosa | `tickMs` | |
|---|---|---|
| Un combate donde cada golpe debe verse al momento (un duelo, un boss pequeño) | 50 | Una acción espera 25 ms de media; el doble de mensajes que por defecto |
| Un boss, un boss de mundo | 100 | Por defecto: el ejemplo del boss de mundo con 300 jugadores, 46 mensajes por segundo en la raíz de los árboles |
| Una puerta, un cofre, un ascensor, un punto de captura | 250 a 500 | Cambia unas pocas veces por minuto: una quinta parte de los mensajes, o menos |

## Cosas ambientales: de nadie

Lo que solo depende de la hora no necesita comité: el día y la noche, el tiempo, la ruta de una patrulla, los precios de un mercado. `world.ambient` lo calcula en cada pantalla a partir de la hora del hub, igual en todas, sin mensajes.

```ts
type Weather = { sky: 'clear' | 'rain'; wind: number };
const weather: WorldAmbient<Weather> = world.ambient('weather', {
  tickMs: 60_000, // un estado nuevo cada minuto
  at: (minute, ctx) => ({ sky: Math.floor(minute / 30) % 2 ? 'rain' : 'clear', wind: Math.round(ctx.random() * 40) }),
});
weather.onState((w) => drawSky(w));
```

`at(tick, ctx)` recibe el tick (el 0 es el 0 del reloj del hub) y números aleatorios iguales en todas las pantallas para el mismo tick. Lo que cambian los jugadores (una puerta que abren, un recurso que recogen) es en cambio una cosa compartida; su calendario (un boss cada dos horas) es un `EventCalendar` con el mismo reloj.

## Cuando la siguen cientos

Los tipos son los mismos tres; lo que cambia es **cómo llega la cosa a todos**. Hasta unas decenas de personas, no haces nada. Con cientos, nadie podría enviársela a cada una, así que cada persona la pasa a unas pocas. Se pide de una de estas formas:

| De quién es | La siguen unas decenas | La siguen cientos |
|---|---|---|
| De una persona | `own`, `presence` | `world.topic`: esa persona publica y los demás lo van pasando. Las diapositivas de una charla, una retransmisión |
| De todos | `shared`, `turns` | Lo mismo, con `crowd: true`. Un jefe de mundo, una votación en un concierto |
| De nadie | `world.ambient` | Lo mismo: no envía nada |

- **Si se va quien la lleva**, un `topic` se para, porque es de esa persona; una cosa compartida sigue con otra.
- **Quienes la siguen pueden responder**: lo que cada uno envía con `add` (aplausos, golpes) vuelve arriba y cuenta una vez.

El código está en [El mundo abierto](/es/guide/open-world#lo-que-una-persona-envia-a-cientos-una-charla-una-retransmision); cómo se va pasando, en [Comités y árboles](/es/guide/committees#multitudes-dos-arboles).

## Lo que pasa y se acaba: mensajes

Un mensaje se dice una vez y nadie lo guarda: quien llega después no lo recibe. Si alguien que llega tarde también tiene que verlo, es una cosa.

### Avisar de algo: `world.send`

Un sonido, «estoy listo», una reacción que dura un segundo. Va a los jugadores de la sala o, en el mundo abierto, a quienes te ven; con un segundo argumento, solo a uno de ellos. A ti no te vuelve.

```ts
world.send({ kind: 'wave' }); // a todos los de aquí
world.send({ kind: 'wave' }, friend); // a uno
world.on('message', (from, msg) => {
  const m = msg as { kind?: unknown };
  if (m?.kind === 'wave') showWave(from); // `msg` lo escribió el dispositivo de otro jugador: míralo antes de usarlo
});
```

Para una conversación usa [`Chat`](/es/guide/chat), que ya frena a quien envía demasiado y acepta tu filtro de palabras.

### Hacerle algo a la cosa de otro: `world.affect`

Un disparo, una curación, un empujón. Tú no cambias la cosa del otro: lo pides, y el dispositivo de su dueño lo aplica con las reglas que escribiste en `affect`. Después todos ven el resultado.

```ts
const fighter = own<{ hp: number }, null>({
  idle: null,
  spawn: () => ({ hp: 100 }),
  step: (f) => f,
  affect: (f, action) => (action.name === 'heal' ? { hp: Math.min(100, f.hp + 10) } : f), // en el dispositivo de su dueño
});
world.affect(friend, 'heal', null); // en el tuyo
```

`world.affectArea` hace lo mismo a todo lo que hay dentro de un radio, como una explosión. Para que un disparo sea justo, mira [Disparos justos para los dos](/es/guide/open-world#disparos-justos-para-los-dos). A una cosa **compartida** se le hace algo con [`act`, `attempt` o `add`](#que-le-hacen-los-jugadores).

## El mapa completo

Las cosas son lo que hay **ahora**. El resto de lo que una app mueve o guarda cabe en otros tres sitios:

| | Qué | Pieza |
|---|---|---|
| **Lo que hay ahora** (cosas) | De una persona | `own`, `presence`, `topic` |
| | De todos | `shared`, `turns` |
| | De nadie | `world.ambient` |
| **Lo que pasa** (mensajes) | Un aviso a los presentes, o a uno | [`world.send`](#avisar-de-algo-world-send) |
| | Algo que se le hace a la cosa de otro: un disparo, una curación | [`world.affect`](#hacerle-algo-a-la-cosa-de-otro-world-affect) |
| | Texto y voz entre personas | [Chat](/es/guide/chat), [voz](/es/guide/voice) |
| **Lo que dura** (lo guarda el hub) | Una partida guardada | [`save`](/es/guide/accounts) |
| | Objetos, monedas | [Economía](/es/guide/economy) |
| | Clasificaciones | [Clasificaciones](/es/guide/economy#clasificaciones) |
| | Una casa, un mundo de bloques | [Guardar y compartir un espacio](/es/guide/shared-world) |
| | Noticias, eventos y ajustes de tu equipo | [`world.published`](/es/guide/operations) |
| **Una partida entera a la vez** | Cada pantalla la ejecuta toda: lucha, estrategia | [`Netplay`, `lockstep`](/es/guide/netplay), en lugar de cosas |

## Pruébalo

Dos personas van a por el mismo cofre a la vez:

<Demo src="/demos/concepts/loot.html" title="Dos van a por un cofre" code="examples/concepts/loot/main.ts" />

## Si algo falla, y qué sigue

- `state.boss.hp is NaN`, o la consola dice que un estado no se puede cambiar: [Determinismo y azar](/es/guide/determinism).
- Sigue con [Comités y árboles](/es/guide/committees), o ve directo a [construir](/es/guide/rooms).
