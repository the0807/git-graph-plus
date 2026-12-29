import { parseInlineMarkdown, type InlineNode } from './inline-markdown';

/** More than a row can show; a body can be far longer. */
const MAX_LENGTH = 400;

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const HEADING = /^ {0,3}#{1,6}\s+(\S.*?)(?:\s+#+)?\s*$/;
/** What git and its hosts add at the end: `Co-authored-by: ...`, `Change-Id: ...`. */
const TRAILER = /^[A-Za-z]+(?:-[A-Za-z]+)+: |^\(cherry picked from commit [0-9a-f]+\)$/;
/** Table rows, rules and HTML comments, which say nothing in one line. */
const NO_TEXT = /^\s*(?:\||<!--|([-*_=])(?:\s*\1){2,}\s*$)/;
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(?=\S)/;
const QUOTE = /^\s*>\s?/;

/** A heading, paragraph or list item of a body, in one line. */
interface Part { heading: boolean; text: string }

/** The parts of a message body in their order, as many as a row could show.
 *  Code blocks, tables and trailers are left out. */
export function bodyParts(body: string): Part[] {
  const parts: Part[] = [];
  let length = 0;
  let fence = '';
  /** Whether the next line goes on with the last part. */
  let open = false;
  for (const line of body.split('\n')) {
    if (length >= MAX_LENGTH) break;
    const mark = FENCE.exec(line)?.[1] ?? '';
    if (fence) {
      if (mark.startsWith(fence)) fence = '';
      continue;
    }
    const heading = HEADING.exec(line)?.[1];
    if (mark || !line.trim() || TRAILER.test(line) || NO_TEXT.test(line)) {
      fence = mark;
      open = false;
      continue;
    }
    const text = (heading ?? line.replace(QUOTE, '').replace(LIST_ITEM, '')).trim().slice(0, MAX_LENGTH);
    if (!text) continue;
    if (open && heading === undefined && !LIST_ITEM.test(line)) parts[parts.length - 1].text += ` ${text}`;
    else parts.push({ heading: heading !== undefined, text });
    open = heading === undefined;
    length += text.length;
  }
  return parts;
}

/** Links as their text: a click on the preview is one on the row. */
function withoutLinks(nodes: readonly InlineNode[]): InlineNode[] {
  return nodes.flatMap((node): InlineNode[] => {
    if (node.type === 'link') return withoutLinks(node.children);
    return 'children' in node ? [{ ...node, children: withoutLinks(node.children) }] : [node];
  });
}

/**
 * A commit's message body in one line, to follow its subject in the graph:
 * with its inline Markdown and bold headings, or as written without
 * `markdown`. Empty when nothing is worth showing.
 */
export function bodyPreview(body: string, markdown: boolean): InlineNode[] {
  return bodyParts(body).flatMap(({ heading, text }, i): InlineNode[] => {
    const nodes: InlineNode[] = markdown ? withoutLinks(parseInlineMarkdown(text)) : [{ type: 'text', text }];
    return [
      ...(i > 0 ? [{ type: 'text' as const, text: ' ' }] : []),
      ...(heading && markdown ? [{ type: 'strong' as const, children: nodes }] : nodes),
    ];
  });
}
