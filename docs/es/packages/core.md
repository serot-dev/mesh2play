# @mesh2play/core

Piezas deterministas que usan todos los demás paquetes. Sin dependencias.

```bash
npm i @mesh2play/core
```

`VERSION` es la versión a la que pertenecen estos paquetes (`'0.3.0'`); el SDK también la exporta, y el hub PHP la tiene como `App::VERSION`. Muéstrala en una pantalla de ajustes o envíala con un informe de error.

```ts
import { VERSION } from '@mesh2play/core';
console.log(`Mesh2Play ${VERSION}`);
```

## Rng: azar con semilla

```ts
import { Rng, seedFrom } from '@mesh2play/core';

const rng = new Rng(1234);
rng.int(1, 6);            // entero en [1, 6], sin sesgo
rng.chance(2500);         // 25 % (puntos básicos)
rng.pick(['a', 'b']);     // elemento al azar
rng.shuffle(lista);       // copia barajada
const hijo = rng.fork('monstruo', 42);   // flujo independiente

const estado = rng.getState();           // guardar
const copia = Rng.fromState(estado);     // restaurar
```

| Método | Devuelve |
|---|---|
| `next()` | entero sin signo de 32 bits |
| `int(min, max)` | entero uniforme, ambos extremos incluidos |
| `chance(bp)` | `true` con probabilidad `bp/10000` |
| `float()` | número en [0,1); evítalo en reglas |
| `fork(...label)` | generador hijo; el padre no avanza |

`seedFrom(...partes)` mezcla números y textos en una semilla de 32 bits. El tipo y el orden importan.

## Matemáticas enteras

```ts
import { BP, applyBp, clamp, floorDiv, isqrt, ipow, lerpBp } from '@mesh2play/core';
applyBp(200, 1500);   // 30 (15 % de 200)
isqrt(99);            // 9
lerpBp(0, 100, 2500); // 25
```

## FixedLoop: bucle de paso fijo

```ts
import { FixedLoop, runLoop } from '@mesh2play/core';

const loop = new FixedLoop((tick) => world.step(), { tickRate: 20, maxCatchUp: 10 });
const stop = runLoop(loop);                     // servidor (setTimeout)
runLoop(loop, requestAnimationFrame);           // navegador
loop.alpha;                                     // 0..1 hacia el siguiente tick (interpolar)
```

`advance(ms)` también se puede llamar a mano, útil en tests.

## EventBus

```ts
type Eventos = { muerte: { victima: number; asesino: number } };
const bus = new EventBus<Eventos>();
const off = bus.on('muerte', (e) => log(e.asesino));
bus.once('muerte', ...);
bus.emit('muerte', { victima: 2, asesino: 1 });
off();
```

## Hash de estado

```ts
import { canonicalJson, hashState } from '@mesh2play/core';
canonicalJson({ b: 1, a: 2 }); // '{"a":2,"b":1}' (claves ordenadas)
hashState(world.snapshot());   // huella FNV-1a de 32 bits
```

Para huellas criptográficas usa `hashValue` de [`@mesh2play/trust`](/es/packages/trust).

## Otras utilidades

| Export | Para qué sirve |
|---|---|
| `assertInt(v, name?)` | Lanza un error si un valor no es un entero seguro; útil en depuración para cazar decimales en la simulación. |
| `fnv1a(text)` | Hash rápido de 32 bits de un texto (no criptográfico): reparto en cubos, claves de caché. |
| `VERSION` | Versión de la librería, por ejemplo para mostrarla en un panel de depuración. |

[Referencia completa (inglés) →](/api/)
