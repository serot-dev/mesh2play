# @mesh2play/client

Utilidades de cliente que no dependen de un motor gráfico: úsalas con Phaser, PixiJS, Three.js, Canvas 2D o WebGL.

```bash
npm i @mesh2play/client
```

## Proyección isométrica

```ts
const iso = new IsoProjection(64, 32);       // rombo de 64x32 px
const { sx, sy } = iso.toScreen(x, y);       // centro de la casilla
const tile = iso.toTile(ratonX - camX, ratonY - camY);
sprite.zIndex = iso.depth(x, y, capa);       // orden de dibujado
```

## Controles

```ts
const stick = new VirtualJoystick(document.getElementById('zona-izquierda')!, { radius: 60, runThreshold: 0.75 });
const keys = new KeyboardDirection();        // WASD/flechas + Mayús para correr

const enviar = ({ dir, run }: DirectionState) => net.send({ t: 'input', dir: screenDirToIsoDir(dir), run });
stick.onChange(enviar);
keys.onChange(enviar);
```

- Solo se avisa cuando algo cambia, así que la red nunca se inunda.
- `screenDirToIsoDir` convierte «arriba en pantalla» en «noroeste del mapa».
- El teclado se ignora mientras se escribe en el chat.
- El joystick usa *pointer events* (dedo y ratón por igual). Personalízalo con la clase CSS `m2p-joystick`.

## Acciones: teclado, mando y táctil

En un juego que se envía como entradas (rollback, `Netplay`), nombra las acciones una vez y léelas como una máscara de bits por tick, use el jugador lo que use:

```ts
const input = new ActionInput(['left', 'right', 'jump', 'item'] as const, {
  bindings: {
    keys: { left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], jump: ['Space', 'ArrowUp'], item: ['KeyE'] },
    pad: { left: ['a0-', 'b14'], right: ['a0+', 'b15'], jump: ['b0'], item: ['b2'] },
  },
  storageKey: 'mi-juego.controles',
});
input.touch(document.getElementById('boton-saltar')!, 'jump'); // botones en pantalla para móviles
play.tick(input.read());                                        // bit 0 = left, bit 1 = right, bit 2 = jump…
```

- Las **teclas** son `KeyboardEvent.code` (la misma tecla física en cualquier distribución). Los controles del **mando** usan la disposición estándar del navegador: `'b0'` es el botón 0 y `'a0-'` / `'a0+'` el stick izquierdo a la izquierda / a la derecha. No hace falta ninguna librería: el navegador encuentra los mandos emparejados por Bluetooth o conectados por USB, pero solo los muestra a la página después de pulsar un botón en uno (una norma de privacidad), así que pide al jugador que pulse un botón. `padConnected` dice cuándo hay uno; `pad: 1` lee solo el segundo mando (dos jugadores en una pantalla).
- **Cambiar los controles:** `capture('keys' | 'pad')` espera la siguiente tecla o control del mando (Escape cancela) y `bind(action, device, codes)` la guarda; una tecla que pasa a una acción deja las demás. `bindings` y `label(code)` sirven para una pantalla de controles; `reset()` vuelve a los de por defecto.
- El teclado se ignora mientras se escribe en un campo de texto, Intro y Espacio sobre un botón con el foco pulsan ese botón (un menú sobre el juego), una tecla asignada no desplaza la página y todo lo pulsado se suelta cuando la ventana pierde el foco. Cada dedo en pantalla se sigue por separado, así que levantar uno nunca suelta otro.
- `press(action, source)` / `release(action, source)` mantienen una acción desde tu propio código.

## Interpolación

```ts
const buf = new InterpolationBuffer(100, { extrapolateMs: 150 }); // dibuja 100 ms en el pasado
buf.push(performance.now(), e.x, e.y);        // al recibir datos
const p = buf.sample(performance.now());      // en cada frame
buf.reset(t, x, y);                           // teletransporte
```

`extrapolateMs`: si la siguiente posición llega tarde o se pierde, sigue moviéndolo a su última velocidad hasta ese tiempo en vez de congelarlo (por defecto 0). Que sea corto (100–250 ms). Mira [Ocultar la latencia](/es/guide/latency#interpolacion-de-entidades-mostrar-a-los-demas-jugadores).

## Idiomas

```ts
const i18n = await createI18n({
  resources: { en: { translation: en }, es: { translation: es }, pt: { translation: pt } },
  fallback: 'en',
});
i18n.t('loot.picked', { item: i18n.t('item.bronze_sword') });
await setLanguage(i18n, 'pt');               // se recuerda en localStorage
translateDom(i18n);                           // <button data-i18n="menu.play"></button>
```

`translateDom` también rellena `aria-label`, `title`, `alt` y `placeholder` desde `data-i18n-aria-label`, `data-i18n-title`, `data-i18n-alt` y `data-i18n-placeholder` (`<button data-i18n-aria-label="menu.close">✕</button>`), para que un lector de pantalla hable el idioma del jugador. `createI18n` pone `<html lang>` y `<html dir>`: las páginas en árabe, hebreo, persa y urdu se maquetan de derecha a izquierda (usa propiedades lógicas de CSS, `margin-inline-start`, para que tu maquetación lo siga). El joystick queda oculto para los lectores de pantalla; para jugar con teclado está `KeyboardDirection`.

Buena práctica: el servidor envía **claves** (`{ t: 'sys', key: 'loot.picked', p: { item: 'bronze_sword' } }`) y el cliente las traduce. Añadir un idioma es un archivo JSON.

[Referencia completa (inglés) →](/api/)

Para 3D, `InterpolationBuffer.push(t, x, y, z)` y `sample()` llevan la altura, y `lerpAngle(a, b, k)` gira por el camino corto. Mira [Juegos 3D](/es/guide/3d).

## Otras utilidades

| Export | Para qué sirve |
|---|---|
| `detectLanguage(supported)` | El mejor idioma soportado según las preferencias del navegador. |
| `keysToDir(pressed)` / `vectorToDir(dx, dy, deadzone?)` | Dirección de pantalla 0–7 a partir de teclas pulsadas o de un vector de stick (`-1` = ninguna). |
