import type { LanguageRegistration } from 'shiki';

export const maps = {
  languageByFileName: { 'makefile': 'makefile', '.luarc': 'jsonc' },
  languageByExtension: { lua: 'lua', ts: 'typescript', 'd.ts': 'typescript', tsx: 'typescriptreact', zig: 'zig' },
};

// A tiny grammar standing in for one an installed extension contributes.
export const zigGrammar = {
  name: 'zig',
  scopeName: 'source.zig',
  patterns: [{ match: '\\bconst\\b', name: 'keyword.zig' }, { include: 'source.zigdoc' }],
  repository: {},
} as LanguageRegistration;
export const zigDoc = {
  name: 'source.zigdoc', scopeName: 'source.zigdoc', patterns: [{ match: '//.*', name: 'comment.zig' }], repository: {},
} as LanguageRegistration;
