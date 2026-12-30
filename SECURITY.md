# Security policy

*Español más abajo.*

If you find a vulnerability, **do not open a public issue**. Use the repository's private vulnerability reporting ("Report a vulnerability" on the Security tab) and include:

- affected package or hub (Node / PHP / native) and version,
- description and steps to reproduce,
- estimated impact.

We answer within 72 hours, fix it, and publish a coordinated advisory. Supported versions: the latest published `0.x`.

Before reporting, `docs/guide/threat-model.md` lists what is protected and the known residual risks, and `AUDIT-SCOPE.md` describes the areas where a finding matters most.

**If you run a hub:** its `secret` signs every session, and a second hub in `edgeOnly` mode (`edge_only` in PHP) needs the same one. Whoever reads it there can come in as any player. Use that mode only on a machine as well guarded as the hub's own.

---

# Política de seguridad

Si encuentras una vulnerabilidad, **no abras una incidencia pública**. Usa el aviso privado de vulnerabilidades del repositorio («Report a vulnerability» en la pestaña Security) e incluye:

- paquete o hub afectado (Node / PHP / nativo) y versión,
- descripción y pasos para reproducirla,
- impacto estimado.

Respondemos en 72 horas, lo corregimos y publicamos un aviso coordinado. Versiones con soporte: la última `0.x` publicada.

Antes de informar, `docs/es/guide/threat-model.md` recoge qué se protege y los riesgos residuales conocidos, y `AUDIT-SCOPE.md` describe las zonas donde un hallazgo importa más.

**Si tienes un hub:** su `secret` firma todas las sesiones, y un segundo hub en modo `edgeOnly` (`edge_only` en PHP) necesita el mismo. Quien lo lea allí puede entrar como cualquier jugador. Usa ese modo solo en una máquina tan protegida como la del propio hub.
