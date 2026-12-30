---
description: "Chat con Mesh2Play: la sala, los que están cerca, susurros, mensajes a amistades y al gremio, con limpieza, límites y bloqueos."
---
# Chat

Chat de texto entre los jugadores a los que estás conectado: la sala, el grupo, los jugadores de alrededor. Las líneas van de jugador a jugador, sin servidor, y la pantalla de cada jugador se protege sola.

```ts
import { Chat } from '@mesh2play/weave';

const chat = new Chat({
  links,                                         // los mismos PeerLinks que el juego
  blocked: (key) => clavesBloqueadas.has(key),   // p. ej. de game.hub.friends()
  filter: (text) => (esAbusivo(text) ? null : limpiarPalabrotas(text)), // las reglas de tu juego
});
chat.onLine((l) => ui.addLine(nombreDe(l.from), l.channel, l.text));

chat.say('party', 'tiramos en 3');  // todos los conectados, en un canal con el nombre que quieras
chat.whisper(claveAmigo, 'vuelvo'); // un solo jugador
chat.mute(clavePesada);             // deja de mostrar a alguien
```

Cada línea que llega a `onLine` ha pasado estas comprobaciones en tu pantalla:

| Comprobación | Por defecto |
|---|---|
| Remitente | lo sella la conexión, nunca se toma del mensaje |
| Longitud | 1–280 caracteres (`maxLength`), sin espacios sobrantes |
| Caracteres de control y de dirección | se cambian por espacios: nadie finge una segunda línea («SISTEMA: has ganado…») ni da la vuelta al texto |
| Inundación | una ráfaga de 5 y después 20 líneas por minuto por remitente (`perMinute`) |
| Susurros | solo cuenta como susurro una línea enviada únicamente a ti |
| Silenciados, bloqueados, tu filtro | se descartan |

Los canales son solo nombres: `'say'`, `'party'`, `'trade'`, `'guild'`. Quién está conectado decide quién lo oye: en el mundo abierto cada jugador se enlaza con los de alrededor, así que `say` es el chat local.

<Drawing name="chat" />

## Qué chat para qué juego

Elige los que necesite tu juego; cada uno son unas pocas líneas.

| Chat | Cómo | Llega a |
|---|---|---|
| Local / decir | `chat.say('say', …)` por los enlaces con los jugadores de alrededor | quien esté conectado (en el mundo abierto: los jugadores cercanos) |
| Grupo (party) | `chat.say('party', …)` en la sala del grupo, o `sendPartyMessage` | el grupo, también los miembros no conectados contigo |
| Gremio (clan) | `sendGuildMessage` | todos los miembros, conectados ahora o más tarde |
| Global, comercio, buscar grupo | `sendChannelMessage('global', …)` | todos los que leen ese canal (`messages(cursor, ['global'])`) |
| Susurro | `chat.whisper(clave, …)`, o `sendMessage(idAmigo, …)` si está desconectado | un jugador |

Los canales públicos del hub son una opción del hub: `chatChannels: ['global', 'trade', 'lfg']` (Node) o `'chat_channels' => […]` (PHP); `['global']` por defecto, `[]` para ninguno. Los mensajes del hub se leen consultando (`messages`, cada pocos segundos mientras el chat está abierto), así que un hosting pequeño los aguanta: una petición por ventana de chat abierta cada pocos segundos.

## Mensajes que esperan: a amigos y a tu gremio

Para un amigo desconectado, o para tu gremio en cualquier parte del mundo, el hub guarda el mensaje hasta que se lee:

```ts
await game.hub!.sendMessage(idAmigo, 'bien jugado, ¿revancha mañana?');
await game.hub!.sendGuildMessage('banda a las 21:00');

let cursor = 0;                                   // guárdalo entre consultas (p. ej. cada 30 s, o al entrar)
const { messages, cursor: siguiente } = await game.hub!.messages(cursor);
for (const m of messages) ui.addLine(nombreDe(m.from), m.guild ? 'gremio' : 'susurro', m.text);
cursor = siguiente;
```

Las reglas, iguales en los dos hubs: solo a amigos (cualquier otro responde `not_found`, así que nadie llena de mensajes a desconocidos) o a tu propio gremio; 1–500 caracteres, con la misma limpieza que `Chat`; 30 por minuto por remitente; cada buzón guarda sus 200 mensajes más nuevos durante 30 días. Un bloqueo acaba con la amistad, así que también corta los mensajes. Forman parte de la exportación de datos del jugador y se borran con la cuenta.

## Un chat ligero: `ChatInbox`

El chat nunca toca la latencia del juego: el juego va de igual a igual, y el chat son unas pocas peticiones HTTP pequeñas al hub, aparte. Lo que sí puede hacer el chat es cargar el hub, si cada jugador lee los mensajes cada pocos segundos. `ChatInbox` lee solo cuando hay novedades:

```ts
import { ChatInbox, HubSignaler } from '@mesh2play/weave';

const signaler = new HubSignaler({ hub: game.hub!, room, peer: yo, mailHints: true });
const buzon = new ChatInbox({ hub: game.hub!, signaler, channels: ['global'], onMessages: (ms) => ui.add(ms) });

ui.alAbrirChat(() => buzon.open());     // lee ya, luego cada 3 s, frenando hasta 30 s si hay calma
ui.alCerrarChat(() => buzon.close());   // cerrado: ninguna petición
ui.alEnviar(() => buzon.activity());    // alguien habla: otra vez cada 3 s
```

- **Cerrado:** ninguna petición propia. La consulta que el juego ya hace para la señalización trae `mail`, el id del mensaje más nuevo para este jugador, su gremio o su grupo. Cuando crece, el buzón trae una vez las líneas privadas (un susurro sigue apareciendo).
- **Abierto:** consulta con espera creciente, 3 s mientras la gente habla, doblando hasta 30 s cuando el canal está en calma. Los canales públicos solo se leen con el chat abierto.
- Activa `mailHints` en el señalizador de la sala donde está el jugador, no en todos: cuesta al hub PHP una consulta pequeña por consulta de señalización. Los edge hubs nunca envían `mail`.

| Estado del chat | Peticiones extra al hub por jugador y minuto |
|---|---|
| Cerrado | 0 (solo una lectura cuando llega un mensaje privado) |
| Abierto, canal con actividad | 20 |
| Abierto, canal en calma | 2 |

## Lo que construyes tú

La ventana del chat, los nombres y colores, el filtro de palabras y la moderación (un botón «denunciar» puede enviar la línea a tu propio endpoint con [`extraRoutes`](/es/guide/hub-settings#opciones-en-los-dos-hubs)).

## Pruébalo

<Demo src="/demos/concepts/chat.html" title="Chat, con alguien que lo inunda" code="examples/concepts/chat/main.ts" />

Y amistades, invitaciones y bloqueos:

<Demo src="/demos/concepts/social.html" title="Amistades y bloqueos" code="examples/concepts/social/main.ts" />

## Si algo falla, y qué sigue

- `not_found` al escribir a alguien: no sois amigos, o uno bloqueó al otro.
- Sigue con [la voz](/es/guide/voice) y [la moderación](/es/guide/operations#moderacion).
