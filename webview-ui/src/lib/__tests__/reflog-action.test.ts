import { describe, it, expect } from 'vitest';
import { reflogAction, reflogActionColor, reflogActionType, reflogDisplayMessage } from '../reflog-action';

describe('reflogActionType', () => {
  it('knows the common actions, even with a sub-action', () => {
    expect(reflogActionType('commit (amend): fix')).toBe('commit');
    expect(reflogActionType('cherry-pick: x')).toBe('cherry-pick');
  });

  it('falls back to the text before the first colon', () => {
    expect(reflogActionType('branch: Created from HEAD')).toBe('branch');
  });
});

describe('reflogAction', () => {
  it('reads the sub-action and colour', () => {
    expect(reflogAction('commit (amend): fix')).toEqual({ type: 'commit', color: 'var(--action-green)', subType: 'amend' });
    expect(reflogAction('branch: Created')).toEqual({ type: 'branch', color: reflogActionColor('branch'), subType: undefined });
    expect(reflogActionColor('branch')).toBe('var(--action-neutral)');
  });
});

describe('reflogDisplayMessage', () => {
  it('drops the action prefix', () => {
    expect(reflogDisplayMessage('checkout: moving from a to b')).toBe('moving from a to b');
    expect(reflogDisplayMessage('no prefix')).toBe('no prefix');
  });

  it('is not cut inside an address that was pulled from', () => {
    const message = 'pull -q https://example.com/a.git main: Fast-forward';
    expect(reflogDisplayMessage(message)).toBe('Fast-forward');
    expect(reflogAction('pull --rebase https://example.com/a.git main (start): checkout abc').subType).toBe('start');
    expect(reflogActionType('fetch https://example.com/a.git: storing head')).toBe('fetch https://example.com/a.git');
    expect(reflogDisplayMessage('commit:')).toBe('');
    expect(reflogAction('commit: fix (again)').subType).toBeUndefined();
  });
});
