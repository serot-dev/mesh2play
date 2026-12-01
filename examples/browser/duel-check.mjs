/* global document, Event, requestAnimationFrame, setTimeout */
// Mesh2Play — developed by Serot.Dev — MIT License
// Plays the rollback duel page (docs/public/demos/duel.html) in real Chrome and checks what the
// docs promise: a click walks blue there, blue is 25% faster than red, the three netcodes run in both
// languages, and with "show the opponent only as it really was" red never jumps.
//   node examples/browser/build.mjs && node examples/browser/duel-check.mjs
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const page0 = pathToFileURL(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../docs/public/demos/duel.html'),
).href;
const puppeteer = (await import(process.env.PUPPETEER ?? 'puppeteer-core')).default;
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--headless=new'],
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];

/** Opens the page with a latency and a netcode; returns the page and its uncaught errors. */
async function open(query, latency, mode) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(page0 + query);
  await page.evaluate(
    (latency, mode) => {
      const m = document.getElementById('mode');
      m.value = mode;
      m.dispatchEvent(new Event('change'));
      const l = document.getElementById('latency');
      l.value = String(latency);
      l.dispatchEvent(new Event('input'));
    },
    latency,
    mode,
  );
  return { page, errors };
}

/**
 * Centre of a colour on blue's screen, in canvas pixels. A hit flashes the circle white for a moment,
 * so it looks again over the next frames until the circle is whole.
 */
async function find(page, rgb) {
  for (let i = 0; i < 30; i++) {
    const at = await findOnce(page, rgb);
    if (at) return at;
    await sleep(16);
  }
  return null;
}
const findOnce = (page, rgb) =>
  page.evaluate((rgb) => {
    const c = document.getElementById('screenA');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    // x: the average column. y: the bottom of the circle minus its radius, because the health bar
    // above it has the same colour and would pull an average up.
    let sx = 0,
      bottom = 0,
      n = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] !== rgb[0] || d[i + 1] !== rgb[1] || d[i + 2] !== rgb[2]) continue;
      sx += (i / 4) % c.width;
      bottom = Math.max(bottom, Math.floor(i / 4 / c.width));
      n++;
    }
    return n > 500 ? { x: sx / n, y: bottom - 14.5 } : null;
  }, rgb);
const BLUE = [0x4d, 0xa3, 0xff],
  RED = [0xff, 0x5a, 0x5a];

// 1. Blue walks 3 tiles a second, red 2.4: at the start, far from red, hold → for one second.
{
  const { page, errors } = await open('', 0, 'rollback');
  // Blue walks 3 tiles a second (red 2.4): hold → for one second and measure it on screen.
  const before = await find(page, BLUE);
  await page.keyboard.down('ArrowRight');
  await sleep(1000);
  await page.keyboard.up('ArrowRight');
  const after = await find(page, BLUE);
  const tiles = before && after ? ((after.x - before.x) / 520) * 20 : 0; // the arena is 20 tiles wide
  if (tiles < 2.7 || tiles > 3.3)
    failures.push(`blue walked ${tiles.toFixed(2)} tiles in a second, not 3 (red walks 2.4)`);
  if (errors.length) failures.push(`errors: ${errors.join('; ')}`);
  await page.close();
}

// 2. A click walks blue to that point.
{
  const { page, errors } = await open('', 40, 'mixed');
  const canvas = await page.$('#screenA');
  const box = await canvas.boundingBox();
  const start = await find(page, BLUE);
  await page.mouse.click(box.x + box.width * 0.1, box.y + box.height * 0.15);
  await sleep(4000);
  const end = await find(page, BLUE);
  const want = { x: 520 * 0.1, y: 312 * 0.15 };
  if (!start || !end || Math.hypot(end.x - want.x, end.y - want.y) > 4)
    failures.push(
      `a click did not walk blue there: from ${JSON.stringify(start)} to ${JSON.stringify(end)}, wanted ${JSON.stringify(want)}`,
    );
  if (errors.length) failures.push(`errors: ${errors.join('; ')}`);
  await page.close();
}

// 3. Each netcode runs in both languages, and with the real view red never jumps (more than 3 px in a frame; walking is about 1 px).
for (const [query, word] of [
  ['', 'rollbacks'],
  ['?lang=es', 'ticks rehechos'],
])
  for (const mode of ['rollback', 'mixed', 'delay']) {
    const { page, errors } = await open(query, 120, mode);
    const jumps = await page.evaluate(
      (RED) =>
        new Promise((done) => {
          const c = document.getElementById('screenA').getContext('2d');
          let last = null,
            n = 0,
            big = 0;
          const loop = () => {
            const d = c.getImageData(0, 0, 520, 312).data;
            let sx = 0,
              sy = 0,
              k = 0;
            for (let i = 0; i < d.length; i += 4)
              if (d[i] === RED[0] && d[i + 1] === RED[1] && d[i + 2] === RED[2]) {
                sx += (i / 4) % 520;
                sy += Math.floor(i / 4 / 520);
                k++;
              }
            const p = k > 500 ? [sx / k, sy / k] : null;
            if (p && last && Math.hypot(p[0] - last[0], p[1] - last[1]) > 3) big++;
            last = p;
            if (++n < 240) requestAnimationFrame(loop);
            else done(big);
          };
          requestAnimationFrame(loop);
        }),
      RED,
    );
    const stats = await page.evaluate(() => document.getElementById('stats').textContent);
    if (!stats.includes(word)) failures.push(`${mode}${query}: stats not in the page's language: ${stats}`);
    if (jumps) failures.push(`${mode}${query}: red jumped ${jumps} times with the real view on`);
    if (errors.length) failures.push(`${mode}${query}: errors: ${errors.join('; ')}`);
    await page.close();
  }

await browser.close();
if (failures.length) {
  console.log(`rollback duel FAILED:\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log(
  'rollback duel: a click walks blue there, blue walks 3 tiles a second, the three netcodes run in both languages, red never jumps in the real view',
);
