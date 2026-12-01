---
description: "Chat de texto de igual a igual con el Chat de Mesh2Play: remitente real, límites de longitud y de spam, caracteres ocultos eliminados, tu filtro de palabras y silenciar."
---

# Chat entre jugadores

Chat de texto entre los jugadores con los que estás conectado, sin servidor de chat. Cada pantalla se protege a sí misma: comprueba cada mensaje que recibe antes de mostrarlo.

<Demo src="/demos/concepts/chat.html" code="examples/concepts/chat/main.ts" title="Chat entre jugadores" :height="500" />

## Qué enseña

- **`Chat`** sobre las mismas conexiones que el juego: `say` a todos en un canal, `whisper` a un solo jugador.
- **Comprobaciones en la pantalla que recibe**: el remitente lo pone la conexión (no se puede falsificar), de 1 a 280 caracteres, límites de spam y caracteres de control y de dirección eliminados.
- **Tu filtro**: aquí una lista de palabras mínima; devuelve `null` en `filter` para descartar el mensaje.
- **Moderación automática**: cada mensaje con una palabrota es un aviso para quien lo envía; al tercero, la pantalla lo silencia un minuto y le manda una notificación (`chat-muted`), para que sepa por qué nadie le responde.
- **Silenciar a mano**: dejar de ver a alguien, solo en tu pantalla. Es silencioso a propósito, como en la mayoría de juegos: avisar a alguien de que le has silenciado le invita a acosarte desde otra cuenta.
- **Mostrar el texto de forma segura**: los mensajes se añaden como texto, nunca como HTML.

## El código

`p.join()` conecta (mira el [primer ejemplo](/es/examples/concepts/move)); `new Chat({ links, filter })` hace el resto. `filter` también cuenta los avisos y llama a `autoMute`. `chat.onLine` entrega los mensajes que han pasado todas las comprobaciones; `chat.say` devuelve `false` cuando un mensaje no se envía (muy largo, muy rápido o nadie conectado).

<<< @/../examples/concepts/chat/main.ts

Los paneles, las cuentas y el hub dentro de la página salen de `examples/concepts/kit.ts`, un escenario para estos ejemplos que tu juego no necesita. Para ejecutarlo en tu ordenador: `npm ci && npm run build && node examples/browser/build.mjs` y abre `docs/public/demos/concepts/chat.html`.

## Pruébalo tú

- Envía siete mensajes muy rápido: tras una ráfaga de cinco, los demás se rechazan (`say` devuelve `false`).
- Haz que `filter` devuelva `null` para los mensajes con un enlace (`/https?:/`).
- Añade un segundo canal (`'party'`) y muéstralo en otro color.

## En tu juego

Lee [Chat](/es/recipes/chat) para los demás tipos: grupo, gremio, canales globales y mensajes a amigos desconectados, que guarda el hub.
