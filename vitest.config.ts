// Mesh2Play — developed by Serot.Dev — MIT License
import { defineConfig } from 'vitest/config';
import { viteAliases } from './scripts/sources.mjs';

// Node 20 has no Map.groupBy, which vitest's report of a failed test uses: without it a failure on
// Node 20 showed only "Map.groupBy is not a function", not what failed.
if (!('groupBy' in Map)) {
  const groupBy = <K, T>(items: Iterable<T>, key: (item: T, i: number) => K) => {
    const out = new Map<K, T[]>();
    let i = 0;
    for (const item of items) {
      const k = key(item, i++);
      const list = out.get(k);
      if (list) list.push(item);
      else out.set(k, [item]);
    }
    return out;
  };
  Object.defineProperty(Map, 'groupBy', { value: groupBy, configurable: true, writable: true });
}

export default defineConfig({
  resolve: {
    // Tests run against the source directly, without building.
    alias: viteAliases(),
  },
  test: {
    include: ['packages/*/test/**/*.test.ts', 'examples/*/test/**/*.test.ts', 'projects/*/test/**/*.test.ts'],
    // The simulations are seeded, and slow on a busy machine: how fast it is must not decide a test.
    testTimeout: 30_000,
    coverage: { include: ['packages/*/src/**'], reporter: ['text', 'html'] },
  },
});
