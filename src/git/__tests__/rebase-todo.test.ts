import { describe, it, expect } from 'vitest';
import { buildAmendCommandStr } from '../rebase-todo';

describe('buildAmendCommandStr', () => {
  const escape = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;

  it('returns --no-edit -m for single-line messages', () => {
    const cmd = buildAmendCommandStr('hello world', escape);
    expect(cmd).toBe("git commit --amend --no-edit -m 'hello world'");
  });

  it('returns printf pipeline for multi-line messages', () => {
    const cmd = buildAmendCommandStr('subject\n\nbody line', escape);
    expect(cmd).toContain('printf');
    expect(cmd).toContain('git commit --amend -F -');
    expect(cmd).toContain("'subject'");
    expect(cmd).toContain("''");
    expect(cmd).toContain("'body line'");
  });

  it('escapes single quotes in multi-line messages', () => {
    const cmd = buildAmendCommandStr("it's\nbroken", escape);
    expect(cmd).toContain("'it'\\''s'");
    expect(cmd).toContain("'broken'");
  });

  it('handles message with only newlines (empty lines)', () => {
    const cmd = buildAmendCommandStr('\n\n', escape);
    expect(cmd).toContain('printf');
    const parts = cmd.split(' ');
    // Three empty strings after split
    expect(parts.filter(p => p === "''").length).toBe(3);
  });
});
