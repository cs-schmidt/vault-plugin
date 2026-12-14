import path from 'node:path';

import { includeIgnoreFile } from '@eslint/compat';
import eslintJs from '@eslint/js';
import { defineConfig } from 'eslint/config';
import eslintObsidian from 'eslint-plugin-obsidianmd';
import globals from 'globals';

const ignoreFilePath = path.join(import.meta.dirname, '.lintignore');
const lintingTargets = {
  config: '*.{js,ts}',
  source: 'src/**/*.ts',
};

export default defineConfig([
  includeIgnoreFile(ignoreFilePath),

  // Global
  {
    files: Object.values(lintingTargets),
    extends: [eslintJs.configs.recommended],
  },

  // Source
  {
    files: [lintingTargets.source],
    extends: [eslintObsidian.configs.recommended],
    languageOptions: {
      globals: globals.browser,
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },

  // Config
  {
    files: [lintingTargets.config],
    languageOptions: { globals: globals.node },
  },
]);
