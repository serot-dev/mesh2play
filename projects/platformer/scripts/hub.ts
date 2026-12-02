// Mesh2Play — developed by Serot.Dev — MIT License
// A hub for playing on your own network. Run it next to `npm run dev`: the Vite server passes /v1 on
// to it, so the game and the hub share one address and no cross-origin setup is needed. Then open
// http://<this computer's address>:5173/?hub=http://<this computer's address>:5173 on every device
// (the page shows the link to share). It keeps everything in memory: fine for trying the game; a
// real game uses a hosted hub.
import { createServer } from 'node:http';
import { createHub, toNodeHandler } from '@mesh2play/hub';

const port = Number(process.env.PORT ?? 8080);
const hub = createHub({
  secret: process.env.HUB_SECRET ?? crypto.randomUUID() + crypto.randomUUID(),
  bcryptCost: 8,
});
const server = createServer(toNodeHandler(hub.fetch));
server.requestTimeout = 30_000;
server.headersTimeout = 10_000;
server.listen(port, () => console.log(`hub on http://localhost:${port}/v1/health`));
