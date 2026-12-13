// Mesh2Play — developed by Serot.Dev — MIT License
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const pkgs = ['core', 'ecs', 'world', 'rules', 'sync', 'net', 'trust', 'auth', 'hub', 'mesh', 'client', 'sdk', 'verified'];
const src = (path: string) => fileURLToPath(new URL(`./packages/${path}`, import.meta.url));

export default defineConfig({
  resolve: {
    // Tests run against the source directly, without building.
    alias: [
      { find: /^@mesh2play\/hub\/iap$/, replacement: src('hub/src/iap.ts') },
      ...pkgs.map((p) => ({ find: new RegExp(`^@mesh2play/${p}$`), replacement: src(`${p}/src/index.ts`) })),
      { find: /^mesh2play$/, replacement: src('mesh2play/src/index.ts') },
    ],
  },
  test: {
    include: ['packages/*/test/**/*.test.ts', 'projects/*/test/**/*.test.ts'],
    coverage: { include: ['packages/*/src/**'], reporter: ['text', 'html'] },
  },
});
