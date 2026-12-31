---
description: "Tu primera app colaborativa con Mesh2Play: el tablero de tareas de un equipo, con los cursores de todos y una votación."
---
# Tu primera app colaborativa

Mesh2Play no es solo para juegos. Aquí un equipo comparte un tablero de tareas: añaden tarjetas, las mueven, ven los cursores de los demás y votan. Nadie espera a nadie, a dos personas que mueven la misma tarjeta a la vez se les avisa, y el tablero sigue si quien lo lleva cierra la página. Las pruebas siguen esta página al pie de la letra, en dos navegadores.

<Drawing name="things" />

El tablero y la votación son **compartidos**; cada cursor es **de su dueño**. En [Tipos de cosas](/es/guide/things) está el porqué.

## La carpeta

La misma que en [tu primer juego](/es/guide/quick-start#_1-instalar): instala y deja `hub.ts` en marcha. Después, esta página y un `main.ts` nuevo:

```html
<!-- index.html -->
<!doctype html>
<meta charset="utf-8">
<title>Nuestro tablero</title>
<form><input placeholder="Una tarea nueva"> <button>Añadir</button></form>
<ul></ul>
<p id="vote"><b></b> <button value="yes">Sí</button> <button value="no">No</button> <output></output></p>
<script type="module" src="/main.ts"></script>
```

## El tablero

Lo que es de todos es una [cosa compartida](/es/guide/things#cosas-compartidas-de-todos): tú dices qué hace cada cambio, y los navegadores de la gente la llevan entre todos.

```ts
// main.ts
import { joinWorld, presence, shared, turns } from 'mesh2play';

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

Un cambio dice dónde estaba la tarjeta (`from`). Si alguien la movió mientras tanto, se rechaza, y quien lo hizo oye `conflict` en lugar de deshacer sin decir nada lo que hizo el otro.

## La votación

De una en una, cada persona una vez, medio minuto: eso es [`turns`](/es/guide/turns).

```ts
// main.ts, sigue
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
// main.ts, sigue
const invited = location.hash.slice(1);
const world = await joinWorld({
  hub: 'http://localhost:8080',
  app: { id: 'board', version: '1' },
  things: { board, ballot, cursor: presence<{ x: number; y: number }>({ rate: 20 }) },
  room: invited ? { join: invited } : { create: { type: 'party', visibility: 'private' } },
});
location.hash = world.room!.code;
const $ = <T extends HTMLElement>(what: string) => document.querySelector<T>(what)!;

// Las tarjetas: un clic pasa una a la columna siguiente.
const NEXT = { todo: 'doing', doing: 'done', done: 'todo' } as const;
const tasks = world.shared<Board, Change>('board');
$('form').onsubmit = (e) => {
  e.preventDefault();
  tasks.act('change', { add: crypto.randomUUID(), text: $<HTMLInputElement>('input').value });
};
tasks.onState((b) => $('ul').replaceChildren(...Object.entries<Card>(b.cards).map(([id, card]) => {
  const li = document.createElement('li');
  li.textContent = `${card.text}: ${card.in}`; // textContent, nunca innerHTML: lo ha escrito otra persona
  li.onclick = async () => {
    const { outcome } = tasks.attempt('change', { move: id, from: card.in, to: NEXT[card.in] });
    if ((await outcome) === 'conflict') alert('Alguien la movió antes');
  };
  return li;
})));

// La votación: pregunta quien llega primero.
const vote = world.turns<Ballot, Vote>('ballot');
vote.onState((b) => {
  $('#vote b').textContent = b.asks ?? '';
  $('#vote output').textContent = `${b.yes.length} / ${b.no.length}`;
});
vote.play({ ask: '¿Publicamos el viernes?' });
for (const say of ['yes', 'no'] as const) $(`button[value=${say}]`).onclick = () => vote.play({ say });

// Los cursores de todos.
const cursors = world.presence<{ x: number; y: number }>('cursor');
onmousemove = (e) => cursors.set({ x: e.clientX, y: e.clientY });
const marks = new Map<string, HTMLElement>();
requestAnimationFrame(function draw() {
  for (const [who, at] of cursors.others) {
    const mark = marks.get(who) ?? document.body.appendChild(Object.assign(document.createElement('i'), { textContent: '●' }));
    marks.set(who, mark);
    Object.assign(mark.style, { position: 'fixed', pointerEvents: 'none', left: `${at.x}px`, top: `${at.y}px` });
  }
  for (const [who, mark] of marks) if (!cursors.others.has(who)) { mark.remove(); marks.delete(who); }
  requestAnimationFrame(draw);
});
```

Arranca la página con `npx vite`, abre `http://localhost:5173` y copia su dirección entera en una ventana privada: es la segunda persona. Para un equipo de verdad, `identity: 'account'` en `joinWorld` deja entrar solo a quien [tiene cuenta](/es/guide/accounts).

## Guardarlo

Las cosas de una sala viven mientras haya alguien en ella. Su dueño guarda el tablero en el hub, en un espacio que solo puede escribir él ([quién puede escribir](/es/guide/shared-world#quien-puede-escribir)), y lo abre con lo guardado:

```ts
const space = `player:${world.account}`;
const kept = await world.hub.sharedGet(space, 'board');              // { version, data }
await world.hub.sharedPut(space, 'board', kept.version, tasks.state); // con cada cambio, una vez por segundo como mucho
```

Un texto que escriben varias personas a la vez necesita otro tipo de cosa, que junte lo que escribió cada una, también sin conexión: `doc`, para la 0.6. Hasta entonces, que edite cada tarjeta una persona a la vez (`lead` la pasa de una a otra), o enchufa una librería hecha para eso sobre [`world.topic`](/es/guide/open-world#lo-que-una-persona-envia-a-cientos-una-charla-una-retransmision) con `ordered`.

## Pruébalo

Una pizarra que comparten dos personas, hecha con las mismas piezas:

<Demo src="/demos/whiteboard.html" title="Pizarra colaborativa" code="examples/whiteboard/run.ts" />

## Si algo falla, y qué sigue

- Alguien mueve una tarjeta y vuelve a su sitio: otra persona la movió antes (`conflict`). Es lo que debe pasar; avísale.
- No se ven entre sí: [Cuando algo falla](/es/guide/troubleshooting).
- Sigue con [decidir por turnos](/es/guide/turns), [voz](/es/guide/voice) y [cuentas](/es/guide/accounts).
