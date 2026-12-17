import type { MenuAction } from '../components/common/ContextMenu.svelte';
import type { ReverseTarget } from '../components/commit/FileDiffView.svelte';
import { t } from './i18n/index.svelte';

export interface DiffLineMenuActions {
  copy: (text: string) => void;
  /** Reverse the hunk, or just `lineIndices` of it, against the working tree. */
  reverse: (lineIndices?: number[]) => void;
}

/**
 * The menu for a right-click on a committed diff's line: copy the selected
 * text or lines, and reverse the selected lines or the whole hunk.
 */
export function buildDiffLineMenu(target: ReverseTarget, actions: DiffLineMenuActions): MenuAction[] {
  const items: MenuAction[] = [];
  if (target.selectionText) {
    const text = target.selectionText;
    items.push({ label: t('file.copySelection'), action: () => actions.copy(text) });
  }
  // copyLinesText is '' for a lone blank line, so gate on presence (!== undefined).
  if (target.copyLinesText !== undefined) {
    const text = target.copyLinesText;
    items.push({ label: `${t('file.copyLines')} (${target.copyLinesCount ?? 0})`, action: () => actions.copy(text) });
  }
  if (target.selectedLineIndices?.length) {
    const lineIndices = target.selectedLineIndices;
    items.push({ label: `${t('file.reverseLines')} (${lineIndices.length})`, danger: true, action: () => actions.reverse(lineIndices) });
  }
  items.push({ label: t('file.reverseHunk'), danger: true, action: () => actions.reverse() });
  return items;
}
