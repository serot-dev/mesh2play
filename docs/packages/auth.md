# @mesh2play/auth

Sign-up, email/password login, Google sign-in and sessions. Framework-agnostic: works with Express, Fastify, Hono, Cloudflare Workers…

```bash
npm i @mesh2play/auth
```

## AuthService

```ts
import { AuthService, MemoryAccountStore } from '@mesh2play/auth';

const auth = new AuthService({
  store: new MemoryAccountStore(),            // your implementation in production
  sessionSecret: process.env.SESSION_SECRET!, // ≥ 32 characters
  googleClientId: process.env.GOOGLE_CLIENT_ID,
});

await auth.register(email, password);     // { ok, account, token } | { ok: false, error }
await auth.login(email, password);
await auth.loginWithGoogle(credential);   // ID token from the Google button
await auth.authenticate(token);           // Account | null
await auth.revokeAllSessions(accountId);  // log out everywhere
await auth.changePassword(id, current, next);
```

Stable error codes to translate on the client: `invalid_email`, `too_short`, `too_long`, `too_common`, `email_taken`, `invalid_credentials`, `locked` (with `retryAfterMs`), `banned`, `google_disabled`, `google_invalid`.

## Built-in security

- **bcrypt** cost 12; passwords over 72 bytes (bcrypt's limit) and very common ones are rejected.
- **No account enumeration**: login takes the same time and answers the same whether or not the email exists.
- **Escalating lockout** after 5 failures: 1 min, 2, 4… (`LoginThrottle`).
- **Google** tokens verified against Google's public keys, audience and issuer.
- **No automatic merge** of a Google account into an existing email account (prevents takeovers).
- **Revocation** through `sessionVersion`.

## Cookies and CSRF

```ts
res.setHeader('Set-Cookie', sessionCookie('sid', token, { secure: true, maxAgeSeconds: auth.sessions.ttlSeconds }));
const sid = readCookie(req.headers.cookie, 'sid');
res.setHeader('Set-Cookie', clearCookie('sid', true));   // logout
if (!isAllowedOrigin(req.headers.origin, ['https://mygame.com'])) return res.status(403);
```

## Google button on the client

```html
<script src="https://accounts.google.com/gsi/client" async></script>
<div id="g_id_onload" data-client_id="YOUR_CLIENT_ID" data-callback="onGoogle"></div>
<div class="g_id_signin"></div>
<script>
  function onGoogle(r) {
    fetch('/api/auth/google', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ credential: r.credential }) });
  }
</script>
```

Create the Client ID in Google Cloud Console → APIs & Services → Credentials → OAuth client ID (web application), and add your domain as an authorised origin.

## Your database

Implement `AccountStore` (5 methods). PostgreSQL example:

```sql
CREATE TABLE accounts (
  id UUID PRIMARY KEY, email TEXT UNIQUE, password_hash TEXT, google_sub TEXT UNIQUE,
  session_version INT NOT NULL DEFAULT 0, banned BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

`create` must return `null` when the unique constraint fires (Postgres code `23505`).

## Other helpers

| Export | What it is for |
|---|---|
| `hashPassword(pw)` / `verifyPassword(pw, hash)` | bcrypt hash and constant-time check, for your own login flow outside `AuthService`. |
| `checkPasswordPolicy(pw, min?)` | Returns why a password is rejected (`too_short`, `too_long`, `too_common`) or `null`. |
| `SessionTokens` | Signed, expiring session tokens: `issue(accountId, sessionVersion)` and `verify(token)` (`null` if invalid). |
| `verifyGoogleIdToken(token, clientId)` | Checks a Google Sign-In ID token and returns the identity, or `null`. |

[Full API →](/api/)
