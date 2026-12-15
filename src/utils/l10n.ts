import * as vscode from 'vscode';
import { readFileSync } from 'fs';
import { join } from 'path';

// Extension strings are message ids (`vscode.l10n.t('branchCurrent')`) with
// the English text in l10n/bundle.l10n.json. VS Code never loads a bundle for
// its default language (English), so there `vscode.l10n.t` hands the id back
// unchanged. `t` fills that gap from the English bundle, and also covers ids a
// translated bundle is missing.

/** A message id from the English bundle; ids missing from it don't compile. */
export type L10nKey = keyof typeof import('../../l10n/bundle.l10n.json');

let english: Record<string, string> = {};

/** Loads the English bundle; call once on activation with the extension's root path. */
export function initL10n(extensionPath: string): void {
  try {
    english = JSON.parse(readFileSync(join(extensionPath, 'l10n', 'bundle.l10n.json'), 'utf8'));
  } catch {
    english = {};
  }
}

function format(template: string, args: Array<string | number | boolean>): string {
  return template.replace(/\{(\d+)\}/g, (match, i) => {
    const value = args[Number(i)];
    return value === undefined ? match : String(value);
  });
}

/** Localized string for `id`, falling back to English when VS Code returns the id itself. */
export function t(id: L10nKey, ...args: Array<string | number | boolean>): string {
  const localized = vscode.l10n.t(id, ...args);
  if (localized !== id) return localized;
  const fallback = english[id];
  return fallback === undefined ? localized : format(fallback, args);
}
