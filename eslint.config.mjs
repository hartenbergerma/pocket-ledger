// The community directory's review runs eslint-plugin-obsidianmd's recommended
// config; starting from it makes `yarn lint` report what the review reports.
// It needs Node 20.19 or newer: `npx -p node@22 yarn lint`.
import obsidianmd from 'eslint-plugin-obsidianmd';
import simpleImportSort from 'eslint-plugin-simple-import-sort';
import { defineConfig, globalIgnores } from 'eslint/config';

export default defineConfig([
  globalIgnores([
    'main.js',
    'grammar/ledger.ts',
    'yarn',
    'yarn-cache',
    'rollup.config.js',
    'scripts',
    'jest.config.js',
    'babel.config.json',
    'eslint.config.mjs',
  ]),
  ...obsidianmd.configs.recommended,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  // House rules, carried over from the former .eslintrc.js.
  {
    files: ['**/*.{ts,tsx}'],
    plugins: { 'simple-import-sort': simpleImportSort },
    rules: {
      '@typescript-eslint/array-type': 'error',
      '@typescript-eslint/consistent-type-assertions': 'error',
      '@typescript-eslint/consistent-type-definitions': 'error',
      '@typescript-eslint/explicit-function-return-type': [
        'error',
        { allowExpressions: true },
      ],
      '@typescript-eslint/explicit-member-accessibility': [
        'error',
        {
          accessibility: 'explicit',
          overrides: {
            accessors: 'explicit',
            constructors: 'off',
            parameterProperties: 'explicit',
          },
        },
      ],
      '@typescript-eslint/member-ordering': [
        'error',
        {
          default: [
            'public-static-field',
            'protected-static-field',
            'private-static-field',
            'public-static-method',
            'protected-static-method',
            'private-static-method',
            'public-instance-field',
            'protected-instance-field',
            'private-instance-field',
            'constructor',
            'public-instance-method',
            'protected-instance-method',
            'private-instance-method',
          ],
        },
      ],
      '@typescript-eslint/naming-convention': [
        'error',
        {
          selector: 'variable',
          format: ['camelCase', 'PascalCase', 'snake_case', 'UPPER_CASE'],
          leadingUnderscore: 'allow',
        },
        { selector: 'typeLike', format: ['PascalCase'] },
        { selector: 'enumMember', format: ['PascalCase'] },
      ],
      '@typescript-eslint/no-extraneous-class': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/no-shadow': 'error',
      '@typescript-eslint/no-this-alias': [
        'error',
        { allowDestructuring: true },
      ],
      '@typescript-eslint/no-unnecessary-boolean-literal-compare': 'error',
      '@typescript-eslint/prefer-function-type': 'error',
      '@typescript-eslint/prefer-readonly': 'error',
      'arrow-body-style': ['error', 'as-needed'],
      curly: ['error', 'multi-line'],
      eqeqeq: 'error',
      'no-caller': 'error',
      'no-cond-assign': ['error', 'always'],
      'no-else-return': 'error',
      'no-new-wrappers': 'error',
      'no-param-reassign': 'error',
      'no-restricted-globals': [
        'error',
        'length',
        'name',
        {
          name: 'isFinite',
          message: 'Use the more strict Number.isFinite.',
        },
        {
          name: 'isNaN',
          message: 'Use the more strict Number.isNaN.',
        },
      ],
      'no-restricted-properties': [
        'error',
        {
          property: 'bind',
          message: 'Native? Use an arrow function. jQuery? Use .on()',
        },
      ],
      'no-self-compare': 'error',
      'no-sequences': 'error',
      'no-template-curly-in-string': 'error',
      'no-throw-literal': 'error',
      'object-shorthand': 'error',
      'one-var': ['error', 'never'],
      'prefer-const': ['error', { destructuring: 'all' }],
      'prefer-object-spread': 'error',
      radix: 'error',
      // One group, sorted by path: relative imports first, then packages.
      'simple-import-sort/imports': ['error', { groups: [['^\\u0000'], ['']] }],
    },
  },
  {
    files: ['package.json'],
    rules: {
      // moment is only a dev dependency, for its types and for the tests; the
      // plugin itself uses the copy Obsidian bundles (window.moment).
      'depend/ban-dependencies': ['error', { allowed: ['moment'] }],
    },
  },
  {
    files: ['tests/**'],
    rules: {
      // Obsidian provides moment at runtime; the tests provide it themselves.
      '@typescript-eslint/no-restricted-imports': 'off',
    },
  },
]);
