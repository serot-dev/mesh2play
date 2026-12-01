# @mesh2play/client

Client utilities that do not depend on a rendering engine: use them with Phaser, PixiJS, Three.js, Canvas 2D or WebGL.

```bash
npm i @mesh2play/client
```

## Isometric projection

```ts
const iso = new IsoProjection(64, 32);       // 64x32 px diamond
const { sx, sy } = iso.toScreen(x, y);       // tile centre
const tile = iso.toTile(mouseX - camX, mouseY - camY);
sprite.zIndex = iso.depth(x, y, layer);      // draw order
```

## Controls

```ts
const stick = new VirtualJoystick(document.getElementById('left-zone')!, { radius: 60, runThreshold: 0.75 });
const keys = new KeyboardDirection();        // WASD/arrows + Shift to run

const send = ({ dir, run }: DirectionState) => net.send({ t: 'input', dir: screenDirToIsoDir(dir), run });
stick.onChange(send);
keys.onChange(send);
```

- Only changes are emitted, so the network is never flooded.
- `screenDirToIsoDir` turns "up on screen" into "north-west on the map".
- Keys are ignored while typing in the chat.
- The joystick uses pointer events (finger and mouse alike). Style it with the `m2p-joystick` CSS class.

## Interpolation

```ts
const buf = new InterpolationBuffer(100, { extrapolateMs: 150 }); // draw 100 ms in the past
buf.push(performance.now(), e.x, e.y);        // on network data
const p = buf.sample(performance.now());      // every frame
buf.reset(t, x, y);                           // teleport
```

`extrapolateMs`: if the next position is late or lost, keep moving at the last speed for up to that long instead of freezing (default 0). Keep it short (100–250 ms). See [Hiding latency](/guide/latency#entity-interpolation-showing-the-other-players).

## Languages

```ts
const i18n = await createI18n({
  resources: { en: { translation: en }, es: { translation: es }, pt: { translation: pt } },
  fallback: 'en',
});
i18n.t('loot.picked', { item: i18n.t('item.bronze_sword') });
await setLanguage(i18n, 'pt');               // remembered in localStorage
translateDom(i18n);                           // <button data-i18n="menu.play"></button>
```

`translateDom` also fills `aria-label`, `title`, `alt` and `placeholder` from `data-i18n-aria-label`, `data-i18n-title`, `data-i18n-alt` and `data-i18n-placeholder` (`<button data-i18n-aria-label="menu.close">✕</button>`), so a screen reader speaks the player's language. `createI18n` sets `<html lang>` and `<html dir>`: Arabic, Hebrew, Persian and Urdu pages are laid out right to left (use CSS logical properties, `margin-inline-start`, so your layout follows). The joystick is hidden from screen readers; keyboard play is `KeyboardDirection`.

Good practice: the server sends **keys** (`{ t: 'sys', key: 'loot.picked', p: { item: 'bronze_sword' } }`) and the client translates them. Adding a language is one JSON file.

[Full API →](/api/)

For 3D, `InterpolationBuffer.push(t, x, y, z)` and `sample()` carry the height, and `lerpAngle(a, b, k)` turns by the short way round. See [3D games](/guide/3d).

## Other helpers

| Export | What it is for |
|---|---|
| `detectLanguage(supported)` | Best supported language from the browser preferences. |
| `keysToDir(pressed)` / `vectorToDir(dx, dy, deadzone?)` | Screen direction 0–7 from pressed keys or from a stick vector (`-1` = none). |
