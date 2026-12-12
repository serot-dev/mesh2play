// Mesh2Play — developed by Serot.Dev — MIT License
/* global URL, URLSearchParams, Headers, Response */
// TEST ONLY: a stand-in for Google's OAuth token endpoint and the Play
// Developer API. Purchase tokens look like `gp-<account uuid>-<n>[-refunded]`.
// Used in-process by the Node tests and over HTTP by the PHP hub tests.
export function googlePlayMock() {
  const acknowledged = new Set();
  return async (url, init = {}) => {
    const u = new URL(String(url));
    const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (u.pathname.endsWith('/token')) {
      const assertion = new URLSearchParams(String(init.body ?? '')).get('assertion') ?? '';
      return assertion.split('.').length === 3 ? json(200, { access_token: 'ya29.test', expires_in: 3600 }) : json(400, { error: 'invalid_grant' });
    }
    const headers = new Headers(init.headers);
    if (headers.get('authorization') !== 'Bearer ya29.test') return json(401, { error: 'unauthorized' });
    const m = /\/purchases\/products\/([^/]+)\/tokens\/([^/:]+)(:acknowledge)?$/.exec(decodeURIComponent(u.pathname));
    if (!m) return json(404, {});
    const t = /^gp-([0-9a-f-]{36})-(\d+)(-refunded)?$/.exec(m[2]);
    if (!t || m[1] !== 'gems_test') return json(404, { error: 'not found' });
    if (m[3]) {
      acknowledged.add(m[2]);
      return json(200, {});
    }
    return json(200, { purchaseState: t[3] ? 1 : 0, orderId: `GPA.${t[2]}`, obfuscatedExternalAccountId: t[1], acknowledgementState: acknowledged.has(m[2]) ? 1 : 0 });
  };
}
