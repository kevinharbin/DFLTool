import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', 'docs/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['packages/app/src/**/*.{js,ts}', 'packages/art/src/**/*.js'],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    files: ['packages/*/bin/**/*.ts', '*.config.{js,ts}', 'packages/art/*.mjs'],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    // The art renderer's page code, run inside the browser it drives.
    files: ['packages/art/*.mjs'],
    languageOptions: { globals: { window: 'readonly' } },
  },
);
