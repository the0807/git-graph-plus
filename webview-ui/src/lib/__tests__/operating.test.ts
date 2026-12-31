import { describe, it, expect } from 'vitest';
import { endsOperating } from '../operating';
import type { SentMessage } from '../vscode-api';

type CompletedOperation = Extract<SentMessage, { type: 'operationComplete' }>['payload']['operation'];
type ErrorSource = Extract<SentMessage, { type: 'error' }>['payload']['source'];
// Typed, so a misspelled operation or request name doesn't compile.
const complete = (operation: CompletedOperation): SentMessage => ({ type: 'operationComplete', payload: { operation } });
const error = (source?: ErrorSource): SentMessage => ({ type: 'error', payload: { message: 'x', source } });

describe('endsOperating', () => {
  it('ends a refresh with the fullRefresh of a watcher refresh that superseded it', () => {
    expect(endsOperating('refresh', { type: 'fullRefresh' } as SentMessage)).toBe(true);
    expect(endsOperating('refresh', { type: 'logData' } as SentMessage)).toBe(true);
  });

  it('leaves a fetch running when another action completes', () => {
    expect(endsOperating('fetch', complete('copied'))).toBe(false);
    expect(endsOperating('fetch', { type: 'fullRefresh' } as SentMessage)).toBe(false);
    expect(endsOperating('fetch', complete('fetch'))).toBe(true);
  });

  it('ends on its own failure, not on an error from another request', () => {
    expect(endsOperating('push', error('push'))).toBe(true);
    expect(endsOperating('push', error())).toBe(true);
    expect(endsOperating('push', error('getCommitDiff'))).toBe(false);
    expect(endsOperating('refresh', error('getLog'))).toBe(true);
  });

  it('ends when the action stopped at a conflict', () => {
    expect(endsOperating('pull', { type: 'conflictData' } as SentMessage)).toBe(true);
  });
});
