// Mesh2Play — developed by Serot.Dev — MIT License
/* global document, innerWidth, setTimeout, fetch */
// The installer of the PHP hub in real Chrome, on a phone's screen: what it checks, the form sent, a hub that
// answers, and an installer that does nothing the second time.
//   node examples/browser/e2e/install.mjs
// Needs Chrome (CHROME=path), puppeteer-core and PHP 8.3 with sodium and SQLite (without it, says so and stops).
// With --captures (npm run docs:captures), takes the picture the documentation shows.
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
if (spawnSync('php', ['-r', "exit(PHP_VERSION_ID >= 80300 && extension_loaded('sodium') && extension_loaded('pdo_sqlite') ? 0 : 1);"]).status !== 0) {
  console.log('browser e2e: the installer of the PHP hub not tried (it needs PHP 8.3 with sodium and pdo_sqlite)');
  process.exit(0);
}
const site = mkdtempSync(path.join(tmpdir(), 'hub-')), steps = {};
for (const dir of ['public', 'src']) cpSync(path.join(root, 'hub-php', dir), path.join(site, dir), { recursive: true });
mkdirSync(path.join(site, 'data'));
const port = await new Promise((done) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => done(port));
  });
});
const url = `http://127.0.0.1:${port}`;
const php = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', path.join(site, 'public')], { stdio: 'ignore', env: { ...process.env, M2P_CONFIG: '' } });
const puppeteer = (await import(process.env.PUPPETEER ?? 'puppeteer-core')).default;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--headless=new', '--lang=en'] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  for (let i = 0; i < 50 && !(await page.goto(`${url}/install.php`).catch(() => null)); i++) await new Promise((r) => setTimeout(r, 100));
  steps.ready = await page.$$eval('li', (l) => l.length > 5 && l.every((x) => x.textContent.startsWith('✅')));
  steps.fits = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  if (process.argv.includes('--captures')) await page.screenshot({ path: path.join(root, 'docs/public/captures', 'install.png') });
  await page.type('[name=dsn]', `sqlite:${path.join(site, 'data', 'hub.db')}`);
  await page.type('[name=origin]', 'https://mygame.com');
  await Promise.all([page.waitForNavigation(), page.click('button')]);
  steps.installed = await page.$eval('body', (b) => /Admin token.*: [0-9a-f]{48}/.test(b.textContent));
  steps.answers = (await (await fetch(`${url}/index.php/v1/health`)).json()).ok === true;
  steps.once = (await (await fetch(`${url}/install.php`)).text()).includes('Already installed');
} finally {
  await browser.close();
  php.kill();
  rmSync(site, { recursive: true, force: true });
}
const ok = Object.values(steps).every(Boolean);
console.log(ok ? 'browser e2e: the installer of the PHP hub on a phone: what it checks, a hub that answers, and no second time' : `browser e2e: FAILED ${JSON.stringify(steps)}`);
process.exit(ok ? 0 : 1);
