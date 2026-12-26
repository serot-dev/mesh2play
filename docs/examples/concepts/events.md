---
description: "World events with EventCalendar and HubClock: a world boss and double gold on a calendar, the same on every screen because every screen uses the hub's time, not its own clock."
---

# World events on the hub's time

A world boss every 40 seconds and double gold for 10 seconds every 25 (hours and days in a real game). The calendar is data, and both screens agree without a single message, because they use the same time: the hub's.

<Demo src="/demos/concepts/events.html" code="examples/concepts/events/main.ts" title="World events on the hub's time" :height="570" />

## What it shows

- **`EventCalendar`**: events as data (`start`, `duration`, `every`, `meta`) with real dates; `occurrence`, `isOn` and `next` are pure functions of time.
- **`HubClock`**: the hub's time on this device. `sync()` asks the hub a few times and keeps the fastest answer; from then on it moves with the device's monotonic clock, which changing the date and time does not touch. The line under each panel shows its accuracy (± ms).
- **A device's own clock cannot be trusted**: players set it wrong, by seconds or by days, to skip a wait. With the slider Ben's clock is 12 seconds off and nothing changes; untick *Use the hub's time* and his events start 12 seconds early.
- **`meta` carries the event's numbers**: the gold rush doubles what *Gather gold* gives (`goldBp: 20000`).

## The code

`calendar` is the game's data. `HubClock` is created with the hub and synced once (and every minute). `now()` picks the hub's time or, to compare, the device's own clock; every 200 ms the panel shows which events are on and when the next ones start.

<<< @/../examples/concepts/events/main.ts

The panels, the accounts and the in-page hub come from `examples/concepts/kit.ts`, a stage for these examples that your game does not need. To run it on your computer: `npm ci && npm run build && node examples/browser/build.mjs`, then open `docs/public/demos/concepts/events.html`.

## Try it yourself

- Add an event: `{ id: 'night', start: START, duration: 20 * SEC, every: 60 * SEC }`.
- Make the double gold a one-off: remove `every`, or add `until` to stop repeating.
- Change the calendar without an update: keep it in the hub's shared data and read it at start.

## In your game

Read [World events](/recipes/gameplay#world-events). In a match, use the match's time (its start on the `HubClock` plus the tick), so every screen turns each event on in the same tick. For events your staff publishes without a new version, see [News, events and settings](/guide/operations#news-events-and-settings).
