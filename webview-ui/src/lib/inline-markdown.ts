import { marked, type Token, type Tokens } from 'marked';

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

function isHttpUrl(href: string): boolean {
  return /^https?:\/\//i.test(href);
}

function pushAll(out: InlineNode[], nodes: InlineNode[]): void {
  for (const node of nodes) {
    if (node.type === 'text') pushText(out, node.text);
    else out.push(node);
  }
}

// Marked escapes text for HTML output; we render Svelte text nodes instead,
// so undo exactly that one escaping pass.
const MARKED_ENTITIES: Record<string, string> = {
  '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'",
};
function decode(text: string): string {
  return text.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => MARKED_ENTITIES[entity]);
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
        out.push({ type: 'code', text: decode((tok as Tokens.Codespan).text) });
        break;
      case 'text': {
        const txt = tok as Tokens.Text;
        if (txt.tokens && txt.tokens.length > 0) {
          pushAll(out, convert(txt.tokens));
        } else {
          pushText(out, decode(txt.text));
        }
        break;
      }
      case 'link': {
        const l = tok as Tokens.Link;
        // `<https://...>` autolinks are the one form whose href marked escapes.
        const href = l.raw.startsWith('<') ? decode(l.href) : l.href;
        const children = convert(l.tokens);
        if (isHttpUrl(href)) out.push({ type: 'link', href, children: children.length > 0 ? children : [{ type: 'text', text: href }] });
        else pushAll(out, children);
        break;
      }
      case 'image': {
        const img = tok as Tokens.Image;
        const label = img.text ? decode(img.text) : img.href;
        if (isHttpUrl(img.href)) out.push({ type: 'link', href: img.href, children: [{ type: 'text', text: label }] });
        else pushText(out, label);
        break;
      }
      case 'escape':
        pushText(out, decode((tok as Tokens.Escape).text));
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
    return convert(marked.Lexer.lexInline(text, { gfm: true }));
  } catch {
    return [{ type: 'text', text }];
  }
}
