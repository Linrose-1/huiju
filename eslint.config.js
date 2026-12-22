import js from '@eslint/js'
import pluginVue from 'eslint-plugin-vue'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', '**/uni_modules/**', '**/.codex-runtime-logs/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...pluginVue.configs['flat/recommended'],
  {
    files: ['apps/miniapp/test/**/*.mjs', 'infra/deploy/community-showcase/*.mjs'],
    languageOptions: { globals: { URL: 'readonly', structuredClone: 'readonly', console: 'readonly', process: 'readonly', Buffer: 'readonly' } },
  },
  {
    files: ['docs/资源/youjudian-logo-v2/**/*.cjs'],
    languageOptions: { sourceType: 'commonjs', globals: { require: 'readonly', __dirname: 'readonly', console: 'readonly' } },
    rules: { '@typescript-eslint/no-require-imports': ['error', { allow: ['^node:', '(^|/)sharp$'] }] },
  },
  {
    files: ['**/*.vue'],
    languageOptions: { parserOptions: { parser: tseslint.parser } },
  },
  {
    files: ['apps/miniapp/src/**/*.vue'],
    languageOptions: { globals: { console: 'readonly', uni: 'readonly' } },
  },
  {
    files: ['apps/miniapp/src/pages/**/*.vue'],
    rules: {
      'vue/multi-word-component-names': 'off',
      'vue/singleline-html-element-content-newline': 'off',
    },
  },
)
