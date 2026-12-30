import type { GraphRefBadge, WorktreeIcon } from './ref-badge';
import type { Ref } from './types';
import { scaled } from './ui-scale.svelte';

// Which ref badges of a graph row are shown, and which are folded into a count
// of their kind, so that they don't push the commit's title out of the column.

/** The most of the column the badges take while the title could use the rest. */
const MOST = 0.5;

/** Between the parts of the message column, as drawn. */
const GAP = 5;
/** What keeps the text of the body apart from the title, besides the gap. */
const BODY_MARGIN = 4;
/** The narrowest a badge gets by cutting its name: about 100px of the name. */
const MIN_BADGE = 135;
/** The same where the counts would be cut off otherwise: a letter or two. */
const LEAST_BADGE = 60;
/** A count without its digits, and one of them. */
const COUNT = 42;
const DIGIT = 8;

export type BadgeKind = 'branch' | 'worktree' | 'remote' | 'tag' | 'stash';

export function badgeKind(ref: Ref, worktree: WorktreeIcon | null): BadgeKind {
  switch (ref.type) {
    case 'head': return 'branch';
    case 'branch': return worktree ? 'worktree' : 'branch';
    case 'remote-branch': return 'remote';
    default: return ref.type;
  }
}

/** The folded badges of one kind. */
export interface FoldedBadges {
  kind: BadgeKind;
  badges: GraphRefBadge[];
}

/** `badges` by kind, in their order. */
export function groupBadges(badges: readonly GraphRefBadge[], kindOf: (ref: Ref) => BadgeKind): FoldedBadges[] {
  const groups = new Map<BadgeKind, GraphRefBadge[]>();
  for (const badge of badges) {
    const kind = kindOf(badge.ref);
    const group = groups.get(kind);
    if (group) group.push(badge);
    else groups.set(kind, [badge]);
  }
  return [...groups].map(([kind, group]) => ({ kind, badges: group }));
}

/** The widths in a row's message column with nothing folded or cut, in pixels. */
export interface RowWidths {
  badges: number[];
  /** What the first one has of a pull request, which isn't cut. */
  request: number;
  title: number;
  /** All the rest, with its gaps. */
  beside: number;
}

/** Reads them from the column. */
export function measureRow(column: HTMLElement): RowWidths {
  const widths: RowWidths = { badges: [], request: column.querySelector('.ref-badge')?.querySelector('.badge-request')?.getBoundingClientRect().width ?? 0, title: 0, beside: 0 };
  for (const el of column.children) {
    if (el.matches('.ref-badge')) widths.badges.push(el.getBoundingClientRect().width);
    else if (el.matches('.commit-subject')) {
      // The text's own width: the element is as wide as there is room.
      const text = document.createRange();
      text.selectNodeContents(el);
      widths.title = Math.ceil(text.getBoundingClientRect().width) + 1;
    }
    // Takes only what is left over.
    else if (el.matches('.commit-body')) widths.beside += scaled(GAP + BODY_MARGIN);
    else widths.beside += el.getBoundingClientRect().width + scaled(GAP);
  }
  return widths;
}

export interface BadgeFold {
  /** How many badges are shown, from the first: never none of them. */
  shown: number;
  /** The width the first one is cut to, where even it is too wide. */
  firstWidth: number | null;
}

/**
 * Folds badges from the last until they fit in half of `room`, the width of the
 * message column, or in what the title leaves of it if that is more. The
 * first one always stays, its name cut if need be.
 */
export function foldBadges({ badges, request, title, beside }: RowWidths, kinds: readonly BadgeKind[], room: number): BadgeFold {
  const gap = scaled(GAP);
  const free = room - beside;
  const most = Math.max(free * MOST, free - title);
  let used = badges.reduce((sum, width) => sum + width + gap, 0);
  let shown = badges.length;
  if (room <= 0 || shown === 0 || used <= most) return { shown, firstWidth: null };

  const folded = new Map<BadgeKind, number>();
  const countWidth = (count: number) => (count === 0 ? 0 : scaled(COUNT + DIGIT * String(count).length) + gap);
  while (shown > 1 && used > most) {
    shown--;
    const count = folded.get(kinds[shown]) ?? 0;
    folded.set(kinds[shown], count + 1);
    used += countWidth(count + 1) - countWidth(count) - badges[shown] - gap;
  }
  if (used <= most) return { shown, firstWidth: null };
  const others = used - badges[0];
  const width = Math.min(Math.max(most - others, scaled(MIN_BADGE) + request), Math.max(free - others, scaled(LEAST_BADGE) + request));
  return { shown, firstWidth: width < badges[0] ? width : null };
}
