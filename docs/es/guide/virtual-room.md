---
description: "Tu primera experiencia online con Mesh2Play: una sala virtual con avatares, diapositivas que ven todos, aplausos y una cuenta atrás."
---
# Tu primera experiencia online

**Tendrás** una sala virtual: la gente se mueve por ella con su avatar, alguien presenta diapositivas que ven todos, el público aplaude y una cuenta atrás dice cuándo empieza. Si a quien presenta se le cierra la página, la diapositiva se queda y puede seguir otra persona. Las pruebas siguen esta página al pie de la letra, en dos navegadores.

<Drawing name="things" />

## La carpeta

La misma que en [tu primer juego](/es/guide/quick-start#_1-instalar): instala y deja `hub.ts` en marcha. Después, esta página y un `main.ts` nuevo:

```html
<!-- index.html -->
<!doctype html>
<meta charset="utf-8">
<title>La charla</title>
<h1></h1>
<p>
  <button id="present">Presentar</button> <button id="next">Siguiente diapositiva</button>
  <button id="clap">👏</button> <button id="hand">✋</button> <output></output>
</p>
<canvas width="600" height="300" style="border: 1px solid"></canvas>
<script type="module" src="/main.ts"></script>
```

## Las cuatro cosas de la sala

```ts
// main.ts
import { joinWorld, own, presence, shared, type Action } from 'mesh2play';

// El avatar de cada persona: es suyo y se mueve al momento.
type Avatar = { x: number; y: number };
const avatar = own<Avatar, { dx: number; dy: number }>({
  idle: { dx: 0, dy: 0 },
  spawn: () => ({ x: 0, y: 0 }),
  step: (a, i) => ({ x: a.x + i.dx, y: a.y + i.dy }),
});

// Quién levanta la mano: también es de cada cual, y sin reglas.
const hand = presence<{ up: boolean }>({ rate: 2 });

// El escenario es de todos: quién presenta, qué diapositiva y cuántos aplausos.
type Stage = { presenter: string | null; slide: number; claps: number };
type Ask = { do: 'present' | 'next' | 'back' | 'leave' | 'clap'; after?: string };
const stage = shared<Stage, Ask>({
  importance: 'high', // lo llevan tres, si los hay
  spawn: () => ({ presenter: null, slide: 0, claps: 0 }),
  step: (s, asks: readonly Action<Ask>[], _near, ctx) => {
    for (const a of asks) {
      const mine = s.presenter === a.by;
      if (a.data.do === 'clap') s = { ...s, claps: s.claps + 1 };
      else if (a.data.do === 'present' && (!s.presenter || s.presenter === a.data.after)) s = { ...s, presenter: a.by };
      else if (a.data.do === 'leave' && mine) s = { ...s, presenter: null };
      else if (a.data.do === 'next' && mine) s = { ...s, slide: s.slide + 1 };
      else if (a.data.do === 'back' && mine && s.slide > 0) s = { ...s, slide: s.slide - 1 };
      else ctx.refuse(a); // presenta otra persona
    }
    return s;
  },
});
```

## Entrar

```ts
// main.ts, sigue
const invited = location.hash.slice(1);
const world = await joinWorld({
  hub: 'http://localhost:8080',
  app: { id: 'talks', version: '1' },
  things: { avatar, hand, stage },
  room: invited ? { join: invited } : { create: { type: 'party', visibility: 'private' } },
});
location.hash = world.room!.code;
const $ = <T extends HTMLElement>(what: string) => document.querySelector<T>(what)!;

const onStage = world.shared<Stage, Ask>('stage');
$('#present').onclick = async () => {
  const last = onStage.state.presenter;
  const gone = last !== null && last !== world.me && !world.players.includes(last); // se le cerró la página
  if ((await onStage.attempt('ask', { do: 'present', ...(gone ? { after: last } : {}) }).outcome) === 'conflict') alert('Hay alguien presentando');
};
$('#next').onclick = () => onStage.act('ask', { do: 'next' });
$('#clap').onclick = () => onStage.act('ask', { do: 'clap' });
$('#hand').onclick = () => world.presence<{ up: boolean }>('hand').set({ up: true });
onStage.onState((s) => ($('h1').textContent = `Diapositiva ${s.slide + 1} · 👏 ${s.claps}`));

// La cuenta atrás no es de nadie: sale del reloj que comparten.
const countdown = world.ambient('countdown', { tickMs: 1000, at: (second) => ({ left: 60 - (second % 60) }) });
countdown.onState((c) => ($('output').textContent = `${c.left} s`));

const ways: Record<string, { dx: number; dy: number }> = {
  ArrowLeft: { dx: -5, dy: 0 }, ArrowRight: { dx: 5, dy: 0 }, ArrowUp: { dx: 0, dy: -5 }, ArrowDown: { dx: 0, dy: 5 },
};
onkeydown = (e) => { if (ways[e.key]) world.move(ways[e.key]!); };
onkeyup = () => world.move({ dx: 0, dy: 0 });

const canvas = $<HTMLCanvasElement>('canvas'), pen = canvas.getContext('2d')!;
requestAnimationFrame(function draw() {
  pen.clearRect(0, 0, canvas.width, canvas.height);
  const hands = world.presence<{ up: boolean }>('hand').others;
  for (const a of world.view<Avatar>('avatar').values()) {
    pen.fillStyle = a.owner === world.me ? 'royalblue' : 'tomato';
    pen.fillRect(a.state.x, a.state.y, 20, 20);
    if (hands.get(a.owner)?.up) pen.fillText('✋', a.state.x + 4, a.state.y + 36);
  }
  requestAnimationFrame(draw);
});
```

Arranca la página con `npx vite`, abre `http://localhost:5173` y copia su dirección entera en una ventana privada: es la segunda persona. Cierra la ventana de quien presenta y pulsa *Presentar* en la otra: sigue en la misma diapositiva.

Para más gente, dale a tu hub un tipo de sala más grande: `roomTypes: { hall: { max: 100, visibility: ['public', 'private'] } }`. Con más de 16 personas cada una se enlaza solo con algunas de las demás: dale `position` al avatar y `sight` a `joinWorld` ([partidas grandes](/es/guide/big-matches)).

## Oírse

[La voz según la distancia](/es/guide/voice) va bien con esto: cuanto más cerca está el avatar de alguien, más alto se le oye. Muévete con las flechas:

<Demo src="/demos/concepts/voice.html" title="Voz según la distancia" code="examples/concepts/voice/main.ts" />

## Si algo falla, y qué sigue

- Alguien le quita el escenario a quien sigue presentando: `after` es la palabra de quien lo pide. En una charla entre desconocidos, deja que solo lo pase el anfitrión.
- No se ven entre sí: [Cuando algo falla](/es/guide/troubleshooting).
- Sigue con [salas e invitaciones](/es/guide/rooms), [chat](/es/guide/chat) y [lo que perdura](/es/guide/shared-world).
