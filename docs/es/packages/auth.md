# @mesh2play/auth

Registro, login con email y contraseña, login con Google y sesiones. Independiente del framework: funciona con Express, Fastify, Hono, Cloudflare Workers…

```bash
npm i @mesh2play/auth
```

## AuthService

```ts
import { AuthService, MemoryAccountStore } from '@mesh2play/auth';

const auth = new AuthService({
  store: new MemoryAccountStore(),            // tu implementación en producción
  sessionSecret: process.env.SESSION_SECRET!, // ≥ 32 caracteres
  googleClientId: process.env.GOOGLE_CLIENT_ID,
});

await auth.register(email, password);     // { ok, account, token } | { ok: false, error }
await auth.login(email, password);
await auth.loginWithGoogle(credential);   // ID token del botón de Google
await auth.authenticate(token);           // Account | null
await auth.revokeAllSessions(accountId);  // cerrar sesión en todos los dispositivos
await auth.changePassword(id, actual, nueva);
```

Códigos de error estables para traducir en el cliente: `invalid_email`, `too_short`, `too_long`, `too_common`, `email_taken`, `invalid_credentials`, `locked` (con `retryAfterMs`), `banned`, `google_disabled`, `google_invalid`.

## Seguridad incluida

- **bcrypt** con coste 12; se rechazan contraseñas de más de 72 bytes (límite de bcrypt) y las muy comunes.
- **Sin enumeración de cuentas**: el login tarda lo mismo y responde lo mismo exista o no el email.
- **Bloqueo creciente** tras 5 fallos: 1 min, 2, 4… (`LoginThrottle`).
- **Google**: tokens verificados contra las claves públicas de Google, con audiencia y emisor.
- **Sin fusión automática** de una cuenta de Google con una de email existente (evita robos de cuenta).
- **Revocación** mediante `sessionVersion`.

## Cookies y CSRF

```ts
res.setHeader('Set-Cookie', sessionCookie('sid', token, { secure: true, maxAgeSeconds: auth.sessions.ttlSeconds }));
const sid = readCookie(req.headers.cookie, 'sid');
res.setHeader('Set-Cookie', clearCookie('sid', true));   // cerrar sesión
if (!isAllowedOrigin(req.headers.origin, ['https://mijuego.com'])) return res.status(403);
```

## Botón de Google en el cliente

```html
<script src="https://accounts.google.com/gsi/client" async></script>
<div id="g_id_onload" data-client_id="TU_CLIENT_ID" data-callback="onGoogle"></div>
<div class="g_id_signin"></div>
<script>
  function onGoogle(r) {
    fetch('/api/auth/google', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ credential: r.credential }) });
  }
</script>
```

Crea el Client ID en Google Cloud Console → APIs y servicios → Credenciales → ID de cliente OAuth (aplicación web) y añade tu dominio como origen autorizado.

## Tu base de datos

Implementa `AccountStore` (5 métodos). Ejemplo con PostgreSQL:

```sql
CREATE TABLE accounts (
  id UUID PRIMARY KEY, email TEXT UNIQUE, password_hash TEXT, google_sub TEXT UNIQUE,
  session_version INT NOT NULL DEFAULT 0, banned BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

`create` debe devolver `null` cuando salte la restricción única (código `23505` en Postgres).

## Otras utilidades

| Export | Para qué sirve |
|---|---|
| `hashPassword(pw)` / `verifyPassword(pw, hash)` | Hash bcrypt y comprobación en tiempo constante, para tu propio login fuera de `AuthService`. |
| `checkPasswordPolicy(pw, min?)` | Devuelve por qué se rechaza una contraseña (`too_short`, `too_long`, `too_common`) o `null`. |
| `SessionTokens` | Tokens de sesión firmados y con caducidad: `issue(accountId, sessionVersion)` y `verify(token)` (`null` si no vale). |
| `verifyGoogleIdToken(token, clientId)` | Comprueba un ID token de Google Sign-In y devuelve la identidad, o `null`. |

[Referencia completa (inglés) →](/api/)
