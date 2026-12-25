import { onMount } from 'svelte';
import { syntaxStore } from '../stores/syntax.svelte';
import { uiPrefs } from '../stores/uiPrefs.svelte';
import type { DiffData } from '../types';
import { highlightDiff, MAX_HIGHLIGHT_LINES } from './diff-highlight';
import { requestGrammar } from './grammar-request';
import { getHighlighter } from './highlighter';
import { activeShikiTheme } from './highlighter-theme';
import { escapeHtml } from './html';
import { markRanges } from './mark-ranges';
import { createWordDiffBudget } from './word-diff-algorithms';
import { hunkWordRanges, type LineMarks } from './wordDiff';

type DiffHunk = DiffData['hunks'][number];
type DiffLine = DiffHunk['lines'][number];

// Cap how many diff lines we render to the DOM at once. A very large diff
// (lockfiles, generated files, mass deletions) would otherwise create tens of
// thousands of nodes on open and freeze the panel. Past the cap we render the
// first N lines and offer a "show full diff" button — same opt-in philosophy
// as MAX_HIGHLIGHT_LINES. Side-by-side roughly doubles the node count, so the
// cap is deliberately below the highlight cap.
export const MAX_RENDER_LINES = 3000;

const NOT_HIGHLIGHTED: ReadonlyMap<string, string> = new Map();

/** The lines of a diff to draw, with their syntax colours and changed words.
 *  Create it while a component initializes: it runs effects of its own. */
export class DiffRendering {
  showFull = $state(false);
  readonly totalLines = $derived.by(() => {
    const diff = this.diff();
    return diff.isBinary ? 0 : diff.hunks.reduce((s, h) => s + h.lines.length, 0);
  });
  readonly truncated = $derived(!this.showFull && this.totalLines > MAX_RENDER_LINES);

  // Hunks actually handed to the template. When truncated, include whole hunks
  // until the line budget runs out, slicing the final partial hunk. The sliced
  // hunk keeps its original `oldStart` and the first-N line indices, so the
  // highlight-cache keys (`${oldStart}-${lineIndex}`) still line up.
  readonly hunks: DiffHunk[] = $derived.by(() => {
    const diff = this.diff();
    if (diff.isBinary) return [];
    if (!this.truncated) return diff.hunks;
    const out: DiffHunk[] = [];
    let budget = MAX_RENDER_LINES;
    for (const hunk of diff.hunks) {
      if (budget <= 0) break;
      if (hunk.lines.length <= budget) {
        out.push(hunk);
        budget -= hunk.lines.length;
      } else {
        out.push({ ...hunk, lines: hunk.lines.slice(0, budget) });
        budget = 0;
      }
    }
    return out;
  });

  // With the diff the lines are of: the component is kept when another file is
  // opened, whose lines have the same numbers.
  private highlighted = $state.raw<{ diff: DiffData; lines: Map<string, string> } | null>(null);
  private readonly highlightedLines = $derived.by(() =>
    this.highlighted && this.highlighted.diff === this.diff() ? this.highlighted.lines : NOT_HIGHLIGHTED);

  // Inner (character-level) changes of each changed line, keyed by line index
  // per hunk, drawn over the line colour as VS Code's diff editor draws them.
  // One work budget for the whole file keeps a large rewrite from stalling it,
  // and the pass runs after the diff has painted so it never delays it.
  private wordRanges = $state.raw<Map<number, LineMarks>[]>([]);

  // Tracks the VS Code color theme so highlighting re-runs (with the matching
  // light/dark token colours) when the user switches themes mid-session.
  private theme = $state(activeShikiTheme());

  constructor(private readonly diff: () => DiffData) {
    // Reset the toggle whenever the diff changes, so opening a new large diff
    // starts collapsed even if the previous one was expanded.
    $effect(() => {
      void this.diff();
      this.showFull = false;
    });
    $effect(() => this.markWords());
    onMount(() => {
      const observer = new MutationObserver(() => { this.theme = activeShikiTheme(); });
      observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
      return () => observer.disconnect();
    });
    $effect(() => this.highlightLines());
  }

  /** A truncated diff renders only the first N lines of its final hunk.
   *  Reversing then would silently undo the unseen tail too, so reversing is
   *  only allowed on hunks rendered in full. */
  isHunkComplete(hunkIdx: number): boolean {
    const full = this.diff().hunks[hunkIdx];
    const shown = this.hunks[hunkIdx];
    return !!full && !!shown && shown.lines.length === full.lines.length;
  }

  private markWords(): () => void {
    const hunks = this.hunks;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // A frame then a task: the callback runs once the frame is on screen.
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => {
        if (cancelled) return;
        const budget = createWordDiffBudget();
        this.wordRanges = hunks.map((h) => hunkWordRanges(h.lines, budget));
      }, 0);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      this.wordRanges = [];
    };
  }

  private highlightLines(): (() => void) | undefined {
    const target = this.diff();
    if (target.isBinary) return;
    if (this.totalLines > MAX_HIGHLIGHT_LINES) {
      this.highlighted = null;
      return;
    }
    // Only highlight what's actually rendered (hunks is capped at
    // MAX_RENDER_LINES); the tail beyond that was being tokenized but never
    // shown. Toggling showFull changes hunks and re-runs this effect,
    // so the revealed lines get highlighted then.
    const visibleHunks = this.hunks;
    // Read up front so a theme switch (or the user's theme / language maps
    // arriving) re-runs the pass.
    const fallbackTheme = this.theme;
    const userTheme = syntaxStore.theme;
    const languages = syntaxStore.languages;
    const mode = uiPrefs.diffMode;
    let cancelled = false;
    const stale = () => cancelled || this.diff() !== target;
    getHighlighter()
      .then(h => stale() ? null : highlightDiff(h, target, {
        hunks: visibleHunks, mode, userTheme, fallbackTheme, languages, requestGrammar, stale,
      }))
      .then(map => { if (map && !stale()) this.highlighted = { diff: target, lines: map }; })
      // Highlighting is cosmetic: on failure the diff stays as plain text.
      .catch(() => {});
    return () => { cancelled = true; };
  }

  private highlight(
    hunkStart: number,
    lineIdx: number,
    line: DiffLine,
    sideHint: 'old' | 'new',
  ): string {
    if (this.diff().content) {
      const side = line.type === 'delete' ? 'old' : line.type === 'add' ? 'new' : sideHint;
      const lineNumber = side === 'old' ? line.oldLineNumber : line.newLineNumber;
      const html = this.highlightedLines.get(`${side}:${lineNumber}`);
      if (html !== undefined) return html;
      // Far down a long file the lines were highlighted one by one: see below.
    }
    const key = `${hunkStart}-${lineIdx}`;
    return this.highlightedLines.get(key) ?? escapeHtml(line.content);
  }

  /** A line's rendered HTML: syntax colours plus its changed-word marks. */
  lineHtml(
    hunkIdx: number,
    lineIdx: number,
    line: DiffLine,
    sideHint: 'old' | 'new',
  ): string {
    const html = this.highlight(this.hunks[hunkIdx].oldStart, lineIdx, line, sideHint);
    const marks = this.wordRanges[hunkIdx]?.get(lineIdx);
    if (!marks || marks.full) return html;
    return markRanges(html, marks.ranges, line.type === 'delete' ? 'word-delete' : 'word-add');
  }

  /** Whether the whole line is an inner change (painted across the row). */
  isFullChange(hunkIdx: number, lineIdx: number): boolean {
    return this.wordRanges[hunkIdx]?.get(lineIdx)?.full ?? false;
  }
}
