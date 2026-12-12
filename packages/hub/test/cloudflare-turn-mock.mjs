// Mesh2Play — developed by Serot.Dev — MIT License
/* global URL, Headers, Response */
// TEST ONLY: a stand-in for Cloudflare Realtime TURN's credentials API. It accepts the key
// `key-test-1` with the token `cf-token-0123456789`; each call makes a new username and password
// (`cf-user-<n>`, `cf-pass-<n>`), so a test sees whether a hub asked again or used its cache.
// Used in-process by the Node tests and over HTTP (under /cloudflare/) by the PHP hub tests.
export const CF_KEY = 'key-test-1';
export const CF_TOKEN = 'cf-token-0123456789';
export const CF_TURN_URLS = ['turn:turn.cloudflare.test:3478?transport=udp', 'turns:turn.cloudflare.test:443?transport=tcp'];

export function cloudflareTurnMock() {
  let n = 0;
  const handle = async (url, init = {}) => {
    const u = new URL(String(url));
    const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    const headers = new Headers(init.headers);
    if (headers.get('authorization') !== `Bearer ${CF_TOKEN}`) return json(401, { error: 'unauthorized' });
    if (init.method !== 'POST' || !u.pathname.endsWith(`/v1/turn/keys/${CF_KEY}/credentials/generate-ice-servers`))
      return json(404, { error: 'not found' });
    const ttl = JSON.parse(String(init.body ?? '{}')).ttl;
    if (!Number.isInteger(ttl) || ttl < 1) return json(400, { error: 'ttl' });
    n++;
    return json(201, {
      iceServers: [
        { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.cloudflare.com:443'] },
        { urls: CF_TURN_URLS, username: `cf-user-${n}`, credential: `cf-pass-${n}` },
      ],
    });
  };
  handle.calls = () => n;
  return handle;
}
