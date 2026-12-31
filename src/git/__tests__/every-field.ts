import type { Commit } from '../types';

/** A commit with all there can be in one: a new field has to be added here, and
 *  the tests that use it then ask for it to be sent to the webview. */
export const EVERY_FIELD: Required<Commit> = {
  hash: 'c'.repeat(40),
  abbreviatedHash: 'c'.repeat(9),
  author: { name: 'Zoë "Z" Kim', email: 'zoe@example.com', date: '2026-01-02T03:04:05+09:00' },
  committer: { name: 'Bot', email: 'bot@example.com', date: '2026-01-03T03:04:05-07:00' },
  subject: 'a subject = with\ttabs',
  body: 'a body\nof two lines',
  parents: ['a'.repeat(40), 'outside'],
  refs: [{ type: 'head', name: 'main' }, { type: 'remote-branch', name: 'main', remote: 'origin' }],
  unreachable: true,
  uncommitted: { staged: 1, unstaged: 2, total: 3, modified: 1, added: 1, deleted: 1 },
};
