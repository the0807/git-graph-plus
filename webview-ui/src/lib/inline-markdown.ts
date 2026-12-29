import type { Token, Tokens } from 'marked';
import { lexInlineMarkdown } from './markdown';
import { decodeEntities } from './utils/html';
import { isHttpUrl } from '../../../src/utils/http-url';

/**
 * Inline Markdown for single-line commit subjects in the graph (issue #133).
 *
 * Renders `code`, **bold**, _italic_, ~~strikethrough~~ and links
 * (`[text](url)`, `<url>`, bare URLs; images become a link with their alt
 * text). Only http(s) links stay clickable: any other scheme keeps just its
 * label as text. Remaining tokens (raw HTML, ...) fall back to their source
 * text, which LinkifiedText still runs the commit-link rules over.
 */
export type InlineNode =
  | { type: 'text'; text: string }
  | { type: 'code'; text: string }
  | { type: 'link'; href: string; children: InlineNode[] }
  | { type: 'strong' | 'em' | 'del'; children: InlineNode[] };

function pushAll(out: InlineNode[], nodes: InlineNode[]): void {
  for (const node of nodes) {
    if (node.type === 'text') pushText(out, node.text);
    else out.push(node);
  }
}

function pushText(out: InlineNode[], text: string): void {
  if (!text) return;
  const last = out[out.length - 1];
  // Merge adjacent text so linkify sees e.g. a whole URL or `#123` at once.
  if (last && last.type === 'text') last.text += text;
  else out.push({ type: 'text', text });
}

function convert(tokens: Token[]): InlineNode[] {
  const out: InlineNode[] = [];
  for (const tok of tokens) {
    switch (tok.type) {
      case 'strong':
      case 'em':
      case 'del': {
        const children = convert((tok as Tokens.Strong).tokens);
        if (children.length > 0) out.push({ type: tok.type, children });
        break;
      }
      case 'codespan':
        out.push({ type: 'code', text: (tok as Tokens.Codespan).text });
        break;
      case 'text': {
        const txt = tok as Tokens.Text;
        if (txt.tokens && txt.tokens.length > 0) {
          pushAll(out, convert(txt.tokens));
        } else {
          pushText(out, decodeEntities(txt.text));
        }
        break;
      }
      case 'link': {
        const l = tok as Tokens.Link;
        const { href } = l;
        const children = convert(l.tokens);
        if (isHttpUrl(href)) out.push({ type: 'link', href, children: children.length > 0 ? children : [{ type: 'text', text: href }] });
        else pushAll(out, children);
        break;
      }
      case 'image': {
        const img = tok as Tokens.Image;
        const label = img.text ? decodeEntities(img.text) : img.href;
        if (isHttpUrl(img.href)) out.push({ type: 'link', href: img.href, children: [{ type: 'text', text: label }] });
        else pushText(out, label);
        break;
      }
      case 'escape':
        pushText(out, (tok as Tokens.Escape).text);
        break;
      default:
        pushText(out, (tok as { raw: string }).raw);
    }
  }
  return out;
}

export function parseInlineMarkdown(text: string): InlineNode[] {
  if (!text) return [];
  try {
    return convert(lexInlineMarkdown(text));
  } catch {
    return [{ type: 'text', text }];
  }
}

/** A commit's subject without the marks of a heading: it is shown as the title anyway. */
export function withoutHeadingMarks(subject: string): string {
  return subject.replace(/^#{1,6}\s+(?=\S)/, '');
}

/** A heading of a message, or the lines up to the next one. */
export interface PreviewPart { heading: boolean; nodes: InlineNode[] }

const BULLET = /^(\s*)[-*+]\s+(?:\[([ xX])\]\s+)?(?=\S)/;
const withBullet = (line: string) => line.replace(BULLET, (_, indent: string, task?: string) =>
  `${indent}${task === undefined ? '•' : task === ' ' ? '☐' : '☑'} `);

/**
 * A message body for a preview of a few lines: headings, bullets and inline
 * Markdown, the rest (quotes, tables) line by line as written. The blank lines
 * after a heading are left out, and so are the marks around a code block.
 */
export function parsePreview(body: string): PreviewPart[] {
  const parts: PreviewPart[] = [];
  let lines: string[] = [];
  let fence = '';
  const flush = () => {
    if (lines.length > 0) parts.push({ heading: false, nodes: parseInlineMarkdown(lines.join('\n')) });
    lines = [];
  };
  const pushCode = (line: string) => {
    flush();
    parts.push({ heading: false, nodes: [{ type: 'text', text: line }] });
  };
  for (const line of body.split(/\r?\n/)) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1] ?? '';
    if (fence) {
      if (mark.startsWith(fence)) fence = '';
      else pushCode(line);
      continue;
    }
    if (mark) { fence = mark; continue; }
    const heading = /^ {0,3}#{1,6}\s+(\S.*?)(?:\s+#+)?\s*$/.exec(line)?.[1];
    if (heading) {
      flush();
      parts.push({ heading: true, nodes: parseInlineMarkdown(heading) });
    } else if (line.trim() || lines.length > 0 || !parts.at(-1)?.heading) {
      lines.push(withBullet(line));
    }
  }
  flush();
  return parts;
}
