# Scope for an independent security audit

*Español más abajo.*

Mesh2Play has been through 265 internal review passes (see `AUDIT.md`), but never by an independent auditor. This file tells an auditor where the risk is, how to run everything, and what we already know.

## Priorities

1. **Value paths in both hubs** (they must behave identically):
   - `packages/hub/src/create-hub.ts`, its `parts` and `economy.ts`.
   - `hub-php/src/App.php`, its `Parts`, `Economy.php` and `Db.php`.
   - `justice.ts` (reports, verdicts, bans, appeals), `witness.ts` and `publications.ts`, with `Justice.php`, `Witness.php` and `Publications.php`.
   - Receipts and batches, `decide`, audits, `transact`, trades, market, store, IAP (`iap.ts`, `Iap.php`), GDPR erase.
2. **Signature and canonical JSON compatibility.** `@mesh2play/proof`, `@mesh2play/core`, `hub-php/src/Canonical.php`, `native/core`. A difference between implementations is a vulnerability: something accepted by one may be rejected by another.
3. **Third-party input.**
   - Apple JWS chain verification (`iap.ts`, `Iap.php`).
   - Stripe and custom webhooks (`payments.ts`, `Payments.php`).
   - Google OAuth/JWKS (`packages/hub/src/auth/google.ts`, `Jwt.php`).
4. **Untrusted network input.**
   - `DeltaCodec` (TypeScript and Rust).
   - `Committee` messages, votes and mandates (`@mesh2play/verified`), `MandateRoots`.
   - Trees (`Topic`, `DualTopic`): totals, signed paths, probes.
   - What players pass on signed by others: the ban list and what the staff publishes (`packages/mesh2play/src/passed.ts`), actions on far players.
   - `Weave` relays and `PeerLinks` pieces.
   - `InputRelay` and `RollbackSession`.
   - `HubSignaler`.
5. **Tribunal security.** VRF sortition (`vrf.ts`, checked against RFC 9381 vectors), quorum counting, reputation, bonds.

## How to run everything

```bash
npm ci
npm run check          # typecheck, lint, doc snippets, 900+ tests, build, examples
npm run native:test    # Rust vs TypeScript vectors, C ABI, C# bindings
npm run load -- --hub http://127.0.0.1:8080 --admin dev-admin-token   # with `npm run hub:dev` running
```

The PHP hub runs the same conformance suite (`packages/hub/test/php.test.ts`) against SQLite, MariaDB and PostgreSQL. CI shows how to set it up.

## Known limitations (not findings)

See "What is not covered" in `docs/guide/threat-model.md`:
- Tribunal majority collusion is only caught by audits after the fact.
- Apple OCSP is not checked online.
- Google refunds are not pulled automatically.
- Client-side cheats that never reach shared state are out of scope.

## Reporting

Use the repository's private vulnerability reporting (see `SECURITY.md`).

---

# Alcance para una auditoría de seguridad independiente

Mesh2Play ha pasado 265 pasadas de revisión interna (consulta `AUDIT.es.md`), pero nunca lo ha hecho un auditor independiente. Este fichero le indica a un auditor dónde está el riesgo, cómo ejecutarlo todo y qué sabemos ya.

## Prioridades

1. **Caminos del valor en los dos hubs** (deben comportarse igual):
   - `packages/hub/src/create-hub.ts`, sus `parts` y `economy.ts`.
   - `hub-php/src/App.php`, sus `Parts`, `Economy.php` y `Db.php`.
   - `justice.ts` (denuncias, veredictos, vetos, apelaciones), `witness.ts` y `publications.ts`, con `Justice.php`, `Witness.php` y `Publications.php`.
   - Recibos y lotes, `decide`, auditorías, `transact`, intercambios, mercado, tienda, compras dentro de la app (`iap.ts`, `Iap.php`), borrado RGPD.
2. **Compatibilidad de firmas y JSON canónico.** `@mesh2play/proof`, `@mesh2play/core`, `hub-php/src/Canonical.php`, `native/core`. Cualquier diferencia entre implementaciones es una vulnerabilidad: algo que una acepta puede rechazarlo otra.
3. **Entradas de terceros.**
   - Verificación de la cadena JWS de Apple (`iap.ts`, `Iap.php`).
   - Webhooks de Stripe y genérico (`payments.ts`, `Payments.php`).
   - OAuth/JWKS de Google (`packages/hub/src/auth/google.ts`, `Jwt.php`).
4. **Entradas de red no fiables.**
   - `DeltaCodec` (TypeScript y Rust).
   - Mensajes, votos y mandatos de `Committee` (`@mesh2play/verified`), `MandateRoots`.
   - Árboles (`Topic`, `DualTopic`): totales, caminos firmados, sondas.
   - Lo que los jugadores pasan firmado por otros: la lista de vetos y lo que publica el staff (`packages/mesh2play/src/passed.ts`), acciones sobre jugadores lejanos.
   - Relevos de `Weave` y trozos de `PeerLinks`.
   - `InputRelay` y `RollbackSession`.
   - `HubSignaler`.
5. **Seguridad de los tribunales.** Sorteo VRF (`vrf.ts`, comprobado con los vectores de RFC 9381), recuento del quórum, reputación, fianzas.

## Cómo ejecutarlo todo

Los mismos comandos de arriba. El hub PHP pasa la misma suite de conformidad contra SQLite, MariaDB y PostgreSQL; la integración continua muestra cómo montarlo.

## Limitaciones conocidas (no son hallazgos)

Consulta «Lo que no está cubierto» en `docs/es/guide/threat-model.md`:
- La confabulación de la mayoría de un tribunal solo se detecta después, con auditorías.
- No se consulta el OCSP de Apple en línea.
- Los reembolsos de Google no se descargan solos.
- Las trampas en el cliente que nunca llegan al estado compartido quedan fuera.

## Cómo informar

Usa el aviso privado de vulnerabilidades del repositorio (consulta `SECURITY.md`).
