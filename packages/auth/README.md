# @mesh2play/auth

Authentication for Mesh2Play: email/password sign-up and login (bcrypt, escalating lockout, no enumeration), verified Google sign-in, revocable JWT sessions and cookie/CSRF helpers. Framework-agnostic.

```bash
npm i @mesh2play/auth
```

```ts
import { AuthService, MemoryAccountStore, sessionCookie } from '@mesh2play/auth';

const auth = new AuthService({ store: new MemoryAccountStore(), sessionSecret: process.env.SESSION_SECRET!, googleClientId });
const r = await auth.login(email, password);
if (r.ok) res.setHeader('Set-Cookie', sessionCookie('sid', r.token, { secure: true, maxAgeSeconds: auth.sessions.ttlSeconds }));
```

Docs: [English](https://serot-dev.github.io/mesh2play/packages/auth) · [Español](https://serot-dev.github.io/mesh2play/es/packages/auth) · [GitHub](https://github.com/serot-dev/mesh2play) · MIT

---

Mesh2Play 0.4.0 · developed by Serot.Dev · MIT License
