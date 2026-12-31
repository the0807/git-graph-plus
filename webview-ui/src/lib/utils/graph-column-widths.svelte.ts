import type { GraphColumnWidths } from '../../../../src/git/types';
import { GRAPH_COLUMN_WIDTH } from '../../../../src/utils/ui-prefs';
import { MIN_MESSAGE_WIDTH } from '../graph-viewport';
import { uiPrefs } from '../stores/uiPrefs.svelte';
import { scaled, unscaled } from '../ui-scale.svelte';

/** The columns right of the messages, whose width can be changed. */
export type MetaColumn = keyof GraphColumnWidths;

type Widths = Record<MetaColumn, number>;

/** Room kept for the lines of the graph, however wide the columns are made. */
const MIN_LINES_WIDTH = 120;

const total = (widths: Widths): number => widths.author + widths.hash + widths.date;

interface Options {
  /** The widths that fit what is in the columns, as drawn. */
  fitting: () => Widths;
  /** Of the view, less what else stands at the right. */
  viewWidth: () => number;
  /** Of the lines, every lane included. */
  linesWidth: () => number;
}

/** How wide the author, hash and date columns of the graph are: as the user made
 *  them, or as wide as what is in them. */
export class GraphColumnSizes {
  constructor(private readonly options: Options) {}

  private readonly room = $derived.by(() => this.options.viewWidth() - scaled(MIN_MESSAGE_WIDTH));

  /** As drawn. In a view without room for them, one made wider is as wide as
   *  what is in it, until there is room again. */
  readonly shown: Widths = $derived.by(() => {
    const fitting = this.options.fitting();
    const width = (column: MetaColumn) => {
      const set = uiPrefs.graphColumns[column];
      return set === null ? fitting[column] : scaled(set);
    };
    const wanted = { author: width('author'), hash: width('hash'), date: width('date') };
    if (total(wanted) <= this.room - scaled(MIN_LINES_WIDTH)) return wanted;
    return {
      author: Math.min(wanted.author, fitting.author),
      hash: Math.min(wanted.hash, fitting.hash),
      date: Math.min(wanted.date, fitting.date),
    };
  });

  /** Of all three, as drawn. */
  readonly total = $derived.by(() => total(this.shown));

  /** For the handle of a column: its width at the default font size. */
  width(column: MetaColumn): number {
    return Math.round(unscaled(this.shown[column]));
  }

  /** How wide it can be made. A graph that fits its view isn't made to scroll sideways. */
  max(column: MetaColumn): number {
    const lines = Math.max(scaled(MIN_LINES_WIDTH), this.options.linesWidth());
    const spare = this.room - this.total - lines;
    // One that scrolls sideways already only keeps some of its lines in view.
    const free = spare >= 0 ? spare : Math.max(0, this.room - this.total - scaled(MIN_LINES_WIDTH));
    const widest = Math.floor(unscaled(this.shown[column] + free));
    return Math.max(GRAPH_COLUMN_WIDTH.min, Math.min(GRAPH_COLUMN_WIDTH.max, widest));
  }

  /** Not kept for the next session before {@link save}. */
  set(column: MetaColumn, width: number): void {
    const { shown } = this;
    // Another one drawn narrower than it was set keeps the width it has now, or
    // there would still be no room and this one wouldn't move.
    const other = (name: MetaColumn) => {
      const set = uiPrefs.graphColumns[name];
      return set !== null && shown[name] < scaled(set) ? Math.floor(unscaled(shown[name])) : set;
    };
    uiPrefs.graphColumns = { author: other('author'), hash: other('hash'), date: other('date'), [column]: Math.round(width) };
  }

  save(): void {
    uiPrefs.set({ graphColumns: uiPrefs.graphColumns });
  }

  /** Back to the width that fits what is in it. */
  reset(column: MetaColumn): void {
    uiPrefs.set({ graphColumns: { ...uiPrefs.graphColumns, [column]: null } });
  }
}
