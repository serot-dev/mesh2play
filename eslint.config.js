// Mesh2Play — developed by Serot.Dev — MIT License
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['**/dist/**', 'docs/.vitepress/cache/**', 'docs/.vitepress/dist/**', 'docs/api/**', 'node_modules/**', 'examples/browser/dist/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      // Forbidden in simulation code: it breaks determinism.
      'no-restricted-properties': ['error',
        { object: 'Math', property: 'random', message: 'Use Rng from @mesh2play/core (deterministic).' }],
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  { files: ['**/*.mjs'], languageOptions: { globals: { console: 'readonly', process: 'readonly' } } },
  {
    // Outside the simulation (transports, tests, examples) Math.random is allowed.
    files: ['packages/weave/src/transport/**', '**/test/**', 'examples/**'],
    rules: { 'no-restricted-properties': 'off' },
  },
);
