---
description: "Eventos de mundo con EventCalendar y HubClock: un jefe de mundo y oro doble en un calendario, iguales en todas las pantallas porque todas usan la hora del hub, no su propio reloj."
---

# Eventos de mundo con la hora del hub

Un jefe de mundo cada 40 segundos y oro doble durante 10 segundos cada 25 (horas y días en un juego de verdad). El calendario son datos, y las dos pantallas coinciden sin un solo mensaje porque usan la misma hora: la del hub.

<Demo src="/demos/concepts/events.html" code="examples/concepts/events/main.ts" title="Eventos de mundo con la hora del hub" :height="570" />

## Qué enseña

- **`EventCalendar`**: eventos como datos (`start`, `duration`, `every`, `meta`) con fechas reales; `occurrence`, `isOn` y `next` son funciones puras del tiempo.
- **`HubClock`**: la hora del hub en este dispositivo. `sync()` pregunta al hub unas cuantas veces y se queda con la respuesta más rápida; desde ahí avanza con el reloj monótono del dispositivo, al que no le afecta cambiar la fecha y la hora. La línea bajo cada panel muestra su precisión (± ms).
- **No se puede fiar del reloj de un dispositivo**: los jugadores lo cambian, segundos o días, para saltarse una espera. Con la barra, el reloj de Ben va 12 segundos mal y no cambia nada; desmarca *Usar la hora del hub* y sus eventos empiezan 12 segundos antes.
- **`meta` lleva los números del evento**: el oro doble duplica lo que da *Recoger oro* (`goldBp: 20000`).

## El código

`calendar` son los datos del juego. `HubClock` se crea con el hub y se sincroniza una vez (y cada minuto). `now()` elige la hora del hub o, para comparar, el reloj del propio dispositivo; cada 200 ms el panel muestra qué eventos están activos y cuándo empiezan los siguientes.

<<< @/../examples/concepts/events/main.ts

Los paneles, las cuentas y el hub dentro de la página salen de `examples/concepts/kit.ts`, un escenario para estos ejemplos que tu juego no necesita. Para ejecutarlo en tu ordenador: `npm ci && npm run build && node examples/browser/build.mjs` y abre `docs/public/demos/concepts/events.html`.

## Pruébalo tú

- Añade un evento: `{ id: 'night', start: START, duration: 20 * SEC, every: 60 * SEC }`.
- Haz que el oro doble ocurra una sola vez: quita `every`, o añade `until` para que deje de repetirse.
- Cambia el calendario sin actualizar el juego: guárdalo en los datos compartidos del hub y léelo al empezar.

## En tu juego

Lee [Eventos del mundo](/es/recipes/gameplay#eventos-del-mundo). En una partida, usa la hora de la partida (su inicio en el `HubClock` más el tick), para que todas las pantallas enciendan cada evento en el mismo tick. Para eventos que publica tu equipo sin una versión nueva, mira [Noticias, eventos y configuración](/es/guide/operations#noticias-eventos-y-configuracion).
