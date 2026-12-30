import { t } from '../i18n/index.svelte';
import type { DiffData, FileLines } from '../types';
import { fmtCount } from './format-count';

type Counts = Pick<FileLines, 'added' | 'deleted'>;

/** The lines a change adds and deletes, in words. */
export const lineCountsText = ({ added, deleted }: Counts): string =>
  t('details.lineCounts', { added: fmtCount(added), deleted: fmtCount(deleted) });

/** The lines a diff adds and deletes. */
export function linesOfDiff(diff: DiffData): Counts {
  let added = 0;
  let deleted = 0;
  for (const { lines } of diff.hunks) {
    for (const { type } of lines) {
      if (type === 'add') added++;
      else if (type === 'delete') deleted++;
    }
  }
  return { added, deleted };
}
