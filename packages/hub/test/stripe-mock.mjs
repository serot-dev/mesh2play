// Mesh2Play — developed by Serot.Dev — MIT License
/* global URLSearchParams */
// Minimal Stripe API stand-in for hub tests: answers Checkout Session creation.
// Also serves the fake Google Play API under /google/ and the fake Cloudflare TURN API under
// /cloudflare/ for the PHP hub tests (GET /cloudflare/calls tells how many credentials it made).
// Usage: node packages/hub/test/stripe-mock.mjs [port]
import { createServer } from 'node:http';
import { googlePlayMock } from './google-play-mock.mjs';
import { cloudflareTurnMock } from './cloudflare-turn-mock.mjs';

const google = googlePlayMock();
const cloudflare = cloudflareTurnMock();

const port = Number(process.argv[2] ?? 8799);
let n = 0;
createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', async () => {
    if (req.url === '/cloudflare/calls') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ calls: cloudflare.calls() }));
    }
    if (req.url.startsWith('/cloudflare/')) {
      const r = await cloudflare(`http://mock${req.url.slice(11)}`, { method: req.method, headers: req.headers, body });
      res.writeHead(r.status, { 'content-type': 'application/json' });
      return res.end(await r.text());
    }
    if (req.url.startsWith('/google/')) {
      const r = await google(`http://mock${req.url.slice(7)}`, { method: req.method, headers: req.headers, body });
      res.writeHead(r.status, { 'content-type': 'application/json' });
      return res.end(await r.text());
    }
    const ok = req.method === 'POST' && req.url === '/v1/checkout/sessions' && /^Bearer sk_/.test(req.headers.authorization ?? '')
      && new URLSearchParams(body).get('client_reference_id');
    res.writeHead(ok ? 200 : 400, { 'content-type': 'application/json' });
    const id = `cs_test_${++n}`;
    res.end(JSON.stringify(ok ? { id, url: `https://checkout.stripe.test/${id}` } : { error: { message: 'bad request' } }));
  });
}).listen(port, () => console.log(`stripe mock on :${port}`));
