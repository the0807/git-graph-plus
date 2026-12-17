import { describe, it, expect } from 'vitest';
import { parseBisectCulprit } from '../git-bisect';

describe('parseBisectCulprit', () => {
  const sha = '61541357f2ac844f31b68c27aa92d805b37fad80';
  const log = (line: string) =>
    `# bad: [${sha}] introduce bug\ngit bisect bad ${sha}\n${line}\n`;

  it('reads the culprit from the git < 2.56 log line', () => {
    expect(parseBisectCulprit(log(`# first bad commit: [${sha}] introduce bug`)))
      .toEqual({ sha, subject: 'introduce bug' });
  });

  it("reads the culprit from the git >= 2.56 log line, which quotes the term ('bad')", () => {
    expect(parseBisectCulprit(log(`# first 'bad' commit: [${sha}] introduce bug`)))
      .toEqual({ sha, subject: 'introduce bug' });
  });

  it('reads the culprit under custom terms (--term-new)', () => {
    expect(parseBisectCulprit(log(`# first 'broken' commit: [${sha}] introduce bug`)))
      .toEqual({ sha, subject: 'introduce bug' });
  });

  it('returns null while the bisect is still running', () => {
    expect(parseBisectCulprit(`# bad: [${sha}] introduce bug\ngit bisect bad ${sha}\n`)).toBeNull();
  });
});
