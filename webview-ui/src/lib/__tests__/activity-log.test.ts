import { describe, it, expect } from 'vitest';
import { formatDuration, friendlyCommand, isUserAction } from '../activity-log';

describe('isUserAction', () => {
  it('keeps commands the user started and leaves out state queries', () => {
    expect(isUserAction('git push origin main')).toBe(true);
    expect(isUserAction('git checkout -b feat')).toBe(true);
    expect(isUserAction('git status --porcelain')).toBe(false);
    expect(isUserAction('git rev-parse HEAD')).toBe(false);
  });
});

describe('friendlyCommand', () => {
  it('drops the git prefix and shortens --format strings', () => {
    expect(friendlyCommand('git log --format=%H%x00%s -n 5')).toBe('log --format=… -n 5');
  });
});

describe('formatDuration', () => {
  it('shows milliseconds under a second and seconds above', () => {
    expect(formatDuration(250)).toBe('250ms');
    expect(formatDuration(1520)).toBe('1.5s');
  });
});
