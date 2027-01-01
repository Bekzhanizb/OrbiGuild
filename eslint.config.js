import { builtinModules } from 'node:module';
import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const nodeModules = [...new Set(builtinModules.flatMap((name) => [name, `node:${name}`]))];

export default [
  { ignores: ['**/dist/**', '**/node_modules/**', '**/coverage/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{js,mjs,ts,tsx}'],
    languageOptions: { globals: globals.node },
  },
  {
    // SQLite stays behind one package: node:sqlite is still a release candidate in Node 24.
    files: ['apps/runner/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', 'sqlite', 'node:sqlite'] },
  },
  {
    files: ['apps/web/src/**/*.{ts,tsx}', 'packages/{contracts,core}/src/**/*.ts'],
    languageOptions: {
      globals: {
        ...Object.fromEntries(Object.keys(globals.node).map((name) => [name, 'off'])),
        ...globals.browser,
      },
    },
    rules: {
      'no-restricted-imports': ['error', {
        paths: nodeModules,
        patterns: ['node:*', '@orbiguild/runner', '@orbiguild/runner/*', '@orbiguild/storage', '@orbiguild/storage/*'],
      }],
      'no-restricted-globals': ['error', 'process', 'Buffer', 'require', '__dirname', '__filename'],
    },
  },
];
