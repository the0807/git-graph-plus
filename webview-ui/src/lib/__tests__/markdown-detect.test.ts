import { describe, it, expect } from 'vitest';
import { hasMarkdown } from '../markdown-detect';

describe('hasMarkdown', () => {
  it('takes ordinary commit messages for plain text', () => {
    const plain = [
      '',
      'Fix crash when parsing empty config',
      'Refactor auth flow\n\nMoves token refresh into the client.',
      // Asterisks, underscores and # that are not markup.
      'Ignore *.log and *.tmp files', 'Update glob src/**/*.ts', 'Compute 2*3*4',
      'Rename update_user_profile to refresh_profile', 'Fix __init__ argument order',
      'See https://example.com/issues/54 for context', 'Resolve flaky test (#54)',
    ];
    for (const text of plain) expect(hasMarkdown(text), text).toBe(false);
  });

  it('detects each kind of markdown', () => {
    const samples: Array<[string, string]> = [
      ['heading', '# Add profile page'],
      ['fenced code', 'Usage:\n\n```ts\nconst x = 1;\n```'],
      ['inline code', 'Call `getUser()` first'],
      ['blockquote', '> note: best-effort only'],
      ['bullet list', '- one\n- two'],
      ['ordered list', '1. first\n2. second'],
      ['bold', 'Make it **bold**'],
      ['italic', 'Make it *slanted*'],
      ['strikethrough', 'Drop ~~the old api~~'],
      ['link', 'See [the docs](https://example.com)'],
      ['table', '| a | b |\n| --- | --- |\n| 1 | 2 |'],
      ['horizontal rule', 'before\n\n---\n\nafter'],
      ['task list', '- [x] done\n- [ ] todo'],
    ];
    for (const [kind, text] of samples) expect(hasMarkdown(text), kind).toBe(true);
  });
});
