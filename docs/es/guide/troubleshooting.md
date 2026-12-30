---
description: "Averigua qué le pasa a una app de Mesh2Play: el hub no contesta, nadie ve a nadie, da saltos, se desincroniza, no da nada, el hub rechaza."
---
# Cuando algo falla

**Mira en este orden: el hub, el enlace, las reglas.** La mayoría de los fallos están en los dos primeros, y se encuentran en un minuto.

<Drawing name="trouble" />

1. Abre `https://tu-hub/v1/health`. Debe contestar `{"ok":true,…}`.
2. Abre la consola del navegador. La librería dice ahí qué falla y dónde, en una frase.
3. En el juego, mira `world.net()`: cómo está enlazada cada persona, y la ida y vuelta.

## El hub no contesta

| Qué ves | Por qué | Qué hacer |
|---|---|---|
| `/v1/health` da un 404 | La raíz de la web no es `public/`, o el servidor no hace caso de `.htaccess` | Apúntala a `hub-php/public`, o usa la [configuración de nginx](/es/guide/hub#instalarlo-en-un-hosting-php) |
| `/v1/health` da un 500 | Falta una extensión de PHP, o la base de datos rechaza al usuario | El registro de errores de tu hosting dice cuál; los [requisitos](/es/guide/hub#instalarlo-en-un-hosting-php) listan las extensiones |
| `Already installed`, y no fuiste tú | Alguien encontró antes `install.php` | Borra `config.php`, instala otra vez y borra `install.php` |
| El navegador habla de CORS, y `/v1/health` va bien | La dirección de tu página no está permitida | Añádela a `allowedOrigins` (`allowed_origins`), con `https://` y sin `/` al final |
| Va en casa, y no en la página publicada | La página va por `https` y el hub por `http` | Ponle un certificado al hub: los navegadores bloquean la mezcla |

## Nadie ve a nadie

| Qué ves | Por qué | Qué hacer |
|---|---|---|
| Están en salas distintas | Otro `app.id`, otra `version` u otro `world` | Deben ser iguales en los dos |
| En el mundo abierto no aparece nadie | A la cosa le falta `position`, o a `joinWorld`, `sight` | Pon los dos, en las mismas unidades |
| Dos ventanas del mismo navegador van, dos dispositivos no | Cada uno está en una red, y no hay STUN | Mira `GET /v1/ice`: la lista no debe estar vacía ([STUN y TURN](/es/guide/turn)) |
| Van todos menos uno | Su red bloquea UDP (una oficina, un colegio) | Los mensajes de sala le llegan igual. Para jugar en vivo necesita un [TURN en el puerto 443](/es/guide/turn) |
| `device_limit` o `tab_limit` | La cuenta está abierta en demasiados sitios | Cierra uno, o sube `maxDevices` o `maxTabsPerDevice` |
| `room_full` | No quedan plazas | [Tipos de sala y límites](/es/guide/rooms#lo-que-garantiza-el-hub) |
| Tardan uno o dos segundos en verse | Un hub PHP no tiene long-poll: el primer enlace espera a una consulta | Es normal; los siguientes van por quienes ya están enlazados |

## Se mueve a saltos

| Qué ves | Por qué | Qué hacer |
|---|---|---|
| Tu propio personaje espera | Es una cosa `shared` | Hazlo [`own`](/es/guide/things#cosas-propias-un-dueno): se mueve al momento |
| Los demás dan saltos | Su enlace es malo, o pasa por un TURN lejano | `world.net()` dice por dónde va y su ida y vuelta |
| Todo se para al ocultar la pestaña | Los navegadores frenan las páginas ocultas | Es normal: los demás siguen, y lo tuyo vuelve donde lo vieron |
| Lo que es de todos avanza a escalones | Dibujas un estado por tick | Suavízalo entre ticks: [Esconder la latencia](/es/guide/latency) |

## Cada pantalla enseña una cosa

| Qué ves | Por qué | Qué hacer |
|---|---|---|
| `state.… is NaN`, o `Cannot assign to read only property` | Una regla divide por cero, o cambia el estado que recibe | Devuelve un estado nuevo: [Determinismo y azar](/es/guide/determinism) |
| Salta `onDesync`, o se releva al líder una y otra vez | Una regla usa `Math.random`, la fecha o `Math.sin` | `ctx.random()`, el tick y [`dmath`](/es/guide/determinism) |
| Solo pasa entre una página vieja y otra nueva | Llevan reglas distintas | Sube `app.version` con cada cambio de las reglas |

## Lo que se gana no llega

| Qué ves | Por qué | Qué hacer |
|---|---|---|
| No hay nada en el libro, y sale un aviso en la consola | `committeeValuePerHour` es `0`, o el jugador ya llegó a él | [Quién puede firmar, y cuánto](/es/guide/proof-of-play) |
| Solo falla jugando a solas | Lo que da necesita al menos a dos personas | Usa [botín sellado](/es/guide/offline) para quien va solo |
| Llega, y aún no se puede intercambiar | Está retenido un minuto | `committeeHoldSeconds` |
| `provisional` es `true` | Hay menos gente de la que pide `importance` | Espera a que haya más, o baja `importance` |

## El hub rechaza

Cada rechazo es un `HubError` con un `code`. Los más habituales: `unauthorized` (vuelve a entrar), `rate_limited` (demasiadas peticiones; `retryAfter` dice cuánto esperar), `conflict` (alguien escribió antes: vuelve a leer), `insufficient`, `not_found`. [Todos, con su motivo](/es/packages/hub-api#errores).

## El micrófono, la cámara, el botón de instalar

Los navegadores solo los dan a páginas con `https`, o en `localhost`. Para probar con un móvil, publica la página o usa un túnel con certificado.

## Si sigue sin ir

Abre una [incidencia](https://github.com/serot-dev/mesh2play/issues) con la versión, el navegador, lo que dice la consola y lo que da `world.net()`. No pongas tokens, claves ni direcciones. Si es un fallo de seguridad, no abras una incidencia: escribe como dice [SECURITY.md](https://github.com/serot-dev/mesh2play/blob/main/SECURITY.md).
