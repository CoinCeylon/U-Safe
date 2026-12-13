import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  {
    ignores: [
      'node_modules/**',
      'eslint.config.js',
      '**/vitest.config.ts',
      'apps/web/*.config.js',
      '**/dist/**',
      '**/build/**',
      '**/coverage/**',
      '**/managed/**',
      '**/*.d.ts',
      'scripts/demo-seed.ts',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        project: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
    },
  },
  prettier,
);
