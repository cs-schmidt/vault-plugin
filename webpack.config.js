import { builtinModules } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import CopyPlugin from 'copy-webpack-plugin';
import CssMinimizerPlugin from 'css-minimizer-webpack-plugin';
import dotenv from 'dotenv';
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
 * Validates and emits `manifest.json`, routing all build assets into a `<manifest.id>/`
 * subfolder and halting emission in watch mode if the manifest becomes invalid or its
 * `id` changes.
 */
class ObsidianBuildFolderPlugin {
  constructor(manifestPath) {
    this.manifestPath = manifestPath;
    this.initialId = null;
  }

  apply(compiler) {
    compiler.hooks.thisCompilation.tap('ObsidianBuildFolderPlugin', (compilation) => {
      compilation.fileDependencies.add(this.manifestPath);

      compilation.hooks.processAssets.tap(
        {
          name: 'ObsidianBuildFolderPlugin',
          // Run after CopyPlugin & MiniCssExtractPlugin have added their assets
          stage: compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_OPTIMIZE_INLINE,
        },
        (assets) => {
          let manifest;
          try {
            // 1. Strip UTF-8 BOM from the string BEFORE calling JSON.parse()
            const raw = fs
              .readFileSync(this.manifestPath, 'utf-8')
              .replace(/^\uFEFF/, '');
            manifest = JSON.parse(raw);
          } catch (error) {
            if (error instanceof SyntaxError || error.code === 'ENOENT') {
              compilation.errors.push(
                new compiler.webpack.WebpackError(
                  `manifest could not be read: ${error.message}`,
                  { cause: error },
                ),
              );
              return;
            }
            throw error;
          }

          const validationResult = manifestSchema.validate(manifest, {
            abortEarly: false,
          });

          if (validationResult.error) {
            const issues = validationResult.error.details
              .map((issue) => `  - ${issue.message}`)
              .join('\n');

            compilation.errors.push(
              new compiler.webpack.WebpackError(`manifest is invalid:\n${issues}`),
            );
            return;
          }

          manifest = validationResult.value;

          // Capture the initial ID on the first valid compilation
          if (this.initialId === null) {
            this.initialId = manifest.id;
          } else if (manifest.id !== this.initialId) {
            compilation.errors.push(
              new compiler.webpack.WebpackError(
                [
                  `manifest's id property changed from "${this.initialId}" to "${manifest.id}"`,
                  'Restart the build, or revert the name',
                ].join('\n'),
              ),
            );
            return;
          }

          // Move every emitted asset into `<manifest.id>/<filename>`
          for (const filename of Object.keys(assets)) {
            if (!filename.startsWith(`${manifest.id}/`)) {
              compilation.renameAsset(filename, `${manifest.id}/${filename}`);
            }
          }

          // Emit the validated manifest.json into `<manifest.id>/manifest.json`
          compilation.emitAsset(
            `${manifest.id}/manifest.json`,
            new compiler.webpack.sources.RawSource(JSON.stringify(manifest, null, 2)),
          );
        },
      );
    });
  }
}

// Load environment variables from local env file
// NOTE: `dotenv.config()` does not overwrite pre-set environment variables by default.
const dotenvError = dotenv.config({ path: envFilePath, quiet: true }).error;
if (dotenvError && dotenvError.code !== 'ENOENT')
  console.warn(`Warning: Failed to load existing env file: ${dotenvError.message}`);

// Define config
export default (_, argv) => {
  return {
    context: rootDir,
    entry: './src/main.js',
    output: {
      path: resolveOutDir(argv),
      filename: SCRIPT_BUNDLE_NAME,
      library: { type: 'commonjs2' },
    },
    mode: argv.mode,
    target: 'browserslist',
    devtool: argv.mode === 'development' ? 'inline-source-map' : false,
    externals: [
      // NOTE: Externals source: https://github.com/obsidianmd/obsidian-sample-plugin.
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
    module: {
      rules: [
        {
          test: /\.m?js$/i,
          exclude: /node_modules/,
          use: {
            loader: 'babel-loader',
            options: {
              presets: ['@babel/preset-env'],
              plugins: [
                ['polyfill-corejs3', { method: 'usage-pure', version: 'core-js@3.51' }],
              ],
            },
          },
          resolve: { fullySpecified: false },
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
    plugins: [
      ...(argv.mode === 'development'
        ? [
            new CopyPlugin({
              patterns: [{ from: '.hotreload', noErrorOnMissing: true }],
            }),
          ]
        : []),
      new MiniCssExtractPlugin({ filename: STYLES_BUNDLE_NAME }),
      new ObsidianBuildFolderPlugin(manifestPath),
    ],
    optimization: {
      minimizer: [
        '...',
        // NOTE: css-minimizer-webpack-plugin only works with certain devtool values.`
        new CssMinimizerPlugin(),
      ],
      emitOnErrors: false,
    },
  };
};

// ============================================================================

/** Helper to resolve the `output.path` in a Webpack config. */
function resolveOutDir(argv) {
  const outDir = (argv?.outputPath || process.env.OUT_DIR || 'dist').trim();
  return path.resolve(expandTilde(outDir));
}

/** Expands leading `~` in a path string, if present. */
function expandTilde(value) {
  if (value === '~') return os.homedir();
  if (value.startsWith('~/') || value.startsWith('~\\'))
    return path.join(os.homedir(), value.slice(2));
  return value;
}
