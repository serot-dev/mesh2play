---
description: "Amigos, bloqueos, grupos y gremios con el hub de Mesh2Play: solicitudes que esperan a un amigo desconectado, mensajes guardados 30 días, un grupo con su propia sala y un gremio con su propio chat."
---

# Amigos, grupos y gremios

Solicitudes de amistad, bloqueos, un grupo con su chat y su sala, y un gremio con su chat. Los guarda el hub, así que están en todos los dispositivos y esperan a un amigo que no está conectado.

<Demo src="/demos/concepts/social.html" code="examples/concepts/social/main.ts" title="Amigos, grupos y gremios" :height="1380" />

## Qué enseña

- **Amigos** (`requestFriend`, `friends`, `removeFriend`): una solicitud espera como `pending_in` hasta que se acepta (pedirla de vuelta la acepta) o se rechaza. Solo los amigos pueden enviarte mensajes o invitarte.
- **Bloquear** (`blockFriend`): un jugador bloqueado te ve exactamente como una cuenta desconocida (`not_found`), así que no puede saber que lo bloqueaste; sus mensajes no aparecen en los tuyos.
- **Un grupo** (`createParty`, `inviteToParty`, `joinParty`): un líder 👑, hasta 4 aquí, su propio chat y su propia `room` para conectarse (los 3 pasos del primer ejemplo) y para entrar juntos en la cola de una partida (`findMatch(…, { party: true })`).
- **Un gremio** (`createGuild`, `joinGuild`): un club duradero con un nombre único (3–24 letras, números, espacios) y su propio chat. Aquí la invitación es un mensaje privado con el id del gremio.
- **Mensajes** (`sendMessage`, `sendPartyMessage`, `sendGuildMessage`, `messages`): se guardan hasta que se leen (30 días), 500 caracteres, 30 por minuto; se leen con un cursor para que cada uno llegue una vez.

## El código

Los jugadores que se encuentran en la sala se dicen su id de cuenta (en un juego: encontrados en el mundo, en una partida o en una clasificación; el id de cuenta es el código de amigo). `refresh` lee cada segundo amigos, grupo, gremio y mensajes nuevos y los dibuja; cada botón es una llamada al hub.

<<< @/../examples/concepts/social/main.ts

Los paneles, las cuentas y el hub dentro de la página salen de `examples/concepts/kit.ts`, un escenario para estos ejemplos que tu juego no necesita. Para ejecutarlo en tu ordenador: `npm ci && npm run build && node examples/browser/build.mjs` y abre `docs/public/demos/concepts/social.html`.

## Pruébalo tú

- Haz a Ben líder del grupo: `hub.promoteInParty(idDeBen)`.
- Mete al grupo en la cola de una partida: `hub.findMatch('dungeon:crypt', 4, skill, { party: true })`.
- Abre un canal público: `hub.sendChannelMessage('global', texto)` y `hub.messages(cursor, ['global'])`.

## En tu juego

Lee [Salas con amigos](/es/recipes/rooms) (invitaciones a una sala, solo de amigos) y [Emparejamiento](/es/recipes/matchmaking) (grupos que entran juntos en la cola, bloqueos respetados). Para un chat entre jugadores de la misma sala, el [ejemplo de chat](/es/examples/concepts/chat) va de jugador a jugador con un filtro.
