import { describe, it, expect } from 'vitest';
import { buildAmendCommandStr, buildRebaseTodo, REWORD_BASE_LINE } from '../rebase-todo';

describe('buildAmendCommandStr', () => {
  it('returns --no-edit -m for single-line messages', () => {
    const cmd = buildAmendCommandStr('hello world');
    expect(cmd).toBe("git commit --amend --cleanup=whitespace --no-edit -m 'hello world'");
  });

  it('returns printf pipeline for multi-line messages', () => {
    const cmd = buildAmendCommandStr('subject\n\nbody line');
    expect(cmd).toContain('printf');
    expect(cmd).toContain('git commit --amend --cleanup=whitespace -F -');
    expect(cmd).toContain("'subject'");
    expect(cmd).toContain("''");
    expect(cmd).toContain("'body line'");
  });

  it('escapes single quotes in multi-line messages', () => {
    const cmd = buildAmendCommandStr("it's\nbroken");
    expect(cmd).toContain("'it'\\''s'");
    expect(cmd).toContain("'broken'");
  });

  it('handles message with only newlines (empty lines)', () => {
    const cmd = buildAmendCommandStr('\n\n');
    expect(cmd).toContain('printf');
    const parts = cmd.split(' ');
    // Three empty strings after split
    expect(parts.filter(p => p === "''").length).toBe(3);
  });
});

describe('buildRebaseTodo update-ref lines', () => {
  const refs = new Map([['aaa', ['refs/heads/one']], ['bbb', ['refs/heads/two']], ['ccc', ['refs/heads/three']]]);

  it('puts each branch after its commit, after a reword amend and after a whole squash group', () => {
    const todo = buildRebaseTodo([
      { action: 'reword', hash: 'aaa', subject: 'a', message: 'A' },
      { action: 'pick', hash: 'bbb', subject: 'b' },
      { action: 'fixup', hash: 'ccc', subject: 'c' },
      { action: 'pick', hash: 'ddd', subject: 'd' },
    ], refs).split('\n');
    expect(todo).toEqual([
      REWORD_BASE_LINE,
      'pick aaa',
      `exec if [ "$(git rev-parse HEAD)" != "$(cat "$(git rev-parse --git-path rebase-merge/ghg-reword-base)")" ]; then git commit --amend --cleanup=whitespace --no-edit -m 'A'; fi`,
      'update-ref refs/heads/one',
      'pick bbb',
      'fixup ccc',
      'update-ref refs/heads/two',
      'update-ref refs/heads/three',
      'pick ddd',
      '',
    ]);
  });

  it('writes none without the map', () => {
    expect(buildRebaseTodo([{ action: 'pick', hash: 'aaa', subject: 'a' }])).toBe('pick aaa\n');
  });
});

describe('buildRebaseTodo validation and rewording', () => {
  it('rejects an action git does not know, a value that is not a hash, and a list that starts with squash or fixup', () => {
    expect(() => buildRebaseTodo([{ action: 'exec' as never, hash: 'aaa', subject: 'a' }])).toThrow('Invalid rebase action');
    expect(() => buildRebaseTodo([{ action: 'pick', hash: 'aaa; rm -rf /', subject: 'a' }])).toThrow('Invalid commit hash');
    expect(() => buildRebaseTodo([{ action: 'squash', hash: 'aaa', subject: 'a' }])).toThrow('cannot be squash or fixup');
    expect(() => buildRebaseTodo([{ action: 'fixup', hash: 'aaa', subject: 'a' }])).toThrow('cannot be squash or fixup');
    expect(() => buildRebaseTodo([{ action: 'drop', hash: 'aaa', subject: 'a', message: 'x' }, { action: 'squash', hash: 'bbb', subject: 'b' }])).toThrow('cannot be squash or fixup');
  });

  it('picks a reword with an empty message as is, adding no amend', () => {
    expect(buildRebaseTodo([{ action: 'reword', hash: 'aaa', subject: '', message: '  ' }])).toBe('pick aaa\n');
  });
});
