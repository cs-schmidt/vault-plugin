/**
 * @fileoverview Composition root of the plugin.
 *
 * Defines the Obsidian plugin and receives `app` from the host: Obsidian's
 * context object, which exposes services such as the vault and workspace.
 *
 * Wires the codebase's modules together, passing each one what it needs through
 * dependency injection. Feature logic belongs in those modules, not here.
 */

import { Plugin } from 'obsidian';

export default class VaultPlugin extends Plugin {
  override onload() {}

  override onunload() {}
}
