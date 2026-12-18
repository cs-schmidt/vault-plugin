/**
 * @fileoverview Loads entry templates from the vault's template directory and
 * builds file data for new entries.
 */

import { type App, getFrontMatterInfo, parseYaml } from 'obsidian';
import Joi from 'joi';

import {
  type EntryType,
  type FormalEntryType,
  type GraphEntryType,
  type PeripheralEntryType,
  ENTRY_CODES,
  FORBIDDEN_FILENAME_CHARS_REGEX,
} from './entries';

const TEMPLATE_DIR = 'Templates';

/* Template Frontmatter Schemas */

const makeTemplateTagsSchema = (tag: string) =>
  Joi.array().items(Joi.string().valid(tag)).length(1).required();

const TEMPLATE_PROPERTY_LIST_SCHEMA = Joi.array().length(1).required();
const TEMPLATE_QUALITY_SCHEMA = Joi.string().valid('empty').required();

const BUNDLE_TEMPLATE_FRONTMATTER_SCHEMA = Joi.object({
  tags: makeTemplateTagsSchema('#bundle'),
  aliases: TEMPLATE_PROPERTY_LIST_SCHEMA,
  parents: TEMPLATE_PROPERTY_LIST_SCHEMA,
});

const THOUGHT_TEMPLATE_FRONTMATTER_SCHEMA = Joi.object({
  tags: makeTemplateTagsSchema('#thought'),
  aliases: TEMPLATE_PROPERTY_LIST_SCHEMA,
  parents: TEMPLATE_PROPERTY_LIST_SCHEMA,
  quality: TEMPLATE_QUALITY_SCHEMA,
});

const CONCEPT_TEMPLATE_FRONTMATTER_SCHEMA = Joi.object({
  tags: makeTemplateTagsSchema('#concept'),
  aliases: TEMPLATE_PROPERTY_LIST_SCHEMA,
  parents: TEMPLATE_PROPERTY_LIST_SCHEMA,
  'bok-key': Joi.string().required(),
  quality: TEMPLATE_QUALITY_SCHEMA,
});

const UNPROVABLE_TEMPLATE_FRONTMATTER_SCHEMA = Joi.object({
  tags: makeTemplateTagsSchema('#formal/{{ type }}'),
  aliases: TEMPLATE_PROPERTY_LIST_SCHEMA,
  parents: TEMPLATE_PROPERTY_LIST_SCHEMA,
  quality: TEMPLATE_QUALITY_SCHEMA,
});

const PROVABLE_TEMPLATE_FRONTMATTER_SCHEMA = UNPROVABLE_TEMPLATE_FRONTMATTER_SCHEMA.keys({
  proved: Joi.boolean().valid(false).required(),
});

const MANUAL_TEMPLATE_FRONTMATTER_SCHEMA = Joi.object({
  tags: makeTemplateTagsSchema('#manual'),
  aliases: TEMPLATE_PROPERTY_LIST_SCHEMA,
});

/* Template Configuration */

interface TemplateConfig {
  templateFilename: string;
  frontmatterSchema: Joi.ObjectSchema;
}

interface FormalTemplateConfig extends TemplateConfig {
  provable: boolean;
}

type TemplateConfigByEntryType = {
  [K in EntryType]: K extends FormalEntryType ? FormalTemplateConfig : TemplateConfig;
};

const TEMPLATE_CONFIG_BY_ENTRY_TYPE = {
  bundle: {
    templateFilename: '{{BUNDLE}}.md',
    frontmatterSchema: BUNDLE_TEMPLATE_FRONTMATTER_SCHEMA,
  },
  concept: {
    templateFilename: '{{CONCEPT}}.md',
    frontmatterSchema: CONCEPT_TEMPLATE_FRONTMATTER_SCHEMA,
  },
  axiom: {
    templateFilename: '{{FORMAL}}.md',
    frontmatterSchema: UNPROVABLE_TEMPLATE_FRONTMATTER_SCHEMA,
    provable: false,
  },
  theorem: {
    templateFilename: '{{FORMAL}}.md',
    frontmatterSchema: PROVABLE_TEMPLATE_FRONTMATTER_SCHEMA,
    provable: true,
  },
  lemma: {
    templateFilename: '{{FORMAL}}.md',
    frontmatterSchema: PROVABLE_TEMPLATE_FRONTMATTER_SCHEMA,
    provable: true,
  },
  proposition: {
    templateFilename: '{{FORMAL}}.md',
    frontmatterSchema: PROVABLE_TEMPLATE_FRONTMATTER_SCHEMA,
    provable: true,
  },
  thought: {
    templateFilename: '{{THOUGHT}}.md',
    frontmatterSchema: THOUGHT_TEMPLATE_FRONTMATTER_SCHEMA,
  },
  manual: {
    templateFilename: '{{MANUAL}}.md',
    frontmatterSchema: MANUAL_TEMPLATE_FRONTMATTER_SCHEMA,
  },
} as const satisfies TemplateConfigByEntryType;

/* Template Parameters and Results */

const BLOCK_NAME_REGEX = /^_?[a-z]+$/i;
const TEMPLATE_PARAM_REGEX = /\{\{ ([_$]?[a-z]+) \}\}/gi;
const PROVABLE_BLOCK_REGEX = buildBlockRegex('PROVABLE');

interface StableTemplateParams {
  name: string;
}

interface GraphTemplateParams extends StableTemplateParams {
  parents: string[];
}

export type EntryTemplateParams =
  | ({ type: PeripheralEntryType } & StableTemplateParams)
  | ({ type: 'concept'; bokKey: string } & GraphTemplateParams)
  | ({ type: Exclude<GraphEntryType, 'concept'> } & GraphTemplateParams);

export interface EntryFileData {
  filename: string;
  content: string;
}

/* Public Functions */

/**
 * Loads the template for an entry type, resolves its conditional blocks and
 * validates its frontmatter.
 *
 * @throws If the file is missing, or its frontmatter can't be parsed or is
 *   invalid.
 */
export async function loadEntryTemplate(app: App, type: EntryType): Promise<string> {
  const { templateFilename, frontmatterSchema } = TEMPLATE_CONFIG_BY_ENTRY_TYPE[type];

  const templatePath = `${TEMPLATE_DIR}/${templateFilename}`;
  const templateFile = app.vault.getFileByPath(templatePath);
  if (!templateFile) {
    throw new Error(`Missing template file "${templatePath}" for entry type "${type}".`);
  }

  const template = applyProvableBlocks(await app.vault.read(templateFile), type);

  let frontmatter: unknown;
  try {
    frontmatter = parseYaml(getFrontMatterInfo(template).frontmatter);
  } catch (error) {
    throw new Error(`Template "${type}" has unparseable frontmatter.`, { cause: error });
  }

  const { error: validationError } = frontmatterSchema.validate(frontmatter, {
    abortEarly: false,
  });
  if (validationError) {
    const issues = validationError.details
      .map((issue) => `  - ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid frontmatter in the "${type}" template:\n${issues}`);
  }

  return template;
}

/** Builds the filename and content for a new entry from `template` and `params`. */
export function buildEntryFileData(
  template: string,
  params: EntryTemplateParams,
): EntryFileData {
  return {
    filename: buildEntryFilename(params),
    content: fillTemplateParams(template, params),
  };
}

// =============================================================================

/**
 * Replace each template variable in the template with the matching value from
 * `params`. Arrays become comma-separated, quoted lists.
 *
 * @throws If the template has a variable with no matching key in `params`.
 */
function fillTemplateParams(template: string, params: EntryTemplateParams): string {
  const unknownParams = new Set(
    [...template.matchAll(TEMPLATE_PARAM_REGEX)]
      .map((match) => match[1]!)
      .filter((paramName) => !Object.hasOwn(params, paramName)),
  );

  if (unknownParams.size) {
    const errorParamList = new Set([...unknownParams].map((param) => `"${param}"`));
    throw new Error(
      `Unknown params in "${params.type}" template: ${[...errorParamList].join(', ')}`,
    );
  }

  return template.replace(TEMPLATE_PARAM_REGEX, (_, paramName: string) => {
    const value = params[paramName as keyof EntryTemplateParams];

    const result = !Array.isArray(value)
      ? value
      : value.map((item) => `"${item}"`).join(', ');
    return result;
  });
}

/**
 * Builds the filename for an entry. An empty name is allowed only for a bundle
 * (the Root), which becomes `(BN).md`.
 *
 * @throws If the name is empty for a non-bundle entry, or contains forbidden
 *   filename characters.
 */
function buildEntryFilename({ type, name }: EntryTemplateParams): string {
  const title = name.trim();

  if (!title && type !== 'bundle') throw new Error(`A ${type} entry requires a name.`);

  if (FORBIDDEN_FILENAME_CHARS_REGEX.test(title))
    throw new Error(`Entry name "${title}" contains forbidden characters.`);

  return `(${ENTRY_CODES[type]})${title ? ` ${title}` : ''}.md`;
}

/**
 * Resolves the PROVABLE blocks in a formal template: provable types keep each
 * block's contents without its marker lines, and the rest lose the whole block.
 * Templates for non-formal types are returned unchanged.
 */
function applyProvableBlocks(template: string, type: EntryType): string {
  const templateConfig = TEMPLATE_CONFIG_BY_ENTRY_TYPE[type];
  if (!('provable' in templateConfig)) return template;

  return template.replace(PROVABLE_BLOCK_REGEX, templateConfig.provable ? '$1' : '');
}

/**
 * Builds a regex for a mustache-like conditional block.
 *
 * @throws If the block tag contains forbidden characters.
 */
function buildBlockRegex(tag: string): RegExp {
  if (!BLOCK_NAME_REGEX.test(tag))
    throw new Error(`Block name "${tag}" contains forbidden characters.`);

  const makeTagPattern = (sigil: '#' | '/') =>
    String.raw`^(?:#|%%) *\{\{${sigil}${tag}\}\}(?: *%%)? *`;

  const headTagPattern = makeTagPattern('#') + String.raw`\r?\n`;
  const bodyPattern = String.raw`([\S\s]*?)`;
  const tailTagPattern = makeTagPattern('/') + String.raw`(?:\r?\n|$)`;

  return new RegExp(headTagPattern + bodyPattern + tailTagPattern, 'gm');
}
