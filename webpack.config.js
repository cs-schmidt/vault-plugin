import { builtinModules } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import CopyPlugin from 'copy-webpack-plugin';
import CssMinimizerPlugin from 'css-minimizer-webpack-plugin';
import { configDotenv } from 'dotenv';
import Joi from 'joi';
import MiniCssExtractPlugin from 'mini-css-extract-plugin';

const SCRIPT_BUNDLE_NAME = 'main.js';
const STYLES_BUNDLE_NAME = 'styles.css';

// Define Path variables
const rootDir = import.meta.dirname;
const envFilePath = path.join(rootDir, '.env');
const manifestPath = path.join(rootDir, 'manifest.json');

// Define manifest schema
const manifestVersionRegex = /^\d+\.\d+\.\d+$/;
const manifestSchema = Joi.object({
  id: Joi.string()
    .pattern(/^[a-z-]+$/)
    .required()
    .messages({
      'string.pattern.base': '"id" can only consist of lowercase letters and hyphens.',
    }),
  name: Joi.string()
    .pattern(/^[a-z0-9]+(?:[- ][a-z0-9]+)*$/i)
    .required()
    .messages({
      'string.pattern.base':
        '"name" must be a chain of alphanumeric segments joined by hyphens or spaces.',
    }),
  description: Joi.string().required(),
  version: Joi.string().pattern(manifestVersionRegex).required(),
  minAppVersion: Joi.string().pattern(manifestVersionRegex).required(),
  isDesktopOnly: Joi.boolean().required(),
  author: Joi.string(),
  authorUrl: Joi.string().uri({ scheme: ['http', 'https'] }),
  fundingUrl: Joi.string().uri({ scheme: ['http', 'https'] }),
});

/**
 * Validates and emits `manifest.json` and assets to `<manifest.id>/`. Halts
 * watch mode if the manifest becomes invalid or its `id` changes.
 */
class ObsidianBuildFolderPlugin {
  constructor() {
    this.folderName = null;
  }

  apply(compiler) {
    const { name: pluginName } = this.constructor;
    const { Compilation, WebpackError, sources } = compiler.webpack;

    compiler.hooks.thisCompilation.tap(pluginName, (compilation) => {
      compilation.fileDependencies.add(manifestPath);

      const fail = (message, options) =>
        compilation.errors.push(new WebpackError(message, options));

      compilation.hooks.processAssets.tap(
        {
          name: pluginName,
          // Rename once all assets exist, before hashing and compression
          stage: Compilation.PROCESS_ASSETS_STAGE_SUMMARIZE,
        },
        (assets) => {
          // Parse manifest body
          let manifest;
          try {
            // JSON.parse rejects a UTF-8 BOM, ensure it's stripped
            manifest = JSON.parse(
              fs.readFileSync(manifestPath, 'utf-8').replace(/^\uFEFF/, ''),
            );
          } catch (error) {
            if (!(error instanceof SyntaxError) && error.code !== 'ENOENT') throw error;
            return fail(`Could not read ${manifestPath}: ${error.message}`, {
              cause: error,
            });
          }

          // Validate manifest content
          const validation = manifestSchema.validate(manifest, { abortEarly: false });
          if (validation.error) {
            const issues = validation.error.details
              .map((issue) => `   - ${issue.message}`)
              .join('\n');
            return fail(`Invalid manifest:\n${issues}`);
          }
          manifest = validation.value;

          // Check if eventual folder name changed
          if (this.folderName == null) this.folderName = validation.value.id;
          if (manifest.id !== this.folderName)
            return fail(
              `Manifest id changed from "${this.folderName}" to "${manifest.id}"\n` +
                'Restart the build, or revert the id',
            );

          // Move assets under `<manifest.id>/`
          for (const filename of Object.keys(assets)) {
            if (!filename.startsWith(`${manifest.id}/`))
              compilation.renameAsset(filename, `${manifest.id}/${filename}`);
          }

          // Emit manifest
          compilation.emitAsset(
            `${manifest.id}/manifest.json`,
            new sources.RawSource(JSON.stringify(manifest, null, 2)),
          );
        },
      );
    });
  }
}

// Load environment variables from local env file
// NOTE: `dotenv.config()` doesn't overwrite pre-set environment variables by
//       default.
const dotenvError = configDotenv({ path: envFilePath, quiet: true }).error;
if (dotenvError && dotenvError.code !== 'ENOENT')
  console.warn(`Warning: Failed to load existing env file: ${dotenvError.message}`);

// Define config
export default (_, { mode, outputPath }) => {
  const isProd = mode === 'production';

  return {
    mode,
    target: 'browserslist',
    devtool: isProd ? false : 'inline-source-map',

    context: rootDir,
    entry: './src/main.ts',
    output: {
      path: resolveOutDir(outputPath),
      filename: SCRIPT_BUNDLE_NAME,
      library: { type: 'commonjs2' },
    },

    resolve: { extensions: ['.ts', '.tsx', '.js'] },
    module: {
      rules: [
        {
          test: /\.ts(x)?$/,
          exclude: /node_modules/,
          use: [
            {
              loader: 'babel-loader',
              options: {
                presets: [
                  ['@babel/preset-react', { runtime: 'automatic', development: !isProd }],
                  '@babel/preset-env',
                ],
                plugins: [
                  ['polyfill-corejs3', { method: 'usage-pure', version: '3.51' }],
                ],
              },
            },
            {
              loader: 'ts-loader',
              options: {
                // compilerOptions: { jsx: 'preserve' },
                onlyCompileBundledFiles: true,
              },
            },
          ],
        },

        {
          test: /\.css$/i,
          use: [
            MiniCssExtractPlugin.loader,
            'css-loader',
            {
              loader: 'postcss-loader',
              options: {
                postcssOptions: {
                  plugins: ['postcss-preset-env'],
                },
              },
            },
          ],
        },
      ],
    },
    externals: [
      // Obsidian externals: https://github.com/obsidianmd/obsidian-sample-plugin
      'obsidian',
      'electron',
      '@codemirror/autocomplete',
      '@codemirror/collab',
      '@codemirror/commands',
      '@codemirror/language',
      '@codemirror/lint',
      '@codemirror/search',
      '@codemirror/state',
      '@codemirror/view',
      '@lezer/common',
      '@lezer/highlight',
      '@lezer/lr',
      ...builtinModules,
    ],

    plugins: [
      ...(isProd
        ? []
        : [
            new CopyPlugin({
              patterns: [{ from: '.hotreload', noErrorOnMissing: true }],
            }),
          ]),
      new MiniCssExtractPlugin({ filename: STYLES_BUNDLE_NAME }),
      new ObsidianBuildFolderPlugin(),
    ],

    optimization: {
      minimizer: [
        '...',
        // NOTE: css-minimizer-webpack-plugin only works with certain devtool values.
        new CssMinimizerPlugin(),
      ],
      emitOnErrors: false,
    },
  };
};

// =============================================================================

/** Helper to resolve the `output.path` in a Webpack config. */
function resolveOutDir(outputPath) {
  const outDir = (outputPath || process.env.OUT_DIR || 'dist').trim();
  return path.resolve(expandTilde(outDir));
}

/** Expands leading `~` in a path string, if present. */
function expandTilde(rawPath) {
  if (rawPath === '~') return os.homedir();
  if (rawPath.startsWith('~/') || rawPath.startsWith('~\\'))
    return path.join(os.homedir(), rawPath.slice(2));
  return rawPath;
}
