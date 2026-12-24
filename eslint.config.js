import js from '@eslint/js';
import globals from 'globals';
import hooks from 'eslint-plugin-react-hooks';
import a11y from 'eslint-plugin-jsx-a11y';
import ts from 'typescript-eslint';

export default ts.config(
  {
    ignores: ['legacy/**', 'docs/**', '**/dist/**', '**/release/**', '**/.wrangler/**', 'playwright-report/**', 'test-results/**', '.claude/**'],
  },
  js.configs.recommended,
  ...ts.configs.recommended,
  {
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': 'error',
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },
  {
    files: ['**/*.tsx'],
    ...a11y.flatConfigs.recommended,
  },
  {
    files: ['packages/ui/**/*.{ts,tsx}', 'apps/web/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': hooks },
    rules: { 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': ['error', { additionalHooks: '(useLive)' }] },
  },
  {
    // core, sync and ai must run anywhere: no React, no UI.
    files: ['packages/{core,sync,ai}/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: ['react', 'react-*', '@uninote/ui', '@uninote/ui/*', '@uninote/web*'] }],
    },
  },
  {
    files: ['**/*.mjs', 'e2e/**', 'apps/desktop/**', '**/build.mjs'],
    rules: { 'no-console': 'off' },
  },
);
