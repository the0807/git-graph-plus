import type { MenuAction } from '../components/common/ContextMenu.svelte';
import { t } from './i18n/index.svelte';

// Right-click target on a diff line. The parent owns the context menu (it
// already hosts one for the file tree), so we just hand it the location plus
// enough to address the change: the hunk index lines up with the diff the
// backend re-parses (see patch-builder / git-parser), where omitting line
// indices reverses the whole hunk.
export interface ReverseTarget {
  commitHash: string;
  file: string;
  hunkIndex: number;
  // The changed (+/-) line indices the user selected via the gutter drag,
  // addressing a subset of the hunk to reverse. Omitted reverses the whole hunk.
  selectedLineIndices?: number[];
  selectionText: string;
  // Raw newline-joined text of every gutter-selected line, set only when the
  // right-click originates in the gutter and a line selection is active. The
  // parent offers a "Copy Lines" menu item when present. An empty string is a
  // valid value (a lone blank line was selected), so the parent gates on
  // `!== undefined`, not truthiness. `copyLinesCount` carries the matching
  // line count so the parent need not re-split the text.
  copyLinesText?: string;
  copyLinesCount?: number;
  x: number;
  y: number;
}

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
