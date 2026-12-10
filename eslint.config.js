import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'coverage'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.{ts,tsx}'],
    languageOptions: { ecmaVersion: 2022, globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    // Only the classic hooks rules. eslint-plugin-react-hooks 7 also ships React Compiler rules (set-state-in-effect,
    // globals, ...): the module-level memo caches in store/usePlanSeries.ts and the reset-state effects are deliberate.
    rules: { 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'warn' },
  },
  {
    // The Node scripts and config files (plain JavaScript).
    extends: [js.configs.recommended],
    files: ['**/*.{mjs,cjs}'],
    languageOptions: { ecmaVersion: 2022, globals: globals.node },
  },
);
