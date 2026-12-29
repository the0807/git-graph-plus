import { Marked, type Token } from 'marked';

// A wildcard in a path (`src/**/lib/**`, `src/*.ts`), whose stars Markdown would
// take for bold or italic: the path would lose them. Stars before a letter still
// open one (`either/**or**`).
const WILDCARD = /^(?:\*\*\/[\w./*-]*\/\*\*(?=[\s.,;:)]|$)|\/\*{1,2}(?=[\s/.,;:)[{-]|$))/;

const markdown = new Marked({
  // `breaks` keeps single newlines (commit bodies hard-wrap); `gfm` enables
  // tables, task lists and strikethrough.
  gfm: true,
  breaks: true,
  extensions: [{
    name: 'wildcard',
    level: 'inline',
    // Asked at every piece of text, so no further than the next star: text ends
    // there anyway, and a search of the whole rest each time is slow.
    start(src) {
      const star = src.indexOf('*');
      return star > 0 && src[star - 1] === '/' ? star - 1 : undefined;
    },
    tokenizer(src) {
      const raw = WILDCARD.exec(src)?.[0];
      return raw ? { type: 'text', raw, text: raw } : undefined;
    },
  }],
});

/** The tokens of a commit message. Never its HTML: what it holds is shown as text. */
export function lexMarkdown(text: string): Token[] {
  return markdown.lexer(text);
}

/** Those of text with no blocks (headings, lists) in it. */
export function lexInlineMarkdown(text: string): Token[] {
  return new markdown.Lexer({ ...markdown.defaults, breaks: false }).inlineTokens(text);
}
