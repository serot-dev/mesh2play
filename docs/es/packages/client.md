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
