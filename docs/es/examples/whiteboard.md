---
description: "Una pizarra compartida en TypeScript donde varias personas dibujan a la vez con latencias distintas y acaban con el mismo dibujo."
---
# Pizarra colaborativa (no es un juego)

Mesh2Play no es solo para juegos. `examples/whiteboard/run.ts` es una pizarra compartida por varios usuarios con latencias distintas:

## Pruébalo en tu navegador

Pulsa **Ejecutar**: es el mismo código que `examples/whiteboard`, empaquetado para el navegador. No se instala nada.

<Demo src="/demos/whiteboard.html" code="examples/whiteboard/run.ts" title="Pizarra colaborativa" :height="480" />

- Los usuarios envían **operaciones** (`stroke`, `erase`); el `InputRelay` las ordena en frames confirmados.
- Cada cliente aplica los mismos frames con un único **reductor determinista**, así que todas las pizarras acaban idénticas.
- Cada usuario ve sus trazos al instante (vista previa optimista) y los quita de la vista previa al confirmarse.
- Las reglas se aplican igual en todas partes; aquí, cada usuario solo puede borrar sus propios trazos.
- Quien llega tarde solo recibe un snapshot.

```ts
function applyFrame(board: Board, frame: ConfirmedFrame<Op[]>) {
  for (const user of Object.keys(frame.inputs).sort()) {
    for (const op of frame.inputs[user]!) {
      if (op.kind === 'stroke' && op.points.length <= 500) board.strokes.push({ by: user, ...op });
      if (op.kind === 'erase' && board.strokes[op.index]?.by === user) board.strokes.splice(op.index, 1);
    }
  }
}
```

Resultado:

```
ana: 44 strokes · board hash 74bca8fd
ben: 44 strokes · board hash 74bca8fd
chloe: 44 strokes · board hash 74bca8fd
late joiner hash 74bca8fd
All boards identical: true
```

El mismo patrón sirve para editores compartidos, tableros kanban, encuestas en directo, formularios multijugador o herramientas de clase. Para las cuentas, las conexiones entre las personas y lo que se guarda, usa [`joinWorld`](/es/packages/mesh2play): la pizarra puede ser una [cosa compartida](/es/guide/things#cosas-compartidas-de-todos).

## Ejecútalo en tu ordenador

Con Node 20 o posterior, en una copia del repositorio:

```bash
npm ci && npm run build   # una vez
npx tsx examples/whiteboard/run.ts
```
