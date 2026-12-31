import { untrack } from 'svelte';
import { syntaxStore } from '../stores/syntax.svelte';
import { uiPrefs } from '../stores/uiPrefs.svelte';
import type { DiffData } from '../types';
import { highlightDiff, MAX_HIGHLIGHT_LINES } from './diff-highlight';
import { DrawnLines } from './drawn-lines';
import { requestGrammar } from './grammar-request';
import { getHighlighter } from './highlighter';
import { escapeHtml } from './html';
import { markRanges } from './mark-ranges';
import { ShikiTheme } from './shiki-theme.svelte';
import { createWordDiffBudget } from './word-diff-algorithms';
import { hunkWordRanges, type LineMarks } from './wordDiff';

type DiffHunk = DiffData['hunks'][number];
type DiffLine = DiffHunk['lines'][number];

const NOT_HIGHLIGHTED: { lines: ReadonlyMap<string, string> } = { lines: new Map() };

/** The lines of a diff to draw, with their syntax colours and changed words.
 *  Create it while a component initializes: it runs effects of its own. */
export class DiffRendering {
  private readonly totalLines = $derived.by(() => this.hunks.reduce((s, h) => s + h.lines.length, 0));
  readonly hunks: DiffHunk[] = $derived.by(() => {
    const diff = this.diff();
    return diff.isBinary ? [] : diff.hunks;
  });

  // With the diff the lines are of: the component is kept when another file is
  // opened, whose lines have the same numbers.
  private highlighted = $state.raw<{ diff: DiffData; lines: ReadonlyMap<string, string> } | null>(null);
  // The object, not its lines: the same map comes again with more of them.
  private readonly shownHighlight = $derived.by(() =>
    this.highlighted && this.highlighted.diff === this.diff() ? this.highlighted : NOT_HIGHLIGHTED);

  // Of this diff, however often its colours are done anew.
  private readonly drawn = $derived.by(() => { void this.diff(); return new DrawnLines(); });
  /** How many lines are above each hunk's first. */
  private readonly linesAbove = $derived.by(() => {
    let above = 0;
    return this.hunks.map(h => (above += h.lines.length) - h.lines.length);
  });

  // Inner (character-level) changes of each changed line, keyed by line index
  // per hunk, drawn over the line colour as VS Code's diff editor draws them.
  // One work budget for the whole file keeps a large rewrite from stalling it,
  // and the pass runs after the diff has painted so it never delays it.
  private wordRanges = $state.raw<Map<number, LineMarks>[]>([]);

  // Tracks the VS Code color theme so highlighting re-runs (with the matching
  // light/dark token colours) when the user switches themes mid-session.
  private readonly theme = new ShikiTheme();

  constructor(private readonly diff: () => DiffData) {
    $effect(() => this.markWords());
    $effect(() => this.highlightLines());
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
    const hunks = this.hunks;
    // Read up front so a theme switch (or the user's theme / language maps
    // arriving) re-runs the pass.
    const fallbackTheme = this.theme.current;
    const userTheme = syntaxStore.theme;
    const languages = syntaxStore.languages;
    const mode = uiPrefs.diffMode;
    // The lines that have their colours show them already. Not in another theme
    // or view: the old colours stay until the new ones are there for all that is
    // drawn.
    let colourless = untrack(() => this.highlighted?.diff !== target);
    const { drawn } = this;
    let cancelled = false;
    const stale = () => cancelled || this.diff() !== target;
    getHighlighter()
      .then(h => stale() ? null : highlightDiff(h, target, {
        hunks, mode, userTheme, fallbackTheme, languages, requestGrammar, stale, drawn,
        onProgress: (lines, caughtUp) => {
          colourless ||= caughtUp;
          if (colourless) this.highlighted = { diff: target, lines };
        },
      }))
      .then(map => { if (map && !stale()) this.highlighted = { diff: target, lines: map }; })
      // Highlighting is cosmetic: on failure the diff stays as plain text.
      .catch(() => {});
    return () => { cancelled = true; };
  }

  private highlight(
    hunkIdx: number,
    lineIdx: number,
    line: DiffLine,
    sideHint: 'old' | 'new',
  ): string {
    const side = line.type === 'delete' ? 'old' : line.type === 'add' ? 'new' : sideHint;
    const lineNumber = side === 'old' ? line.oldLineNumber : line.newLineNumber;
    this.drawn.add(side, lineNumber ?? 0);
    this.drawn.add('all', this.linesAbove[hunkIdx] + lineIdx + 1);
    if (this.diff().content) {
      const html = this.shownHighlight.lines.get(`${side}:${lineNumber}`);
      if (html !== undefined) return html;
      // Far down a long file the lines were highlighted one by one: see below.
    }
    const key = `${this.hunks[hunkIdx].oldStart}-${lineIdx}`;
    return this.shownHighlight.lines.get(key) ?? escapeHtml(line.content);
  }

  /** A line's rendered HTML: syntax colours plus its changed-word marks. */
  lineHtml(
    hunkIdx: number,
    lineIdx: number,
    line: DiffLine,
    sideHint: 'old' | 'new',
  ): string {
    const html = this.highlight(hunkIdx, lineIdx, line, sideHint);
    const marks = this.wordRanges[hunkIdx]?.get(lineIdx);
    if (!marks || marks.full) return html;
    return markRanges(html, marks.ranges, line.type === 'delete' ? 'word-delete' : 'word-add');
  }

  /** Whether the whole line is an inner change (painted across the row). */
  isFullChange(hunkIdx: number, lineIdx: number): boolean {
    return this.wordRanges[hunkIdx]?.get(lineIdx)?.full ?? false;
  }
}
