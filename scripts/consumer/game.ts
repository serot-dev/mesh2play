// Mesh2Play — developed by Serot.Dev — MIT License
// The smallest game: what its players download (check-packages.mjs weighs it).
import { joinWorld, own } from 'mesh2play';
const dot = own<{ x: number }, number>({ idle: 0, spawn: () => ({ x: 0 }), step: (d, dx) => ({ x: d.x + dx }) });
void joinWorld({ hub: 'https://hub.example', game: { id: 'dot', version: '1' }, things: { dot } }).then((world) => world.move(1));
