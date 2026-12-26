---
description: "Nada de juegos: el tablero de tareas de un equipo con una votación, compartido entre navegadores sin servidor de por medio. Cambios comprobados, conflictos avisados y guardado en el hub."
---
# Un tablero que comparte un equipo

Mesh2Play no es solo para juegos. Aquí un equipo comparte un tablero de tareas: añaden tarjetas, las mueven, ven los cursores de los demás y votan. Nadie espera a nadie, a dos personas que mueven la misma tarjeta a la vez se les avisa, y el tablero sigue si quien lo lleva cierra la página. Se ejecuta en CI como `examples/board/run.ts`.

## El tablero

Lo que es de todos es una [cosa compartida](/es/guide/how-it-works#_4-cosas-compartidas-un-comite): tú dices qué hace cada cambio, y los navegadores de la gente la llevan entre todos.

```ts
import { joinWorld, presence, shared, turns, type WorldShared } from 'mesh2play';

type Card = { text: string; in: 'todo' | 'doing' | 'done' };
type Board = { cards: Record<string, Card> };
type Change = { add: string; text: string } | { move: string; from: Card['in']; to: Card['in'] };

const board = shared<Board, Change>({
  importance: 'high', // la llevan tres, si están
  spawn: () => ({ cards: {} }),
  step: (b, changes, _near, ctx) => {
    for (const a of changes) {
      const c = a.data;
      if ('add' in c && !b.cards[c.add] && c.text.length <= 200) b = { cards: { ...b.cards, [c.add]: { text: c.text, in: 'todo' } } };
      else if ('move' in c && b.cards[c.move]?.in === c.from) b = { cards: { ...b.cards, [c.move]: { ...b.cards[c.move]!, in: c.to } } };
      else ctx.refuse(a); // alguien la movió antes
    }
    return b;
  },
});
```

Un cambio dice dónde estaba la tarjeta (`from`). Si alguien la movió mientras tanto, se rechaza, y quien lo hizo oye `conflict` en lugar de deshacer sin decir nada lo que hizo el otro:

```ts
const tasks: WorldShared<Board, Change> = world.shared('board');
const { outcome } = tasks.attempt('change', { move: 'c1', from: 'todo', to: 'doing' });
if ((await outcome) === 'conflict') toast('Alguien la movió antes');
tasks.onState((b) => render(b.cards));
```

## La votación

De una en una, cada persona una vez, medio minuto: eso es [`turns`](/es/guide/turns).

```ts
type Ballot = { asks: string | null; yes: string[]; no: string[]; closed: boolean };
type Vote = { ask: string } | { say: 'yes' | 'no' };

const ballot = turns<Ballot, Vote>({
  start: () => ({ asks: null, yes: [], no: [], closed: false }),
  turn: (b) => (b.closed ? null : 'anyone'),
  valid: (b, v, by) => ('ask' in v ? b.asks === null : b.asks !== null && ['yes', 'no'].includes(v.say) && ![...b.yes, ...b.no].includes(by)),
  apply: (b, v, by) => ('ask' in v ? { ...b, asks: v.ask } : { ...b, [v.say]: [...b[v.say], by] }),
  time: { ms: (b) => (b.asks === null ? undefined : 30_000), out: (b) => ({ ...b, closed: true }) },
});
```

## Todo junto

```ts
const world = await joinWorld({
  hub: 'https://my-hub.example',
  game: { id: 'board', version: '1' },
  things: { board, ballot, cursor: presence<{ x: number; y: number }>({ rate: 20 }) },
  room: { join: code },
  identity: 'account', // personas con cuenta, no invitados
});
onmousemove = (e) => world.presence<{ x: number; y: number }>('cursor').set({ x: e.clientX, y: e.clientY });
```

## Guardarlo

Las cosas de una sala viven mientras haya alguien en ella. Su dueño guarda el tablero en el hub, en un espacio que solo puede escribir él ([quién puede escribir](/es/recipes/shared-world#quien-puede-escribir)), y lo abre con lo guardado:

```ts
const space = `player:${world.account}`;
const kept = await world.hub.sharedGet(space, 'board');              // { version, data }
await world.hub.sharedPut(space, 'board', kept.version, tasks.state); // con cada cambio, una vez por segundo como mucho
```

Un texto que escriben varias personas a la vez necesita otro tipo de cosa, que junte lo que escribió cada una, también sin conexión: `doc`, para la 0.6. Hasta entonces, que edite cada tarjeta una persona a la vez (`lead` la pasa de una a otra), o enchufa una librería hecha para eso sobre [`world.topic`](/es/guide/open-world#algo-que-siguen-muchos-un-boss-un-marcador-un-documento) con `ordered`.
