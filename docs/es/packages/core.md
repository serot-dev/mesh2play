# @mesh2play/core

Piezas deterministas que usan todos los demás paquetes. Sin dependencias.

```bash
npm i @mesh2play/core
```

`VERSION` es la versión a la que pertenecen estos paquetes (`'0.5.0'`); `mesh2play` también la exporta, y el hub PHP la tiene como `App::VERSION`. Muéstrala en una pantalla de ajustes o envíala con un informe de error.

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

Para huellas criptográficas usa `hashValue` de [`@mesh2play/proof`](/es/packages/proof).

## Lo que varios dispositivos corren a la vez

`plain(valor)` da un valor como le llega a cualquier dispositivo (como tras pasar por JSON), congelado hasta el fondo, y falla diciendo dónde con lo que JSON no puede llevar (`NaN`, un `Map`, un objeto dentro de sí mismo). `dmath` tiene `sin`, `cos`, `tan`, `asin`, `acos`, `atan`, `atan2`, `exp`, `log`, `pow` e `hypot` con los mismos dígitos en todos los navegadores, cosa que `Math` no promete. Mira [Determinismo](/es/guide/determinism#los-mismos-digitos-en-todos-los-navegadores).

```ts
import { dmath, plain } from '@mesh2play/core';

const s = plain({ hp: 100, at: { x: 0, y: -0 }, target: undefined }); // { hp: 100, at: { x: 0, y: 0 } }, congelado
plain({ hp: 0 / 0 });                                                 // TypeError: state.hp is NaN
dmath.sin(0.5);                                                       // lo mismo en todos los dispositivos
```

## Elegir sin preguntar: rendezvous y dos opciones

Todos los aparatos obtienen la misma respuesta con la misma lista, sin preguntar a nadie. `rendezvous(key, candidates, k, id, weight?)` da los `k` mejores candidatos para una clave; quitar uno solo mueve lo que tenía, repartido entre los demás, y un candidato con el doble de `weight` recibe más o menos el doble de claves. `twoChoices(candidates, load, rng)` coge el menos cargado de dos sacados al azar, y así el más ocupado queda mucho menos ocupado que eligiendo uno al azar. `rendezvousScore(key, id)` es la puntuación de 32 bits que hay detrás (la usa `pickEdge` del hub).

```ts
import { Rng, rendezvous, twoChoices } from '@mesh2play/core';

const jugadores = [{ id: 'ana', cap: 3 }, { id: 'ben', cap: 1 }];
const [dueno] = rendezvous('boss-1', jugadores, 1, (p) => p.id, (p) => p.cap);
const reenvio = twoChoices(jugadores, (p) => carga(p.id), new Rng(42));
```

## HybridClock: quién lo hizo primero

Una lectura cercana al reloj de pared que aun así ordena los sucesos por causa, para que dos pantallas coincidan en cuál de dos acciones fue antes aunque sus relojes no coincidan. `now()` lo lee para un suceso propio, `receive(lectura)` recibe la de otro aparato y `HybridClock.compare(a, b)` ordena dos lecturas (el aparato desempata).

```ts
import { HybridClock } from '@mesh2play/core';

const reloj = new HybridClock(miId);
const cuando = reloj.now();          // se envía con una acción
reloj.receive(suya);                 // cuando llega una
HybridClock.compare(cuando, suya);   // < 0: la mía fue antes
```

## Bytes como texto

`toHex` y `fromHex`, `toBase64` y `fromBase64`, y `toBase64Url` (apto para URL, sin relleno). `fromBase64` lee las dos formas, con o sin relleno; los textos se codifican en UTF-8; las entradas grandes no dan problemas. Todos los paquetes usan estas, así que hay una sola implementación.

```ts
import { fromBase64, toBase64Url, toHex } from '@mesh2play/core';

toHex(new Uint8Array([0, 255]));            // '00ff'
const token = toBase64Url('{"sub":"ana"}');
new TextDecoder().decode(fromBase64(token)); // '{"sub":"ana"}'
```

## Otras utilidades

| Export | Para qué sirve |
|---|---|
| `assertInt(v, name?)` | Lanza un error si un valor no es un entero seguro; útil en depuración para cazar decimales en la simulación. |
| `fnv1a(text)` | Hash rápido de 32 bits de un texto (no criptográfico): reparto en cubos, claves de caché. |
| `engineMark()` | Ocho caracteres que dicen cómo redondea el `Math` de este navegador donde los motores difieren: dos dispositivos con la misma marca sacan lo mismo del mismo paso, use lo que use. Los comités la miran antes de dar por malo a un líder. |
| `VERSION` | Versión de la librería, por ejemplo para mostrarla en un panel de depuración. |

[Referencia completa (inglés) →](/api/)
