import js from '@eslint/js';
import globals from 'globals';
import hooks from 'eslint-plugin-react-hooks';

export default [
  { ignores: ['web/dist'] },
  js.configs.recommended,
  { files: ['server/**', 'scripts/**', 'tests/**', '*.js'], languageOptions: { globals: globals.node } },
  {
    files: ['web/src/**'],
    ...hooks.configs.flat.recommended,
    languageOptions: { globals: globals.browser, parserOptions: { ecmaFeatures: { jsx: true } } },
    rules: { ...hooks.configs.flat.recommended.rules, 'no-unused-vars': ['error', { varsIgnorePattern: '^[A-Z_]' }] },
  },
];
