---
description: "Lo que va por turnos o de jugada en jugada: ajedrez, cartas, preguntas, una votación, una ronda de palabra. Reglas comprobadas en cada pantalla, tu jugada al momento y tiempo por turno."
---
# Por turnos

Ajedrez, cartas, un concurso, una votación, a quién le toca hablar en una reunión: hay cosas que cambian jugada a jugada, cada una sobre lo que dejó la anterior. `turns` es una [cosa compartida](/es/guide/things#cosas-compartidas-de-todos) hecha para eso. Tú escribes las reglas; la llevan las pantallas de los jugadores, sin ningún servidor tuyo de por medio.

```ts
import { joinWorld, turns } from 'mesh2play';

type Table = { seats: string[]; pile: number[]; next: number };
type Play = { sit: true } | { card: number };

const table = turns<Table, Play>({
  start: () => ({ seats: [], pile: [], next: 0 }),
  // A quién le toca: un jugador, varios, cualquiera o nadie (null: se acabó).
  turn: (t) => (t.seats.length < 2 ? 'anyone' : t.pile.length < 10 ? t.seats[t.next]! : null),
  // Si este jugador puede hacer esta jugada.
  valid: (t, m, by) => ('sit' in m ? !t.seats.includes(by) : t.seats.length === 2 && Number.isInteger(m.card)),
  // Cómo queda la mesa.
  apply: (t, m, by) => ('sit' in m ? { ...t, seats: [...t.seats, by] } : { ...t, pile: [...t.pile, m.card], next: 1 - t.next }),
  // Medio minuto cada uno; después, pasa el turno.
  time: { ms: 30_000, out: (t) => ({ ...t, next: 1 - t.next }) },
});

const world = await joinWorld({ hub: 'https://my-hub.example', app: { id: 'cards', version: '1' }, things: { table }, room: { create: { type: 'party' } } });
const game = world.turns<Table, Play>('table');

game.play({ sit: true });
game.onState(() => draw(game.state, game.mine, game.left));
game.onMove(({ by, move }) => animate(by, move));
const { outcome } = game.play({ card: 7 }); // ya se ve en esta pantalla
if ((await outcome) !== 'confirmed') toast('Alguien jugó antes');
```

<Drawing name="turns" />

## Qué pasa con una jugada

1. **Se ve al momento en la pantalla de quien la hace.** Si ya ahí las reglas no la aceptan, no se envía: `outcome` es `conflict`. `game.may(move)` lo pregunta sin jugar, para iluminar lo que se puede hacer.
2. **Corre en las demás en un tick** (100 ms, `tickMs`) más lo que tarde en llegar. El comité corre las jugadas de una en una, en el orden en que se hicieron, cada una comprobada con `turn` y `valid` sobre la mesa que dejó la anterior.
3. **`outcome` dice cómo fue:** `confirmed`, `conflict` (las reglas la rechazaron, o otro jugador jugó antes) o `undone` (nunca llegó). Si no se confirma, deja de verse.

Un segundo clic, o una respuesta a la pregunta anterior, se rechaza sola: una jugada solo vale para el turno en que se hizo.

Si se va quien lidera la mesa, otro jugador sigue desde la última jugada, y ninguna se pierde ni corre dos veces. Quien llega a la mitad recibe la mesa como está.

## El tiempo

`time.ms` es lo que dura un turno, y `time.out` lo que pasa si nadie jugó: el turno pasa, se juega una carta por él, pierde. Un jugador que cerró la página no para a nadie.

- **Cada jugada pone el reloj a cero.** Cuando eligen varios a la vez (un concurso), el tiempo es de la pregunta: empieza cuando le toca a alguien a quien no le tocaba.
- **Una jugada en el último momento cuenta:** se espera medio segundo más a las que están en camino. `game.left` es lo que hay que enseñar: 0 cuando se acabó.
- **Un reloj de ajedrez:** `ms` puede salir de la mesa, y a `apply` se le dice cuánto duró el turno (`ctx.spent`): `ms: (t) => t.bank[t.next]`. De ahí salen también los puntos por contestar pronto.

## No solo juegos

Lo mismo, para una decisión que toma un equipo: todos votan a la vez, y cada voto cuenta una vez.

```ts
type Ballot = { who: string[]; yes: number; no: number };

const ballot = turns<Ballot, { in: true } | { vote: 'yes' | 'no' } >({
  start: () => ({ who: [], yes: 0, no: 0 }),
  turn: () => 'anyone',
  valid: (b, m, by) => ('in' in m ? !b.who.includes(by) : b.who.includes(by) && ['yes', 'no'].includes(m.vote)),
  apply: (b, m, by) => ('in' in m ? { ...b, who: [...b.who, by] } : { ...b, who: b.who.filter((p) => p !== by), [m.vote]: b[m.vote] + 1 }),
});
```

## Conviene saber

- **Las reglas corren en cada pantalla** y tienen que dar lo mismo en todas: nada de fuera (`Math.random`, la fecha), como en cualquier `step` ([Determinismo y azar](/es/guide/determinism)). `apply` da un estado nuevo; el que recibe está congelado.
- **Comprueba la jugada en `valid`,** también su forma: un tramposo puede enviar cualquier cosa. Una jugada con la que fallan las reglas se rechaza, y las demás siguen.
- **Dados:** `ctx.random()` en `apply` da lo mismo en todas las pantallas, y lo que un jugador ve al momento es lo que sale. Con un cliente modificado puede calcular su próximo número justo antes de jugar (nadie sabe más allá). Si eso importa, usa [azar que nadie puede saber](/es/guide/determinism).
- **Cartas ocultas:** la mesa la ven todos los que juegan. Lleva la mano en una [cosa propia](/es/guide/things#cosas-propias-un-dueno) con `visibleTo`, y pon en la mesa solo lo que se juega.
- **Se mantiene mientras haya alguien.** En el mundo abierto, `sleep` la guarda en el hub cuando se van todos. Las partidas de varios días, con una jugada de vez en cuando, son para la 0.6.
- **Vale todo lo de una cosa compartida:** `gives` (lo que gana quien gana), `importance`, `fair` (quién pulsó antes), `crowd` (miles mirando). `game.thing` es la cosa de debajo: su líder, sus miembros, si es `provisional`.

## Pruébalo

La votación del [tablero de tareas](/es/guide/board) es un `turns` entero. Ejecútalo: `npx tsx examples/board/run.ts`.

## Si algo falla, y qué sigue

- Todo contesta `conflict`: `turn` o `valid` dicen que no. Pruébalo con `game.may(move)`.
- Sigue con [salas y emparejamiento](/es/guide/rooms) y [lo que perdura](/es/guide/shared-world).
