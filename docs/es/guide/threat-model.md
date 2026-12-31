---
description: "Quién puede atacar una app de Mesh2Play, con qué se encuentra cada ataque y con qué prueba se demuestra, y qué queda sin cubrir."
---
# Modelo de amenazas

Esta página recoge qué protege Mesh2Play, de quién lo protege y dónde quedan riesgos. Es el punto de partida de una revisión de seguridad. `AUDIT.es.md` en el repositorio recoge todos los fallos encontrados hasta ahora y cómo se corrigieron.

## Qué merece la pena atacar

| Activo | Dónde está | Por qué importa |
|---|---|---|
| Saldos, objetos, derechos | Base de datos del hub (`m2p_balances`, `m2p_items`, `m2p_entitlements`) | Valor real; se puede vender por dinero |
| Pedidos con dinero real | Hub (`m2p_orders`) y los proveedores de pago | Fraude, contracargos |
| Cuentas y sesiones | Hub (`m2p_accounts`, tokens de sesión) | Robo de cuentas |
| Datos personales | Hub (email, id de Google) | RGPD |
| Juego limpio | La simulación en los dispositivos: cada uno la suya, y los comités | Las trampas arruinan los juegos |
| Disponibilidad | Hub, edges, la red de jugadores | Caídas, DDoS |

## Quién ataca

1. **Un jugador tramposo** con un cliente modificado: falsifica entradas, paquetes y recibos, repite y reordena mensajes, usa muchas cuentas.
2. **Un grupo confabulado** que controla varios nodos con reputación e intenta firmarse los recibos entre sí.
3. **Un atacante de red** entre jugadores o entre un jugador y el hub: pierde, retrasa, duplica o falsifica paquetes.
4. **Quien inunda**: DDoS contra el hub, spam por gossip, señalización o solicitudes de amistad.
5. **Un ladrón** con el recibo de compra, el token de sesión o la transacción de tienda de otro.
6. **Un operador comprometido o descuidado** (el servidor del propio desarrollador): fuera de lo que la librería puede evitar, aunque el hub deja marcadas las acciones de administración.

## Fronteras de confianza

```
dispositivo ──(HTTPS)──► hub (de confianza, guarda el valor)
      │                         ▲
      └──(WebRTC, no fiable)──► otros jugadores (de confianza solo juntos, y hasta un límite)
```

- **El hub es la única parte de confianza para el valor.** Nada de lo que envía un cliente es un resultado; el valor solo cambia con recibos firmados por varias cuentas: jueces con reputación, o un comité dentro de su límite por hora; los valiosos esperan auditorías.
- **Ningún jugador es de confianza por sí solo.** La confianza sale del quórum (⌊n/2⌋+1 cuentas distintas con reputación), las auditorías al azar, los exámenes trampa y una reputación que solo pueden dar los nodos de confianza.
- **Los proveedores de pago solo son de confianza a través de firmas**: Stripe-Signature, HMAC en el webhook genérico, la cadena de certificados de Apple (raíz fijada) y la API de Google por TLS con una cuenta de servicio.

## Defensas, por ataque

| Ataque | Defensa | Probado en |
|---|---|---|
| Entradas falsificadas o repetidas | Entradas firmadas con Ed25519, números de secuencia, ventanas de ticks | pruebas de `proof`, `verified` |
| Crear valor con cuentas nuevas | Los jueces necesitan reputación o confianza del operador; nunca el beneficiario; cuentas distintas | `attacks.test.ts` |
| Auditorías vagas o copiadas | Exámenes a ciegas, compromiso y revelación, votos (cada desacuerdo debe ser superado), exámenes trampa | `trust.test.ts`, `attacks2.test.ts` |
| Inflar o hundir la reputación | Solo la dan las cuentas que ya la tienen, una opinión por cuenta y nodo; nada de lo que se diga contra un jugador se la quita | `attacks2.test.ts` |
| Un comité de amigos que se pone de acuerdo en una mentira | Un testigo sorteado por el hub corre cada tick lejos de ellos y firma lo que da la cosa; sin él, un límite bajo por hora y una espera | `shared-follow.test.ts` (testigos), conformidad |
| Un jugador honrado tomado por tramposo | Lo que dicen otros es una pista, nunca una condena; un comité cambia de líder sin culpar a nadie; solo tiene efectos un veredicto del staff, el jugador lee por qué, puede apelar, y se le devuelve todo si fue un error | `fair.test.ts`, `justice.test.ts`, conformidad |
| Un jugador baneado que sigue en el juego | Una lista firmada por el hub, que pasa de jugador a jugador: en segundos nadie lo escucha | `bans.test.ts` |
| Gastar dos veces, desbordamientos | `transact` atómico, depósito, aritmética entera exacta, topes, actualizaciones condicionales en SQL | conformidad (todas las bases de datos) |
| Adelantarse con un recibo | Los recibos rechazados no se recuerdan; un solo ganador en envíos simultáneos | conformidad |
| Repetir tiradas de botín | Una tirada sellada por id de caja estable hasta reclamarla | conformidad |
| Recibo de compra robado | La compra debe llevar el id de la cuenta compradora; un pedido por transacción de tienda | conformidad (`iap`) |
| Transacciones de tienda falsificadas | Cadena x5c de Apple hasta la raíz fijada, OIDs, firma; Google verificado con Google | `hub.test.ts`, conformidad |
| Gossip falsificado, suprimido o basura | Firma del origen verificada antes de deduplicar; faltas y baneos; manejadores que validan | `mesh.test.ts` |
| Aislamiento (eclipse) | Conexiones salientes reservadas | `mesh.test.ts` |
| Ping bajo falso | RTT cronometrado contra nuestro propio ping; mediana de lo que miden otros | `mesh.test.ts`, `trust.test.ts` |
| Enseñar a la multitud un líder falso, o enviar un golpe dos veces | La multitud solo sigue a un líder cuyo mandato firmó la mayoría del comité anterior; el total de cada jugador firmado y contado una vez | `committee.test.ts`, `shared-crowd.test.ts` |
| Paquetes binarios hostiles | Decodificador acotado y sin estado que lanza errores, probado con 5000 entradas aleatorias (TypeScript y Rust) | `sync.test.ts`, `compat.rs` |
| Jugadores baneados en edge hubs | El hub ancla comprueba a cada jugador cada vez que su edge hub pregunta por él (35 s como mucho) | conformidad, `packages/edge/test` |
| Clave robada de un edge hub | No abre la sesión de ningún jugador: con lo que se pide por cada uno va su pase, que da el hub ancla, y las señales van al arranque del edge hub en el que está | conformidad, `packages/edge/test` |
| Un edge hub en el que alguien ha entrado | Las señales las firma quien las envía y lo que lleva va sellado: puede perderlas, no leer lo que dicen los jugadores ni ponerse en medio de dos. Puede dar fe de lo que dan las cosas hasta que su clave salga de `edges` | `packages/edge/test` |
| Ataques de tiempo, IP falsificada, cuerpos enormes | Comparaciones en tiempo constante, solo cabeceras de proxy de confianza, límites de tamaño | `attacks.test.ts` |
| DDoS | Límites por IP, CDN delante del hub, edges para la señalización, presupuesto por vecino en la red | `docs/guide/security` |

## Lo que no está cubierto (riesgo residual)

- **Un comité de amigos, hasta su límite** (`committeeValuePerHour`). Por encima tiene que firmar alguien que no eligieron ellos ([Proof-of-Play](/es/guide/proof-of-play#quien-puede-firmar-y-cuanto)).
- **La mayoría de los jueces confabulada.** Las auditorías y los exámenes trampa lo detectan después, con una probabilidad que crece con cada intento. Los resultados valiosos deben seguir siendo provisionales hasta auditarse.
- **Un auditor confabulado con quienes audita.** Los auditores salen al azar y necesitan reputación, lo que lo encarece pero no lo impide.
- **Trampas en el cliente que no tocan el estado compartido** (ver a través de paredes, apuntado automático leyendo la memoria local). La protección del cliente es cosa del juego.
- **La revocación OCSP de Apple** de los certificados de firma no se consulta en línea; un certificado de Apple revocado seguiría verificándose hasta caducar.
- **Los reembolsos de Google** todavía no se descargan solos (los de Apple llegan por notificación). Consulta periódicamente la API de compras anuladas de Google.
- **El protocolo no ha tenido una auditoría de seguridad independiente.** Consulta `AUDIT-SCOPE.md` para saber qué debería mirar primero un auditor.
