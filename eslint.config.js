import path from 'node:path';

import { includeIgnoreFile } from '@eslint/compat';
import eslintJs from '@eslint/js';
import { defineConfig } from 'eslint/config';
import eslintObsidian from 'eslint-plugin-obsidianmd';
import globals from 'globals';

const lintedPaths = {
  config: '*.{js,mjs,cjs}',
  source: 'src/**/*.{js,mjs,cjs}',
};
const ignoreFilePath = path.join(import.meta.dirname, '.lintignore');

export default defineConfig([
  includeIgnoreFile(ignoreFilePath),

  // Global options
  {
    files: Object.values(lintedPaths),
    extends: [eslintJs.configs.recommended],
  },

  // Source code options
  {
    files: [lintedPaths.source],
    extends: [eslintObsidian.configs.recommended],
  },

  // Config file options
  {
    files: [lintedPaths.config],
    languageOptions: {
      globals: globals.node,
    },
  },
]);
