# Vault Plugin

> _A tooling plugin for my Obsidian knowledge management workflow._

This plugin is built primarily for personal use, but over time it may be published.

## Installation

**Prerequisites:** [Git](https://git-scm.com) and [Node.js](https://nodejs.org) `22.0+`.

1. Clone the repository and install dependencies:

   ```sh
   git clone https://github.com/cs-schmidt/vault-plugin.git
   cd vault-plugin
   npm install
   ```

2. Build the plugin into your vault's `plugins` folder:

   ```sh
   npm run build -- --output-path "<vault-path>/.obsidian/plugins"
   ```

   This builds the plugin folder within the provided path (See `npx webpack -h` for
   usage).

3. In Obsidian, open **Settings → Community Plugins** and select it.

## Development

To rebuild automatically into your vault on every change:

1. Rename `.env.example` to `.env` and point `OUT_DIR` to your vault's `plugins` folder.
2. Execute `npm run build:dev`.

## License

Released under the [MIT License](./LICENSE).

## Disclaimer

This plugin is built for my personal use on Linux: it is not thoroughly tested across all
operating systems and setups. The software is provided as is, and may break with updates.
