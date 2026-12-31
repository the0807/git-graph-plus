import type { FileStatus } from '../../../src/git/file-status';
import { t } from './i18n/index.svelte';

// A changed file's one-letter git status (A/M/D/R/C/T/U) as shown in the file list.

/** The status letter's colour: the theme's matching git decoration colour. A
 *  copy and a changed type (a file that became a symlink) have no decoration
 *  colour of their own, so they take the modified one. */
export function statusColor(s: FileStatus): string {
  switch (s) {
    case 'A': return 'var(--vscode-gitDecoration-addedResourceForeground, #4caf50)';
    case 'M':
    case 'C':
    case 'T': return 'var(--vscode-gitDecoration-modifiedResourceForeground, #e2c08d)';
    case 'D': return 'var(--vscode-gitDecoration-deletedResourceForeground, #f44336)';
    case 'R': return 'var(--vscode-gitDecoration-renamedResourceForeground, #2196f3)';
    case 'U': return 'var(--status-warning)';
    case 'N': return 'var(--text-secondary)';
  }
}

/** The status letter's tooltip; empty for a status without one. */
export function statusLabel(s: FileStatus): string {
  switch (s) {
    case 'A': return t('details.statusAdded');
    case 'M': return t('details.statusModified');
    case 'D': return t('details.statusDeleted');
    case 'R': return t('details.statusRenamed');
    case 'C': return t('details.statusCopied');
    case 'T': return t('details.statusTypeChanged');
    case 'U': return t('details.statusConflicted');
    case 'N': return '';
  }
}
