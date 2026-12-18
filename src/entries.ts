/** @fileoverview Defines types, properties, and schemas for entries. */

export type TaxonomicEntryType = 'bundle' | 'concept';
export type FormalEntryType = 'axiom' | 'theorem' | 'lemma' | 'proposition';
export type GraphEntryType = TaxonomicEntryType | FormalEntryType | 'thought';
export type PeripheralEntryType = 'manual';
export type EntryType = GraphEntryType | PeripheralEntryType;

export const ENTRY_CODES = {
  bundle: 'BN',
  concept: 'CN',
  axiom: 'F1',
  theorem: 'F2',
  lemma: 'F3',
  proposition: 'F4',
  thought: 'ID',
  manual: 'MA',
} as const satisfies Record<EntryType, string>;

export const FORBIDDEN_FILENAME_CHARS_REGEX = /[[\]#^|\\/*?"<>:]/;
